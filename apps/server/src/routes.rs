use std::sync::Arc;

use axum::{
    extract::{Extension, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use listentalk_core::{
    dictation::check_dictation,
    models::{ImportWordInput, PracticeMode, SyncPushRequest},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    ai_gateway::{
        AiGateway, ContextLookupRequest, EnrichWordsRequest, RetellGradeRequest, RoleplayRequest,
        SentenceGradingRequest, SpeechAnalysisRequest, VocabStoryRequest,
    },
    billing::{commercial_plans, create_checkout_order, CheckoutRequest},
    config::AppConfig,
    db::ServerDb,
    pronunciation::{PronunciationAssessRequest, PronunciationEngine},
    security::{verify_webhook_signature, MetricsCollector, RateLimiter},
    tts::{
        CustomPhonemeUploadRequest, PhonemeSynthesizeRequest, TtsEngine, TtsRuntimeConfig,
        TtsSynthesizeOutput, TtsSynthesizeRequest,
    },
};

pub struct AppState {
    pub cfg: AppConfig,
    pub db: ServerDb,
    pub ai: AiGateway,
    pub pronunciation: PronunciationEngine,
    pub tts: TtsEngine,
    pub limiter: Arc<RateLimiter>,
    pub metrics: Arc<MetricsCollector>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    sub: String,
    token_type: String, // "access" | "refresh"
    exp: usize,
}

type ApiError = (StatusCode, Json<Value>);

pub fn build_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/health", get(health_handler))
        .route("/readyz", get(readiness_handler))
        .route("/api/v1/system/providers", get(providers_handler))
        .route("/api/v1/system/metrics", get(metrics_handler))
        .route("/api/v1/auth/register", post(register_handler))
        .route("/api/v1/auth/login", post(login_handler))
        .route("/api/v1/auth/refresh", post(refresh_handler))
        .route("/api/v1/auth/me", get(me_handler))
        .route("/api/v1/dashboard", get(dashboard_handler))
        .route("/api/v1/vocab/words", get(list_words_handler))
        .route("/api/v1/vocab/mastery-map", get(mastery_map_handler))
        .route(
            "/api/v1/vocab/wordbooks",
            get(list_wordbooks_handler).post(create_wordbook_handler),
        )
        .route("/api/v1/vocab/wordbooks/delete", post(delete_wordbook_handler))
        .route("/api/v1/vocab/due", get(due_cards_handler))
        .route("/api/v1/vocab/review", post(submit_review_handler))
        .route(
            "/api/v1/vocab/save-from-segment",
            post(save_word_from_segment_handler),
        )
        .route("/api/v1/vocab/import", post(batch_import_words_handler))
        .route(
            "/api/v1/listening/materials",
            get(list_listening_materials_handler),
        )
        .route(
            "/api/v1/listening/dictation-check",
            post(dictation_check_handler),
        )
        .route("/api/v1/sync/push", post(sync_push_handler))
        .route("/api/v1/ai/context-lookup", post(context_lookup_handler))
        .route("/api/v1/ai/grade-sentence", post(grade_sentence_handler))
        .route("/api/v1/ai/speech-analysis", post(speech_analysis_handler))
        .route("/api/v1/ai/vocab-story", post(vocab_story_handler))
        .route("/api/v1/ai/enrich-words", post(enrich_words_handler))
        .route("/api/v1/ai/retell-grade", post(retell_grade_handler))
        .route("/api/v1/speaking/roleplay", post(roleplay_handler))
        .route("/api/v1/speaking/assess", post(assess_pronunciation_handler))
        .route("/api/v1/speaking/omni-session", post(omni_session_handler))
        .route("/api/v1/billing/plans", get(billing_plans_handler))
        .route("/api/v1/billing/checkout", post(billing_checkout_handler))
        .route("/api/v1/billing/orders", get(billing_orders_handler))
        .route(
            "/api/v1/billing/webhook/:channel",
            post(billing_webhook_handler),
        )
        .route(
            "/api/v1/tts/config",
            get(tts_config_get_handler).post(tts_config_update_handler),
        )
        .route("/api/v1/tts/synthesize", post(tts_synthesize_handler))
        .route("/api/v1/tts/phoneme", post(tts_phoneme_synthesize_handler))
        .route("/api/v1/tts/phoneme/upload", post(tts_phoneme_upload_handler))
        .route(
            "/api/v1/tts/phoneme/custom/:key",
            delete(tts_phoneme_delete_handler),
        )
        .route("/api/v1/tts/cache/clear", post(tts_cache_clear_handler))
        .with_state(state)
}

fn issue_token_pair(user_id: &str, secret: &str) -> Result<(String, String), anyhow::Error> {
    let now = Utc::now();
    let access_exp = (now + Duration::hours(2)).timestamp() as usize;
    let refresh_exp = (now + Duration::days(30)).timestamp() as usize;

    let access_token = encode(
        &Header::default(),
        &Claims {
            sub: user_id.to_string(),
            token_type: "access".into(),
            exp: access_exp,
        },
        &EncodingKey::from_secret(secret.as_bytes()),
    )?;
    let refresh_token = encode(
        &Header::default(),
        &Claims {
            sub: user_id.to_string(),
            token_type: "refresh".into(),
            exp: refresh_exp,
        },
        &EncodingKey::from_secret(secret.as_bytes()),
    )?;
    Ok((access_token, refresh_token))
}

/// 严格企业鉴权：
/// 1. 若携带 Bearer Token，必须合法且未过期（无效立即返回 401，绝不静默降级）
/// 2. 生产环境（APP_ENV=production）强制要求有效 Bearer Token
/// 3. 开发环境未携带 Header 时才允许进入演示账号
fn resolve_auth_user(
    headers: &HeaderMap,
    cfg: &AppConfig,
    req_id: &str,
) -> Result<String, ApiError> {
    if let Some(auth) = headers.get("authorization").and_then(|v| v.to_str().ok()) {
        let Some(token) = auth.strip_prefix("Bearer ") else {
            return Err(api_err(
                StatusCode::UNAUTHORIZED,
                "INVALID_AUTH_HEADER",
                "认证头格式错误，需要 Bearer Token",
                req_id,
            ));
        };
        match decode::<Claims>(
            token.trim(),
            &DecodingKey::from_secret(cfg.jwt_secret.as_bytes()),
            &Validation::default(),
        ) {
            Ok(data) if data.claims.token_type == "access" => return Ok(data.claims.sub),
            _ => {
                return Err(api_err(
                    StatusCode::UNAUTHORIZED,
                    "TOKEN_INVALID_OR_EXPIRED",
                    "登录凭证无效或已过期，请刷新凭证或重新登录",
                    req_id,
                ));
            }
        }
    }

    if cfg.is_production() {
        return Err(api_err(
            StatusCode::UNAUTHORIZED,
            "AUTH_REQUIRED",
            "生产环境访问该接口需要登录后携带 Bearer Token",
            req_id,
        ));
    }

    Ok("user-demo-001".to_string())
}

async fn health_handler(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({
        "status": "ok",
        "service": "listentalk-server",
        "env": state.cfg.app_env,
        "region": "cn-mainland",
        "timestamp": Utc::now().to_rfc3339()
    }))
}

/// K8s / SLB 就绪探针：真实检测数据库连通性
async fn readiness_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
) -> Result<Json<Value>, ApiError> {
    state.db.ping().map_err(|e| {
        api_err(
            StatusCode::SERVICE_UNAVAILABLE,
            "DB_UNAVAILABLE",
            &format!("数据库连接探活失败: {e}"),
            &req_id,
        )
    })?;
    Ok(Json(json!({
        "ready": true,
        "database": "ok",
        "request_id": req_id,
        "timestamp": Utc::now().to_rfc3339()
    })))
}

async fn providers_handler(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!(state.cfg.provider_health()))
}

async fn metrics_handler(State(state): State<Arc<AppState>>) -> Json<Value> {
    let snap = state.metrics.snapshot(state.limiter.active_buckets());
    Json(json!(snap))
}

#[derive(Deserialize)]
struct RegisterReq {
    phone_or_email: String,
    password: String,
    nickname: Option<String>,
}

async fn register_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    Json(req): Json<RegisterReq>,
) -> Result<Json<Value>, ApiError> {
    let user = state
        .db
        .register_user(&req.phone_or_email, &req.password, req.nickname.as_deref())
        .map_err(|e| api_err(StatusCode::BAD_REQUEST, "REGISTER_FAILED", &e.to_string(), &req_id))?;

    let (access_token, refresh_token) =
        issue_token_pair(&user.id, &state.cfg.jwt_secret).map_err(|e| internal_err(e, &req_id))?;

    Ok(Json(json!({
        "access_token": access_token,
        "refresh_token": refresh_token,
        "expires_in_sec": 7200,
        "token_type": "Bearer",
        "user": user
    })))
}

#[derive(Deserialize)]
struct LoginReq {
    phone_or_email: String,
    password: Option<String>,
    nickname: Option<String>,
}

async fn login_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    Json(req): Json<LoginReq>,
) -> Result<Json<Value>, ApiError> {
    let user = match req.password.as_deref().filter(|p| !p.is_empty()) {
        Some(pw) => state
            .db
            .authenticate_user(&req.phone_or_email, pw)
            .map_err(|e| api_err(StatusCode::UNAUTHORIZED, "INVALID_CREDENTIALS", &e.to_string(), &req_id))?,
        None if !state.cfg.is_production() => state
            .db
            .login_or_create_user(req.phone_or_email.trim(), req.nickname.as_deref())
            .map_err(|e| internal_err(e, &req_id))?,
        None => {
            return Err(api_err(
                StatusCode::BAD_REQUEST,
                "PASSWORD_REQUIRED",
                "生产环境登录必须提供密码",
                &req_id,
            ));
        }
    };

    let (access_token, refresh_token) =
        issue_token_pair(&user.id, &state.cfg.jwt_secret).map_err(|e| internal_err(e, &req_id))?;

    Ok(Json(json!({
        "access_token": access_token,
        "refresh_token": refresh_token,
        "expires_in_sec": 7200,
        "token_type": "Bearer",
        "user": user
    })))
}

#[derive(Deserialize)]
struct RefreshReq {
    refresh_token: String,
}

async fn refresh_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    Json(req): Json<RefreshReq>,
) -> Result<Json<Value>, ApiError> {
    let decoded = decode::<Claims>(
        req.refresh_token.trim(),
        &DecodingKey::from_secret(state.cfg.jwt_secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| {
        api_err(
            StatusCode::UNAUTHORIZED,
            "INVALID_REFRESH_TOKEN",
            "Refresh Token 无效或已过期，请重新登录",
            &req_id,
        )
    })?;

    if decoded.claims.token_type != "refresh" {
        return Err(api_err(
            StatusCode::UNAUTHORIZED,
            "WRONG_TOKEN_TYPE",
            "请提供有效的 Refresh Token",
            &req_id,
        ));
    }

    let user = state
        .db
        .get_user(&decoded.claims.sub)
        .map_err(|e| internal_err(e, &req_id))?;
    let (access_token, refresh_token) =
        issue_token_pair(&user.id, &state.cfg.jwt_secret).map_err(|e| internal_err(e, &req_id))?;

    Ok(Json(json!({
        "access_token": access_token,
        "refresh_token": refresh_token,
        "expires_in_sec": 7200,
        "token_type": "Bearer",
        "user": user
    })))
}

async fn me_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let user = state.db.get_user(&uid).map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!(user)))
}

async fn dashboard_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let stats = state
        .db
        .get_dashboard_stats(&uid)
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!(stats)))
}

async fn list_words_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let _uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let words = state.db.list_words().map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!({ "items": words })))
}

async fn mastery_map_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let items = state
        .db
        .list_mastery_entries(&uid)
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!({ "items": items })))
}

#[derive(Deserialize)]
struct DueQuery {
    limit: Option<usize>,
    wordbook: Option<String>,
    include_future: Option<bool>,
}

async fn due_cards_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Query(q): Query<DueQuery>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let cards = state
        .db
        .get_due_cards(
            &uid,
            q.limit.unwrap_or(20).min(200),
            q.wordbook.as_deref(),
            q.include_future.unwrap_or(false),
        )
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!({ "items": cards })))
}

async fn list_wordbooks_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let items = state
        .db
        .list_wordbooks(&uid)
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!({ "items": items })))
}

#[derive(Deserialize)]
struct CreateWordbookReq {
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    category: String,
}

async fn create_wordbook_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<CreateWordbookReq>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let wb = state
        .db
        .create_wordbook(&uid, &req.name, &req.description, &req.category)
        .map_err(|e| bad_request_err(e, &req_id))?;
    Ok(Json(json!(wb)))
}

#[derive(Deserialize)]
struct DeleteWordbookReq {
    name: String,
}

async fn delete_wordbook_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<DeleteWordbookReq>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    state
        .db
        .delete_wordbook(&uid, &req.name)
        .map_err(|e| bad_request_err(e, &req_id))?;
    Ok(Json(json!({ "deleted": req.name })))
}

#[derive(Deserialize)]
struct SubmitReviewReq {
    word_id: String,
    rating: u8,
    mode: PracticeMode,
    duration_ms: u32,
}

async fn submit_review_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<SubmitReviewReq>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let outcome = state
        .db
        .submit_review(&uid, &req.word_id, req.rating, req.mode, req.duration_ms)
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!(outcome)))
}

#[derive(Deserialize)]
struct SaveSegmentWordReq {
    lemma: String,
    meaning_zh: String,
    phonetic_us: String,
    segment_id: String,
    source_sentence: String,
}

async fn save_word_from_segment_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<SaveSegmentWordReq>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let saved = state
        .db
        .save_word_from_segment(
            &uid,
            &req.lemma,
            &req.meaning_zh,
            &req.phonetic_us,
            &req.segment_id,
            &req.source_sentence,
        )
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!(saved)))
}

#[derive(Deserialize)]
struct BatchImportWordsReq {
    wordbook: String,
    items: Vec<ImportWordInput>,
}

async fn batch_import_words_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<BatchImportWordsReq>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    if req.items.len() > 10_000 {
        return Err(api_err(
            StatusCode::BAD_REQUEST,
            "BATCH_TOO_LARGE",
            "单次批量导入上限为 10,000 词，请分批导入",
            &req_id,
        ));
    }
    let result = state
        .db
        .batch_import_words(&uid, &req.items, &req.wordbook)
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!(result)))
}

async fn list_listening_materials_handler(State(state): State<Arc<AppState>>) -> Json<Value> {
    let items = state.db.list_listening_materials();
    Json(json!({ "items": items }))
}

#[derive(Deserialize)]
struct DictationCheckReq {
    expected_text: String,
    actual_text: String,
}

async fn dictation_check_handler(Json(req): Json<DictationCheckReq>) -> Json<Value> {
    Json(json!(check_dictation(&req.expected_text, &req.actual_text)))
}

async fn sync_push_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<SyncPushRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let resp = state
        .db
        .sync_push_pull(&uid, req)
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!(resp)))
}

async fn context_lookup_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<ContextLookupRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let reserved = state
        .db
        .reserve_ai_credits(&uid, 1)
        .map_err(|e| internal_err(e, &req_id))?;
    if !reserved {
        return Err(quota_exceeded_err(&req_id));
    }

    match state.ai.context_lookup(&req).await {
        Ok(res) => {
            if res.cached {
                // 缓存命中全额退还预扣算力，实现 0 成本高频查词
                let _ = state.db.refund_ai_credits(&uid, 1);
            }
            let _ = state.db.log_ai_usage(
                &uid,
                "context_lookup",
                "dashscope",
                &res.model_used,
                if res.cached { 0 } else { 1 },
                res.cached,
            );
            Ok(Json(json!(res)))
        }
        Err(e) => {
            let _ = state.db.refund_ai_credits(&uid, 1);
            Err(bad_request_err(e, &req_id))
        }
    }
}

async fn grade_sentence_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<SentenceGradingRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let cost = 2;
    if !state
        .db
        .reserve_ai_credits(&uid, cost)
        .map_err(|e| internal_err(e, &req_id))?
    {
        return Err(quota_exceeded_err(&req_id));
    }

    match state.ai.grade_sentence(&req).await {
        Ok(res) => {
            if res.credits_cost < cost {
                let _ = state.db.refund_ai_credits(&uid, cost - res.credits_cost);
            }
            let _ = state.db.log_ai_usage(
                &uid,
                "grade_sentence",
                "deepseek",
                &res.model_used,
                res.credits_cost,
                false,
            );
            Ok(Json(json!(res)))
        }
        Err(e) => {
            let _ = state.db.refund_ai_credits(&uid, cost);
            Err(bad_request_err(e, &req_id))
        }
    }
}

async fn speech_analysis_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<SpeechAnalysisRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    if !state
        .db
        .reserve_ai_credits(&uid, 1)
        .map_err(|e| internal_err(e, &req_id))?
    {
        return Err(quota_exceeded_err(&req_id));
    }
    match state.ai.analyze_speech_and_grammar(&req).await {
        Ok(res) => {
            let _ = state.db.log_ai_usage(
                &uid,
                "speech_analysis",
                "deepseek",
                &res.model_used,
                res.credits_cost,
                false,
            );
            Ok(Json(json!(res)))
        }
        Err(e) => {
            let _ = state.db.refund_ai_credits(&uid, 1);
            Err(bad_request_err(e, &req_id))
        }
    }
}

async fn vocab_story_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<VocabStoryRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let cost = 2;
    if !state
        .db
        .reserve_ai_credits(&uid, cost)
        .map_err(|e| internal_err(e, &req_id))?
    {
        return Err(quota_exceeded_err(&req_id));
    }
    match state.ai.generate_vocab_story(&req).await {
        Ok(res) => {
            if res.credits_cost < cost {
                let _ = state.db.refund_ai_credits(&uid, cost - res.credits_cost);
            }
            let _ = state.db.log_ai_usage(
                &uid,
                "vocab_story",
                "deepseek",
                &res.model_used,
                res.credits_cost,
                false,
            );
            Ok(Json(json!(res)))
        }
        Err(e) => {
            let _ = state.db.refund_ai_credits(&uid, cost);
            Err(bad_request_err(e, &req_id))
        }
    }
}

async fn enrich_words_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<EnrichWordsRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let has_llm_key = !state.cfg.dashscope_api_key.trim().is_empty()
        || !state.cfg.deepseek_api_key.trim().is_empty();
    let reserved_cost = if has_llm_key { 1 } else { 0 };
    if reserved_cost > 0
        && !state
            .db
            .reserve_ai_credits(&uid, reserved_cost)
            .map_err(|e| internal_err(e, &req_id))?
    {
        return Err(quota_exceeded_err(&req_id));
    }
    match state.ai.enrich_words(&req).await {
        Ok(res) => {
            if reserved_cost > res.credits_cost {
                let _ = state.db.refund_ai_credits(&uid, reserved_cost - res.credits_cost);
            }
            let _ = state.db.log_ai_usage(
                &uid,
                "enrich_words",
                if has_llm_key { "qwen" } else { "dictionary" },
                &res.model_used,
                res.credits_cost,
                false,
            );

            // 导入补全后在后台静默预热所选发音引擎的磁盘音频缓存（美音 + 英音）
            if req.warm_audio && state.tts.get_runtime_config().active_provider != "browser_local" {
                let tts_state = state.clone();
                let lemmas: Vec<String> = res
                    .items
                    .iter()
                    .take(30)
                    .map(|it| it.lemma.clone())
                    .collect();
                tokio::spawn(async move {
                    let sem = Arc::new(tokio::sync::Semaphore::new(4));
                    let mut js = tokio::task::JoinSet::new();
                    for lemma in lemmas {
                        for accent in ["US", "UK"] {
                            let s = tts_state.clone();
                            let w = lemma.clone();
                            let acc = accent.to_string();
                            let permit_sem = sem.clone();
                            js.spawn(async move {
                                let _permit = permit_sem.acquire_owned().await;
                                let _ = s
                                    .tts
                                    .synthesize(&TtsSynthesizeRequest {
                                        text: w,
                                        accent: acc,
                                        rate: 1.0,
                                        provider_override: None,
                                    })
                                    .await;
                            });
                        }
                    }
                    while js.join_next().await.is_some() {}
                });
            }

            Ok(Json(json!(res)))
        }
        Err(e) => {
            if reserved_cost > 0 {
                let _ = state.db.refund_ai_credits(&uid, reserved_cost);
            }
            Err(bad_request_err(e, &req_id))
        }
    }
}

async fn retell_grade_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<RetellGradeRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let cost = 2;
    if !state
        .db
        .reserve_ai_credits(&uid, cost)
        .map_err(|e| internal_err(e, &req_id))?
    {
        return Err(quota_exceeded_err(&req_id));
    }
    match state.ai.grade_retell(&req).await {
        Ok(res) => {
            if res.credits_cost < cost {
                let _ = state.db.refund_ai_credits(&uid, cost - res.credits_cost);
            }
            let _ = state.db.log_ai_usage(
                &uid,
                "retell_grade",
                "deepseek",
                &res.model_used,
                res.credits_cost,
                false,
            );
            Ok(Json(json!(res)))
        }
        Err(e) => {
            let _ = state.db.refund_ai_credits(&uid, cost);
            Err(bad_request_err(e, &req_id))
        }
    }
}

async fn roleplay_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<RoleplayRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let cost = 3;
    if !state
        .db
        .reserve_ai_credits(&uid, cost)
        .map_err(|e| internal_err(e, &req_id))?
    {
        return Err(quota_exceeded_err(&req_id));
    }

    match state.ai.roleplay_turn(&req).await {
        Ok(res) => {
            if res.credits_cost < cost {
                let _ = state.db.refund_ai_credits(&uid, cost - res.credits_cost);
            }
            let _ = state.db.log_ai_usage(
                &uid,
                "roleplay",
                "deepseek",
                &res.model_used,
                res.credits_cost,
                false,
            );
            Ok(Json(json!(res)))
        }
        Err(e) => {
            let _ = state.db.refund_ai_credits(&uid, cost);
            Err(bad_request_err(e, &req_id))
        }
    }
}

async fn assess_pronunciation_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<PronunciationAssessRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let cost = 2;
    if !state
        .db
        .reserve_ai_credits(&uid, cost)
        .map_err(|e| internal_err(e, &req_id))?
    {
        return Err(quota_exceeded_err(&req_id));
    }

    match state.pronunciation.assess(&req).await {
        Ok(res) => {
            let _ = state.db.log_ai_usage(
                &uid,
                "pronunciation_assess",
                &res.provider,
                "ise-phoneme-v2",
                cost,
                false,
            );
            Ok(Json(json!(res)))
        }
        Err(e) => {
            let _ = state.db.refund_ai_credits(&uid, cost);
            Err(internal_err(e, &req_id))
        }
    }
}

async fn omni_session_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let user = state.db.get_user(&uid).map_err(|e| internal_err(e, &req_id))?;
    if user.speaking_minutes_remaining <= 0 {
        return Err(api_err(
            StatusCode::PAYMENT_REQUIRED,
            "SPEAKING_QUOTA_EXCEEDED",
            "口语外教时长不足，请升级会员或购买口语算力包。",
            &req_id,
        ));
    }
    Ok(Json(json!(state.ai.issue_omni_realtime_ticket())))
}

async fn billing_plans_handler() -> Json<Value> {
    Json(json!({ "plans": commercial_plans() }))
}

async fn billing_checkout_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<CheckoutRequest>,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let plans = commercial_plans();
    let plan = plans.iter().find(|p| p.id == req.plan_id).ok_or_else(|| {
        api_err(
            StatusCode::BAD_REQUEST,
            "PLAN_NOT_FOUND",
            "未找到对应的套餐方案",
            &req_id,
        )
    })?;

    let configured = match req.channel.as_str() {
        "alipay" => !state.cfg.alipay_app_id.is_empty(),
        _ => !state.cfg.wechat_mch_id.is_empty(),
    };
    let mut order = create_checkout_order(plan, &req.channel, configured);
    let idem_key = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok());

    let final_trade_no = state
        .db
        .record_order_idempotent(
            &order.out_trade_no,
            &uid,
            &plan.id,
            &req.channel,
            plan.price_fen,
            idem_key,
        )
        .map_err(|e| internal_err(e, &req_id))?;
    order.out_trade_no = final_trade_no;

    Ok(Json(json!(order)))
}

async fn billing_orders_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let orders = state
        .db
        .list_user_orders(&uid)
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!({ "items": orders })))
}

#[derive(Deserialize)]
struct WebhookPayload {
    out_trade_no: String,
    #[serde(default)]
    sandbox_confirm: bool,
}

/// 商业支付 Webhook 回调（生产环境强制校验 HMAC-SHA256 签名；开发环境支持沙盒模拟付款验通完整升级闭环）
async fn billing_webhook_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    Path(channel): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<WebhookPayload>,
) -> Result<Json<Value>, ApiError> {
    let allow_sandbox = !state.cfg.is_production() && payload.sandbox_confirm;
    if !allow_sandbox {
        let sig = headers
            .get("x-listentalk-signature")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let canonical = format!("{channel}:{}", payload.out_trade_no);
        if !verify_webhook_signature(&state.cfg.webhook_secret, &canonical, sig) {
            return Err(api_err(
                StatusCode::UNAUTHORIZED,
                "INVALID_WEBHOOK_SIGNATURE",
                "支付回调签名校验失败",
                &req_id,
            ));
        }
    }

    let plans = commercial_plans();
    let (applied, user_id) = state
        .db
        .fulfill_payment_order(&payload.out_trade_no, &plans)
        .map_err(|e| bad_request_err(e, &req_id))?;
    let user = state
        .db
        .get_user(&user_id)
        .map_err(|e| internal_err(e, &req_id))?;

    Ok(Json(json!({
        "out_trade_no": payload.out_trade_no,
        "channel": channel,
        "fulfilled_now": applied,
        "idempotent_replay": !applied,
        "user": user
    })))
}

async fn tts_config_get_handler(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!(state.tts.describe()))
}

async fn tts_config_update_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(next): Json<TtsRuntimeConfig>,
) -> Result<Json<Value>, ApiError> {
    let _uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let updated = state
        .tts
        .update_runtime_config(next)
        .map_err(|e| bad_request_err(e, &req_id))?;
    if let Ok(serialized) = serde_json::to_string(&updated) {
        let _ = state.db.set_system_setting("tts_config", &serialized);
    }
    Ok(Json(json!(state.tts.describe())))
}

async fn tts_synthesize_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    Json(req): Json<TtsSynthesizeRequest>,
) -> Result<Response, ApiError> {
    let out = state
        .tts
        .synthesize(&req)
        .await
        .map_err(|e| bad_request_err(e, &req_id))?;

    match out {
        TtsSynthesizeOutput::Audio {
            bytes,
            content_type,
            provider_used,
            cache_hit,
            fallback_from,
        } => {
            let mut resp = (StatusCode::OK, bytes).into_response();
            let headers = resp.headers_mut();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
            if let Ok(v) = HeaderValue::from_str(&provider_used) {
                headers.insert(header::HeaderName::from_static("x-tts-provider"), v);
            }
            headers.insert(
                header::HeaderName::from_static("x-tts-cache"),
                HeaderValue::from_static(if cache_hit { "HIT" } else { "MISS" }),
            );
            if let Some(from) = fallback_from {
                if let Ok(v) = HeaderValue::from_str(&from) {
                    headers.insert(header::HeaderName::from_static("x-tts-fallback-from"), v);
                }
            }
            Ok(resp)
        }
        TtsSynthesizeOutput::UseClientLocal {
            reason,
            fallback_from,
        } => {
            let mut resp = (
                StatusCode::OK,
                Json(json!({
                    "fallback_local": true,
                    "reason": reason,
                    "fallback_from": fallback_from
                })),
            )
                .into_response();
            resp.headers_mut().insert(
                header::HeaderName::from_static("x-tts-provider"),
                HeaderValue::from_static("browser_local"),
            );
            if let Some(from) = fallback_from {
                if let Ok(v) = HeaderValue::from_str(&from) {
                    resp.headers_mut()
                        .insert(header::HeaderName::from_static("x-tts-fallback-from"), v);
                }
            }
            Ok(resp)
        }
    }
}

async fn tts_phoneme_synthesize_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    Json(req): Json<PhonemeSynthesizeRequest>,
) -> Result<Response, ApiError> {
    let out = state
        .tts
        .synthesize_phoneme(&req)
        .await
        .map_err(|e| bad_request_err(e, &req_id))?;

    match out {
        TtsSynthesizeOutput::Audio {
            bytes,
            content_type,
            provider_used,
            cache_hit,
            fallback_from,
        } => {
            let mut resp = (StatusCode::OK, bytes).into_response();
            let headers = resp.headers_mut();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
            if let Ok(v) = HeaderValue::from_str(&provider_used) {
                headers.insert(header::HeaderName::from_static("x-tts-provider"), v);
            }
            headers.insert(
                header::HeaderName::from_static("x-tts-cache"),
                HeaderValue::from_static(if cache_hit { "HIT" } else { "MISS" }),
            );
            if let Some(from) = fallback_from {
                if let Ok(v) = HeaderValue::from_str(&from) {
                    headers.insert(header::HeaderName::from_static("x-tts-fallback-from"), v);
                }
            }
            Ok(resp)
        }
        TtsSynthesizeOutput::UseClientLocal {
            reason,
            fallback_from,
        } => {
            let mut resp = (
                StatusCode::OK,
                Json(json!({
                    "use_offline_ipa": true,
                    "provider_used": "wikimedia_ipa",
                    "reason": reason,
                    "fallback_from": fallback_from
                })),
            )
                .into_response();
            resp.headers_mut().insert(
                header::HeaderName::from_static("x-tts-provider"),
                HeaderValue::from_static("wikimedia_ipa"),
            );
            if let Some(from) = fallback_from {
                if let Ok(v) = HeaderValue::from_str(&from) {
                    resp.headers_mut()
                        .insert(header::HeaderName::from_static("x-tts-fallback-from"), v);
                }
            }
            Ok(resp)
        }
    }
}

async fn tts_phoneme_upload_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Json(req): Json<CustomPhonemeUploadRequest>,
) -> Result<Json<Value>, ApiError> {
    let _uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let record = state
        .tts
        .save_custom_phoneme_audio(&req)
        .map_err(|e| bad_request_err(e, &req_id))?;
    Ok(Json(json!({
        "record": record,
        "tts_config": state.tts.describe()
    })))
}

async fn tts_phoneme_delete_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
    Path(key): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let _uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let deleted = state
        .tts
        .delete_custom_phoneme_audio(&key)
        .map_err(|e| bad_request_err(e, &req_id))?;
    Ok(Json(json!({
        "deleted": deleted,
        "tts_config": state.tts.describe()
    })))
}

async fn tts_cache_clear_handler(
    State(state): State<Arc<AppState>>,
    Extension(req_id): Extension<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let _uid = resolve_auth_user(&headers, &state.cfg, &req_id)?;
    let removed = state
        .tts
        .clear_cache()
        .map_err(|e| internal_err(e, &req_id))?;
    Ok(Json(json!({
        "removed_files": removed,
        "cache_stats": state.tts.cache_stats()
    })))
}

fn api_err(status: StatusCode, code: &str, message: &str, req_id: &str) -> ApiError {
    (
        status,
        Json(json!({
            "code": code,
            "error": message,
            "request_id": req_id,
            "timestamp": Utc::now().to_rfc3339()
        })),
    )
}

fn quota_exceeded_err(req_id: &str) -> ApiError {
    api_err(
        StatusCode::PAYMENT_REQUIRED,
        "AI_CREDITS_INSUFFICIENT",
        "AI 算力点余额不足，请升级 VIP/Pro 会员或充值算力包。",
        req_id,
    )
}

fn internal_err(err: anyhow::Error, req_id: &str) -> ApiError {
    tracing::error!(request_id = %req_id, "internal server error: {err:?}");
    api_err(
        StatusCode::INTERNAL_SERVER_ERROR,
        "INTERNAL_ERROR",
        &err.to_string(),
        req_id,
    )
}

fn bad_request_err(err: anyhow::Error, req_id: &str) -> ApiError {
    api_err(StatusCode::BAD_REQUEST, "BAD_REQUEST", &err.to_string(), req_id)
}
