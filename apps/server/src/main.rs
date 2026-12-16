mod ai_gateway;
mod billing;
mod config;
mod db;
mod pronunciation;
mod routes;
mod security;
mod tts;

use std::{net::SocketAddr, sync::Arc};

use axum::{
    extract::DefaultBodyLimit,
    http::{header::HeaderName, HeaderValue},
    middleware,
};
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{
    ai_gateway::AiGateway,
    config::AppConfig,
    db::ServerDb,
    pronunciation::PronunciationEngine,
    routes::{build_router, AppState},
    security::{enterprise_guard_middleware, MetricsCollector, MiddlewareState, RateLimiter},
    tts::{TtsEngine, TtsRuntimeConfig},
};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "listentalk_server=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = AppConfig::from_env();
    cfg.validate_for_startup()?;

    let addr: SocketAddr = format!("{}:{}", cfg.host, cfg.port).parse()?;
    let db = ServerDb::open(&cfg.sqlite_path)?;
    let metrics = Arc::new(MetricsCollector::new());
    let limiter = Arc::new(RateLimiter::new(
        60,
        cfg.rate_limit_general_per_min,
        cfg.rate_limit_ai_per_min,
    ));
    let ai = AiGateway::new(cfg.clone(), metrics.clone());
    let pronunciation = PronunciationEngine::new(cfg.clone());
    let saved_tts: Option<TtsRuntimeConfig> = db
        .get_system_setting("tts_config")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok());
    let tts = TtsEngine::new(cfg.clone(), saved_tts);

    let health = cfg.provider_health();
    tracing::info!(
        "ListenTalk 企业级后端启动于 http://{addr} [env={}] | Qwen={}, DeepSeek={}, 讯飞ISE={}, 驰声={}, TTS={} | 限流={}/min (AI {}/min)",
        cfg.app_env,
        health.qwen_dashscope_configured,
        health.deepseek_configured,
        health.iflytek_configured,
        health.chivox_configured,
        tts.get_runtime_config().active_provider,
        cfg.rate_limit_general_per_min,
        cfg.rate_limit_ai_per_min,
    );

    let exposed_headers = [
        HeaderName::from_static("x-request-id"),
        HeaderName::from_static("x-tts-provider"),
        HeaderName::from_static("x-tts-cache"),
        HeaderName::from_static("x-tts-fallback-from"),
    ];

    let cors = if cfg.allowed_origins.is_empty() {
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any)
            .expose_headers(exposed_headers)
    } else {
        let origins: Vec<HeaderValue> = cfg
            .allowed_origins
            .iter()
            .filter_map(|o| HeaderValue::from_str(o).ok())
            .collect();
        CorsLayer::new()
            .allow_origin(AllowOrigin::list(origins))
            .allow_methods(Any)
            .allow_headers(Any)
            .expose_headers(exposed_headers)
    };

    let mw_state = Arc::new(MiddlewareState {
        limiter: limiter.clone(),
        metrics: metrics.clone(),
    });

    let state = Arc::new(AppState {
        cfg,
        db,
        ai,
        pronunciation,
        tts,
        limiter,
        metrics,
    });

    let app = build_router(state)
        .layer(middleware::from_fn_with_state(
            mw_state,
            enterprise_guard_middleware,
        ))
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024)) // 防大包 OOM：限制单次请求体 <= 10MB
        .layer(cors);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    tracing::info!("ListenTalk 企业级后端已安全优雅停机。");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        let _ = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("failed to install SIGTERM handler")
            .recv()
            .await;
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("收到停机信号，正在排空存量请求并安全关闭数据库连接...");
}

#[cfg(test)]
mod enterprise_e2e_tests {
    use super::*;
    use serde_json::{json, Value};

    #[tokio::test]
    async fn test_enterprise_http_security_rate_limit_and_billing_flow() {
        let mut cfg = AppConfig::from_env();
        cfg.app_env = "development".into();
        cfg.dashscope_api_key.clear();
        cfg.deepseek_api_key.clear();
        cfg.rate_limit_general_per_min = 100;
        cfg.rate_limit_ai_per_min = 5;

        let db = ServerDb::open(":memory:").unwrap();
        let metrics = Arc::new(MetricsCollector::new());
        let limiter = Arc::new(RateLimiter::new(60, 100, 5));
        let ai = AiGateway::new(cfg.clone(), metrics.clone());
        let pronunciation = PronunciationEngine::new(cfg.clone());
        let tts = TtsEngine::new(cfg.clone(), None);
        let mw_state = Arc::new(MiddlewareState {
            limiter: limiter.clone(),
            metrics: metrics.clone(),
        });
        let state = Arc::new(AppState {
            cfg,
            db,
            ai,
            pronunciation,
            tts,
            limiter,
            metrics,
        });

        let app = build_router(state).layer(middleware::from_fn_with_state(
            mw_state,
            enterprise_guard_middleware,
        ));

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server_task = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let base = format!("http://{addr}");
        let client = reqwest::Client::new();

        // 1. /readyz + 安全响应头 + X-Request-Id
        let r = client.get(format!("{base}/readyz")).send().await.unwrap();
        assert_eq!(r.status(), reqwest::StatusCode::OK);
        assert!(r.headers().contains_key("x-request-id"));
        assert_eq!(r.headers().get("x-content-type-options").unwrap(), "nosniff");
        assert_eq!(r.headers().get("x-frame-options").unwrap(), "DENY");

        // 2. 非法 Bearer Token 必须返回 401（绝不降级演示账号）
        let r401 = client
            .get(format!("{base}/api/v1/auth/me"))
            .bearer_auth("invalid.jwt.token")
            .send()
            .await
            .unwrap();
        assert_eq!(r401.status(), reqwest::StatusCode::UNAUTHORIZED);

        // 3. PBKDF2 注册 + 双 Token 续期
        let reg: Value = client
            .post(format!("{base}/api/v1/auth/register"))
            .json(&json!({
                "phone_or_email": "boss@enterprise.cn",
                "password": "EntPassword#99",
                "nickname": "企业用户"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let refresh_token = reg["refresh_token"].as_str().unwrap().to_string();
        let ref_res: Value = client
            .post(format!("{base}/api/v1/auth/refresh"))
            .json(&json!({ "refresh_token": refresh_token }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let access_token = ref_res["access_token"].as_str().unwrap().to_string();

        // 4. 幂等下单 + Webhook 履约 + 重放防重复加额度
        let ord1: Value = client
            .post(format!("{base}/api/v1/billing/checkout"))
            .bearer_auth(&access_token)
            .header("Idempotency-Key", "idem-e2e-001")
            .json(&json!({ "plan_id": "plan-pro-month", "channel": "wechat" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let ord2: Value = client
            .post(format!("{base}/api/v1/billing/checkout"))
            .bearer_auth(&access_token)
            .header("Idempotency-Key", "idem-e2e-001")
            .json(&json!({ "plan_id": "plan-pro-month", "channel": "wechat" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(ord1["out_trade_no"], ord2["out_trade_no"]);

        let trade_no = ord1["out_trade_no"].as_str().unwrap();
        let wh1: Value = client
            .post(format!("{base}/api/v1/billing/webhook/wechat"))
            .json(&json!({ "out_trade_no": trade_no, "sandbox_confirm": true }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(wh1["fulfilled_now"], true);
        assert_eq!(wh1["user"]["tier"], "pro");
        let credits_after_first = wh1["user"]["ai_credits"].as_i64().unwrap();

        let wh2: Value = client
            .post(format!("{base}/api/v1/billing/webhook/wechat"))
            .json(&json!({ "out_trade_no": trade_no, "sandbox_confirm": true }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(wh2["idempotent_replay"], true);
        assert_eq!(wh2["user"]["ai_credits"].as_i64().unwrap(), credits_after_first);

        // 5. 新增 4 大学习科学 AI 接口与 FSRS 掌握度映射验证
        let sa: Value = client
            .post(format!("{base}/api/v1/ai/speech-analysis"))
            .bearer_auth(&access_token)
            .json(&json!({ "sentence": "Once you build momentum, showing up feels effortless." }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(sa["linking_marked"].as_str().unwrap().contains('‿'));

        let story: Value = client
            .post(format!("{base}/api/v1/ai/vocab-story"))
            .bearer_auth(&access_token)
            .json(&json!({ "words": ["momentum", "articulate", "nuance"], "theme": "职场成长" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(story["story_en"].as_str().unwrap().contains("momentum"));

        let enriched: Value = client
            .post(format!("{base}/api/v1/ai/enrich-words"))
            .bearer_auth(&access_token)
            .json(&json!({ "words": ["pragmatic", "eloquent"], "warm_audio": false }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let enriched_items = enriched["items"].as_array().unwrap();
        assert_eq!(enriched_items.len(), 2);
        assert!(!enriched_items[0]["phonetic_us"].as_str().unwrap_or("").is_empty());
        assert!(!enriched_items[0]["phonetic_uk"].as_str().unwrap_or("").is_empty());
        assert!(!enriched_items[0]["meaning_zh"].as_str().unwrap_or("").is_empty());

        let retell: Value = client
            .post(format!("{base}/api/v1/ai/retell-grade"))
            .bearer_auth(&access_token)
            .json(&json!({
                "mode": "retell",
                "reference_content": "Daily immersion builds fluency faster.",
                "user_output": "This passage says immersing yourself in English daily builds fluency."
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(retell["overall_score"].as_u64().unwrap() >= 60);

        let mastery: Value = client
            .get(format!("{base}/api/v1/vocab/mastery-map"))
            .bearer_auth(&access_token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(!mastery["items"].as_array().unwrap().is_empty());

        // 6. AI 分层限流验证（前面已消耗 4 次，再连续请求应触发 429 + Retry-After）
        let mut hit_429 = false;
        for _ in 0..5 {
            let resp = client
                .post(format!("{base}/api/v1/ai/context-lookup"))
                .bearer_auth(&access_token)
                .json(&json!({
                    "word": "momentum",
                    "sentence": "Daily practice builds unstoppable momentum."
                }))
                .send()
                .await
                .unwrap();
            if resp.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
                assert!(resp.headers().contains_key("retry-after"));
                hit_429 = true;
                break;
            }
        }
        assert!(hit_429, "AI rate limiter must trigger 429 after quota exceeded");

        // 7. 可观测性指标接口 + 后端多源 TTS 热切换配置接口校验
        let tts_before: Value = client
            .get(format!("{base}/api/v1/tts/config"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(tts_before["providers"].as_array().unwrap().len(), 6);
        assert_eq!(tts_before["ipa_providers"].as_array().unwrap().len(), 6);
        assert_eq!(tts_before["config"]["ipa_provider"], "wikimedia_ipa");

        let tts_after: Value = client
            .post(format!("{base}/api/v1/tts/config"))
            .bearer_auth(&access_token)
            .json(&json!({
                "active_provider": "browser_local",
                "fallback_provider": "browser_local",
                "us_voice": "OS en-US",
                "uk_voice": "OS en-GB",
                "cache_enabled": true,
                "ipa_provider": "custom_ipa",
                "ipa_word_provider": "youdao_dict"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(tts_after["config"]["active_provider"], "browser_local");
        assert_eq!(tts_after["config"]["ipa_provider"], "custom_ipa");

        // 多源音标：上传自定义 OGG 音标录音 -> 命中返回音频 -> 删除 -> 自动回退离线纯单音
        let mut fake_ogg = b"OggS".to_vec();
        fake_ogg.extend_from_slice(&[1u8; 320]);
        use base64::Engine as _;
        let fake_b64 = base64::engine::general_purpose::STANDARD.encode(&fake_ogg);

        let uploaded: Value = client
            .post(format!("{base}/api/v1/tts/phoneme/upload"))
            .bearer_auth(&access_token)
            .json(&json!({
                "phoneme_id": "S",
                "accent": "US",
                "audio_base64": fake_b64
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(uploaded["record"]["key"], "sh__US");
        assert_eq!(uploaded["record"]["phoneme_id"], "S");

        let ipa_audio_resp = client
            .post(format!("{base}/api/v1/tts/phoneme"))
            .json(&json!({ "phoneme_id": "S", "ipa_symbol": "/ʃ/", "accent": "US", "rate": 1.0 }))
            .send()
            .await
            .unwrap();
        assert_eq!(
            ipa_audio_resp.headers().get("x-tts-provider").and_then(|v| v.to_str().ok()),
            Some("custom_ipa")
        );
        assert_eq!(ipa_audio_resp.bytes().await.unwrap().len(), fake_ogg.len());

        let del_resp: Value = client
            .delete(format!("{base}/api/v1/tts/phoneme/custom/sh__US"))
            .bearer_auth(&access_token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(del_resp["deleted"], true);

        let ipa_fallback: Value = client
            .post(format!("{base}/api/v1/tts/phoneme"))
            .json(&json!({ "phoneme_id": "S", "ipa_symbol": "/ʃ/", "accent": "US", "rate": 1.0 }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(ipa_fallback["use_offline_ipa"], true);
        assert_eq!(ipa_fallback["fallback_from"], "custom_ipa");

        let tts_syn: Value = client
            .post(format!("{base}/api/v1/tts/synthesize"))
            .json(&json!({ "text": "schedule", "accent": "UK", "rate": 1.0 }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(tts_syn["fallback_local"], true);

        let snap: Value = client
            .get(format!("{base}/api/v1/system/metrics"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(snap["total_requests"].as_u64().unwrap() >= 14);
        assert!(snap["rate_limited_requests"].as_u64().unwrap() >= 1);

        server_task.abort();
    }
}
