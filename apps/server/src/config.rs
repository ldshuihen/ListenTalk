use std::env;

use serde::Serialize;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub app_env: String,
    pub host: String,
    pub port: u16,
    pub jwt_secret: String,
    pub sqlite_path: String,
    pub allowed_origins: Vec<String>,
    pub rate_limit_general_per_min: u32,
    pub rate_limit_ai_per_min: u32,
    pub webhook_secret: String,

    // 阿里云百炼 DashScope (Qwen / Qwen-TTS / CosyVoice / Paraformer)
    pub dashscope_api_key: String,
    pub dashscope_base_url: String,
    pub qwen_fast_model: String,
    pub qwen_plus_model: String,
    pub qwen_omni_model: String,
    pub dashscope_tts_model: String,

    // 微软 Azure Neural TTS (可选，月 50 万字符免费)
    pub azure_speech_key: String,
    pub azure_speech_region: String,

    // TTS 默认引擎与音频磁盘缓存目录
    pub tts_default_provider: String,
    pub tts_cache_dir: String,

    // DeepSeek 官方商业 API
    pub deepseek_api_key: String,
    pub deepseek_base_url: String,
    pub deepseek_chat_model: String,

    // 口语发音评测 (iflytek / chivox)
    pub pronunciation_provider: String,
    pub iflytek_app_id: String,
    pub iflytek_api_key: String,
    pub iflytek_api_secret: String,
    pub chivox_app_key: String,
    pub chivox_secret_key: String,

    // 微信 / 支付宝商业支付
    pub wechat_mch_id: String,
    pub alipay_app_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProviderHealth {
    pub qwen_dashscope_configured: bool,
    pub deepseek_configured: bool,
    pub iflytek_configured: bool,
    pub chivox_configured: bool,
    pub active_pronunciation_provider: String,
    pub wechat_pay_configured: bool,
    pub alipay_configured: bool,
    pub qwen_fast_model: String,
    pub deepseek_model: String,
    pub qwen_omni_model: String,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let _ = dotenvy::dotenv();
        Self {
            app_env: env::var("APP_ENV").unwrap_or_else(|_| "development".into()),
            host: env::var("SERVER_HOST").unwrap_or_else(|_| "127.0.0.1".into()),
            port: env::var("SERVER_PORT")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(8080),
            jwt_secret: env::var("JWT_SECRET")
                .unwrap_or_else(|_| "listentalk-dev-super-secret-change-in-production".into()),
            sqlite_path: env::var("SQLITE_DB_PATH")
                .unwrap_or_else(|_| "listentalk_server.db".into()),
            allowed_origins: env::var("ALLOWED_ORIGINS")
                .unwrap_or_default()
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            rate_limit_general_per_min: env::var("RATE_LIMIT_GENERAL_PER_MIN")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(240),
            rate_limit_ai_per_min: env::var("RATE_LIMIT_AI_PER_MIN")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(30),
            webhook_secret: env::var("BILLING_WEBHOOK_SECRET")
                .unwrap_or_else(|_| "listentalk-dev-webhook-secret".into()),

            dashscope_api_key: env::var("DASHSCOPE_API_KEY").unwrap_or_default(),
            dashscope_base_url: env::var("DASHSCOPE_BASE_URL")
                .unwrap_or_else(|_| "https://dashscope.aliyuncs.com/compatible-mode/v1".into()),
            qwen_fast_model: env::var("QWEN_FAST_MODEL").unwrap_or_else(|_| "qwen-turbo".into()),
            qwen_plus_model: env::var("QWEN_PLUS_MODEL").unwrap_or_else(|_| "qwen-plus".into()),
            qwen_omni_model: env::var("QWEN_OMNI_MODEL")
                .unwrap_or_else(|_| "qwen-omni-turbo-realtime".into()),
            dashscope_tts_model: env::var("DASHSCOPE_TTS_MODEL")
                .unwrap_or_else(|_| "qwen3-tts-flash".into()),

            azure_speech_key: env::var("AZURE_SPEECH_KEY").unwrap_or_default(),
            azure_speech_region: env::var("AZURE_SPEECH_REGION")
                .unwrap_or_else(|_| "eastasia".into()),

            tts_default_provider: env::var("TTS_DEFAULT_PROVIDER").unwrap_or_default(),
            tts_cache_dir: env::var("TTS_CACHE_DIR")
                .unwrap_or_else(|_| "./tts_cache".into()),

            deepseek_api_key: env::var("DEEPSEEK_API_KEY").unwrap_or_default(),
            deepseek_base_url: env::var("DEEPSEEK_BASE_URL")
                .unwrap_or_else(|_| "https://api.deepseek.com/v1".into()),
            deepseek_chat_model: env::var("DEEPSEEK_CHAT_MODEL")
                .unwrap_or_else(|_| "deepseek-chat".into()),

            pronunciation_provider: env::var("PRONUNCIATION_PROVIDER")
                .unwrap_or_else(|_| "iflytek".into()),
            iflytek_app_id: env::var("IFLYTEK_APP_ID").unwrap_or_default(),
            iflytek_api_key: env::var("IFLYTEK_API_KEY").unwrap_or_default(),
            iflytek_api_secret: env::var("IFLYTEK_API_SECRET").unwrap_or_default(),
            chivox_app_key: env::var("CHIVOX_APP_KEY").unwrap_or_default(),
            chivox_secret_key: env::var("CHIVOX_SECRET_KEY").unwrap_or_default(),

            wechat_mch_id: env::var("WECHAT_MCH_ID").unwrap_or_default(),
            alipay_app_id: env::var("ALIPAY_APP_ID").unwrap_or_default(),
        }
    }

    pub fn is_production(&self) -> bool {
        self.app_env.eq_ignore_ascii_case("production")
    }

    /// 生产环境启动强校验：禁止携带默认弱密钥上线
    pub fn validate_for_startup(&self) -> anyhow::Result<()> {
        if self.is_production() {
            if self.jwt_secret.len() < 32 || self.jwt_secret.contains("dev-super-secret") {
                anyhow::bail!("生产环境启动被拒绝：必须配置长度 >= 32 字符的强随机 JWT_SECRET");
            }
            if self.webhook_secret.contains("dev-webhook-secret") {
                anyhow::bail!("生产环境启动被拒绝：必须配置正式 BILLING_WEBHOOK_SECRET");
            }
        }
        Ok(())
    }

    pub fn provider_health(&self) -> ProviderHealth {
        ProviderHealth {
            qwen_dashscope_configured: !self.dashscope_api_key.trim().is_empty(),
            deepseek_configured: !self.deepseek_api_key.trim().is_empty(),
            iflytek_configured: !self.iflytek_app_id.trim().is_empty()
                && !self.iflytek_api_key.trim().is_empty()
                && !self.iflytek_api_secret.trim().is_empty(),
            chivox_configured: !self.chivox_app_key.trim().is_empty()
                && !self.chivox_secret_key.trim().is_empty(),
            active_pronunciation_provider: self.pronunciation_provider.clone(),
            wechat_pay_configured: !self.wechat_mch_id.trim().is_empty(),
            alipay_configured: !self.alipay_app_id.trim().is_empty(),
            qwen_fast_model: self.qwen_fast_model.clone(),
            deepseek_model: self.deepseek_chat_model.clone(),
            qwen_omni_model: self.qwen_omni_model.clone(),
        }
    }
}
