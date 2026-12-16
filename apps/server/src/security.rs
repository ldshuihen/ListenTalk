//! 企业级安全与可观测性基础设施：
//! 1. 纯 Rust 加盐 PBKDF2-HMAC-SHA256 口令哈希与常量时间校验
//! 2. 无锁分层限流器 (DashMap 固定窗口：全局 API + 严格 AI/鉴权防刷)
//! 3. 全局可观测性指标收集器 (请求量 / 错误率 / 延迟 / AI 缓存命中率)
//! 4. Axum 全链路中间件 (X-Request-Id / 安全响应头 / 延迟埋点)

use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

use axum::{
    extract::{Request, State},
    http::{header::HeaderName, HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use dashmap::DashMap;
use hmac::{Hmac, Mac};
use serde::Serialize;
use serde_json::json;
use sha2::Sha256;
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

const PBKDF2_ITERATIONS: u32 = 12_000;

/// 生成安全随机盐 + PBKDF2-HMAC-SHA256 口令存储串，格式：`pbkdf2_sha256$<iter>$<salt_b64>$<hash_b64>`
pub fn hash_password(password: &str) -> String {
    let salt = Uuid::new_v4().as_bytes().to_vec();
    let derived = pbkdf2_hmac_sha256(password.as_bytes(), &salt, PBKDF2_ITERATIONS);
    format!(
        "pbkdf2_sha256${PBKDF2_ITERATIONS}${}${}",
        BASE64.encode(&salt),
        BASE64.encode(derived)
    )
}

/// 常量时间校验口令，防范时序攻击
pub fn verify_password(password: &str, stored: &str) -> bool {
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 4 || parts[0] != "pbkdf2_sha256" {
        return false;
    }
    let Ok(iterations) = parts[1].parse::<u32>() else {
        return false;
    };
    let Ok(salt) = BASE64.decode(parts[2]) else {
        return false;
    };
    let Ok(expected) = BASE64.decode(parts[3]) else {
        return false;
    };
    let computed = pbkdf2_hmac_sha256(password.as_bytes(), &salt, iterations);
    constant_time_eq(&computed, &expected)
}

fn pbkdf2_hmac_sha256(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 32] {
    let mut mac = HmacSha256::new_from_slice(password).expect("HMAC accepts any key length");
    mac.update(salt);
    mac.update(&1u32.to_be_bytes());
    let mut u: [u8; 32] = mac.finalize().into_bytes().into();
    let mut out = u;
    for _ in 1..iterations {
        let mut iter_mac = HmacSha256::new_from_slice(password).expect("HMAC accepts any key length");
        iter_mac.update(&u);
        u = iter_mac.finalize().into_bytes().into();
        for i in 0..32 {
            out[i] ^= u[i];
        }
    }
    out
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// 商业支付 Webhook HMAC-SHA256 签名计算与常量时间验签
pub fn sign_webhook_payload(secret: &str, payload: &str) -> String {
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC key");
    mac.update(payload.as_bytes());
    BASE64.encode(mac.finalize().into_bytes())
}

pub fn verify_webhook_signature(secret: &str, payload: &str, signature: &str) -> bool {
    let expected = sign_webhook_payload(secret, payload);
    constant_time_eq(expected.as_bytes(), signature.trim().as_bytes())
}

/// 无锁滑动/固定窗口限流器（按 IP / 路由维度防止恶意刷接口与 AI 额度盗刷）
pub struct RateLimiter {
    buckets: DashMap<String, (Instant, u32)>,
    window: Duration,
    general_limit: u32,
    ai_limit: u32,
}

impl RateLimiter {
    pub fn new(window_secs: u64, general_limit: u32, ai_limit: u32) -> Self {
        Self {
            buckets: DashMap::new(),
            window: Duration::from_secs(window_secs.max(1)),
            general_limit: general_limit.max(10),
            ai_limit: ai_limit.max(5),
        }
    }

    /// 返回 Ok(remaining) 或 Err(retry_after_secs)
    pub fn check(&self, key: &str, is_ai_route: bool) -> Result<u32, u64> {
        // 防止恶意伪造海量 IP 导致内存膨胀
        if self.buckets.len() > 20_000 {
            let now = Instant::now();
            self.buckets
                .retain(|_, (started, _)| now.duration_since(*started) < self.window);
        }

        let limit = if is_ai_route {
            self.ai_limit
        } else {
            self.general_limit
        };
        let now = Instant::now();
        let mut entry = self
            .buckets
            .entry(key.to_string())
            .or_insert_with(|| (now, 0));

        if now.duration_since(entry.0) >= self.window {
            *entry = (now, 1);
            return Ok(limit.saturating_sub(1));
        }

        if entry.1 >= limit {
            let elapsed = now.duration_since(entry.0);
            let retry_after = self.window.saturating_sub(elapsed).as_secs().max(1);
            return Err(retry_after);
        }

        entry.1 += 1;
        Ok(limit.saturating_sub(entry.1))
    }

    pub fn active_buckets(&self) -> usize {
        self.buckets.len()
    }
}

/// 实时可观测性指标（零锁原子计数器，支撑 SLA / 运维看板与 Prometheus 对接）
pub struct MetricsCollector {
    started_at: Instant,
    total_requests: AtomicU64,
    error_responses: AtomicU64,
    rate_limited_requests: AtomicU64,
    total_latency_us: AtomicU64,
    ai_cache_hits: AtomicU64,
    ai_cache_misses: AtomicU64,
    ai_failovers: AtomicU64,
}

#[derive(Debug, Clone, Serialize)]
pub struct MetricsSnapshot {
    pub uptime_secs: u64,
    pub total_requests: u64,
    pub error_responses: u64,
    pub rate_limited_requests: u64,
    pub avg_latency_ms: f64,
    pub ai_cache_hits: u64,
    pub ai_cache_misses: u64,
    pub ai_cache_hit_rate_pct: f64,
    pub ai_failovers: u64,
    pub active_rate_limit_buckets: usize,
}

impl MetricsCollector {
    pub fn new() -> Self {
        Self {
            started_at: Instant::now(),
            total_requests: AtomicU64::new(0),
            error_responses: AtomicU64::new(0),
            rate_limited_requests: AtomicU64::new(0),
            total_latency_us: AtomicU64::new(0),
            ai_cache_hits: AtomicU64::new(0),
            ai_cache_misses: AtomicU64::new(0),
            ai_failovers: AtomicU64::new(0),
        }
    }

    pub fn record_request(&self, status: StatusCode, latency: Duration) {
        self.total_requests.fetch_add(1, Ordering::Relaxed);
        self.total_latency_us
            .fetch_add(latency.as_micros() as u64, Ordering::Relaxed);
        if status.is_server_error() || status.is_client_error() {
            self.error_responses.fetch_add(1, Ordering::Relaxed);
        }
        if status == StatusCode::TOO_MANY_REQUESTS {
            self.rate_limited_requests.fetch_add(1, Ordering::Relaxed);
        }
    }

    pub fn record_ai_cache(&self, hit: bool) {
        if hit {
            self.ai_cache_hits.fetch_add(1, Ordering::Relaxed);
        } else {
            self.ai_cache_misses.fetch_add(1, Ordering::Relaxed);
        }
    }

    pub fn record_ai_failover(&self) {
        self.ai_failovers.fetch_add(1, Ordering::Relaxed);
    }

    pub fn snapshot(&self, active_buckets: usize) -> MetricsSnapshot {
        let total = self.total_requests.load(Ordering::Relaxed);
        let lat_us = self.total_latency_us.load(Ordering::Relaxed);
        let avg_latency_ms = if total == 0 {
            0.0
        } else {
            ((lat_us as f64 / total as f64) / 1000.0 * 100.0).round() / 100.0
        };
        let hits = self.ai_cache_hits.load(Ordering::Relaxed);
        let misses = self.ai_cache_misses.load(Ordering::Relaxed);
        let cache_total = hits + misses;
        let hit_rate = if cache_total == 0 {
            0.0
        } else {
            ((hits as f64 / cache_total as f64) * 1000.0).round() / 10.0
        };

        MetricsSnapshot {
            uptime_secs: self.started_at.elapsed().as_secs(),
            total_requests: total,
            error_responses: self.error_responses.load(Ordering::Relaxed),
            rate_limited_requests: self.rate_limited_requests.load(Ordering::Relaxed),
            avg_latency_ms,
            ai_cache_hits: hits,
            ai_cache_misses: misses,
            ai_cache_hit_rate_pct: hit_rate,
            ai_failovers: self.ai_failovers.load(Ordering::Relaxed),
            active_rate_limit_buckets: active_buckets,
        }
    }
}

pub struct MiddlewareState {
    pub limiter: Arc<RateLimiter>,
    pub metrics: Arc<MetricsCollector>,
}

/// 企业级全链路中间件：注入 X-Request-Id、限流拦截、安全响应头与延迟审计
pub async fn enterprise_guard_middleware(
    State(mw): State<Arc<MiddlewareState>>,
    mut req: Request,
    next: Next,
) -> Response {
    let start = Instant::now();
    let request_id = req
        .headers()
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.trim().is_empty() && s.len() <= 64)
        .map(String::from)
        .unwrap_or_else(|| format!("req-{}", &Uuid::new_v4().simple().to_string()[..12]));

    req.extensions_mut().insert(request_id.clone());

    let path = req.uri().path().to_string();
    let is_ai = path.starts_with("/api/v1/ai/") || path.starts_with("/api/v1/speaking/");
    let client_key = req
        .headers()
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("local");

    let bucket_key = if is_ai {
        format!("ai:{client_key}")
    } else {
        format!("api:{client_key}")
    };

    let mut resp = if path != "/health" && path != "/readyz" {
        match mw.limiter.check(&bucket_key, is_ai) {
            Ok(_remaining) => next.run(req).await,
            Err(retry_after) => {
                let body = json!({
                    "code": "RATE_LIMITED",
                    "error": "请求过于频繁，请稍后重试。",
                    "retry_after_secs": retry_after,
                    "request_id": request_id,
                    "timestamp": chrono::Utc::now().to_rfc3339(),
                });
                let mut r = (StatusCode::TOO_MANY_REQUESTS, Json(body)).into_response();
                if let Ok(v) = HeaderValue::from_str(&retry_after.to_string()) {
                    r.headers_mut().insert("retry-after", v);
                }
                r
            }
        }
    } else {
        next.run(req).await
    };

    let elapsed = start.elapsed();
    mw.metrics.record_request(resp.status(), elapsed);

    let headers = resp.headers_mut();
    if let Ok(val) = HeaderValue::from_str(&request_id) {
        headers.insert(HeaderName::from_static("x-request-id"), val);
    }
    headers.insert(
        HeaderName::from_static("x-content-type-options"),
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        HeaderName::from_static("x-frame-options"),
        HeaderValue::from_static("DENY"),
    );
    headers.insert(
        HeaderName::from_static("referrer-policy"),
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );

    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_password_hash_and_verify() {
        let h = hash_password("StrongPass#2026");
        assert!(h.starts_with("pbkdf2_sha256$"));
        assert!(verify_password("StrongPass#2026", &h));
        assert!(!verify_password("WrongPass", &h));
    }

    #[test]
    fn test_rate_limiter_enforces_ai_quota() {
        let limiter = RateLimiter::new(60, 100, 5);
        for _ in 0..5 {
            assert!(limiter.check("ai:1.2.3.4", true).is_ok());
        }
        assert!(limiter.check("ai:1.2.3.4", true).is_err());
    }

    #[test]
    fn test_webhook_hmac_verification() {
        let sig = sign_webhook_payload("secret-key", "{\"out_trade_no\":\"LT123\"}");
        assert!(verify_webhook_signature(
            "secret-key",
            "{\"out_trade_no\":\"LT123\"}",
            &sig
        ));
        assert!(!verify_webhook_signature(
            "wrong-key",
            "{\"out_trade_no\":\"LT123\"}",
            &sig
        ));
    }
}
