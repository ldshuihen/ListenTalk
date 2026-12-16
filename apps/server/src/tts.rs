//! 企业级多源语音合成（TTS）与多源音标（IPA）编排及磁盘缓存引擎
//! 1) 文档/单词语音支持后端热切换：
//!  - baidu_tts     — 百度双口音语音（免 Key 国内高速，支持完整英文长句 + 单词，原生区分美/英音）
//!  - aliyun_tts    — 阿里云百炼 Qwen3-TTS（国内商业合规首选）
//!  - azure_tts     — 微软 Azure Neural TTS（美音 Aria/Guy、英音 Sonia/Ryan，每月 50 万字符免费）
//!  - youdao_dict   — 有道词典双口音代理（免 Key，仅支持单词与 2 词短语，整句自动走回退引擎）
//!  - wiktionary    — 开源词典 Wiktionary 真人单词发音 MP3（仅限单个单词，整句自动走回退引擎）
//!  - browser_local — 客户端本地系统 Web Speech API（完全离线、零流量成本）
//!
//! 2) 48 国际音标（纯音标发声）支持 6 种音源热切换：
//!  - wikimedia_ipa  — 内置离线 54 条维基语音学母语纯单音（默认最准，零延迟离线）
//!  - aliyun_ipa     — 阿里云百炼 Qwen3-TTS 自然拼读音素发声（复用 DASHSCOPE_API_KEY）
//!  - azure_ipa_ssml — 微软 Azure Neural 官方 W3C `<phoneme alphabet="ipa">` 音素级 SSML 合成
//!  - youdao_ipa     — 有道词典双口音自然拼读教学音素（免 Key）
//!  - baidu_ipa      — 百度双口音自然拼读教学音素（免 Key）
//!  - custom_ipa     — 自定义/名师上传单音录音（.mp3/.wav/.ogg/.m4a），未上传项自动回退离线纯单音

use std::{
    fs,
    path::{Path, PathBuf},
    sync::RwLock,
    time::Duration,
};

use anyhow::{anyhow, Result};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::config::AppConfig;

const MAX_TTS_TEXT_LEN: usize = 600;
const MAX_CACHE_FILES: usize = 2_000;
const MAX_CUSTOM_IPA_BYTES: usize = 2 * 1024 * 1024; // 2 MB

fn default_ipa_provider() -> String {
    "wikimedia_ipa".into()
}

fn default_ipa_word_provider() -> String {
    "youdao_dict".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsRuntimeConfig {
    /// "baidu_tts" | "aliyun_tts" | "azure_tts" | "youdao_dict" | "wiktionary" | "browser_local"
    pub active_provider: String,
    pub fallback_provider: String,
    pub us_voice: String,
    pub uk_voice: String,
    pub cache_enabled: bool,
    /// "wikimedia_ipa" | "aliyun_ipa" | "azure_ipa_ssml" | "youdao_ipa" | "baidu_ipa" | "custom_ipa"
    #[serde(default = "default_ipa_provider")]
    pub ipa_provider: String,
    /// 音标示范词音源："youdao_dict" | "wiktionary" | "aliyun_tts" | "azure_tts" | "baidu_tts" | "browser_local"
    #[serde(default = "default_ipa_word_provider")]
    pub ipa_word_provider: String,
}

impl Default for TtsRuntimeConfig {
    fn default() -> Self {
        Self {
            active_provider: "baidu_tts".into(),
            fallback_provider: "browser_local".into(),
            us_voice: "baidu-en (美音)".into(),
            uk_voice: "baidu-uk (英音)".into(),
            cache_enabled: true,
            ipa_provider: default_ipa_provider(),
            ipa_word_provider: default_ipa_word_provider(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct TtsProviderOption {
    pub id: String,
    pub name: String,
    pub description: String,
    pub configured: bool,
    pub supports_sentences: bool,
    pub commercial_ready: bool,
    pub us_voices: Vec<String>,
    pub uk_voices: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct IpaProviderOption {
    pub id: String,
    pub name: String,
    pub description: String,
    pub configured: bool,
    pub offline: bool,
    pub commercial_ready: bool,
    pub supports_custom_upload: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CustomIpaRecord {
    pub key: String,
    pub phoneme_id: String,
    pub accent: String,
    pub content_type: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TtsCacheStats {
    pub cached_files: usize,
    pub total_size_kb: u64,
    pub cache_dir: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TtsConfigView {
    pub config: TtsRuntimeConfig,
    pub providers: Vec<TtsProviderOption>,
    pub ipa_providers: Vec<IpaProviderOption>,
    pub custom_ipa_records: Vec<CustomIpaRecord>,
    pub cache_stats: TtsCacheStats,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TtsSynthesizeRequest {
    pub text: String,
    /// "US" | "UK"
    #[serde(default = "default_accent")]
    pub accent: String,
    #[serde(default = "default_rate")]
    pub rate: f32,
    /// 可选临时覆盖指定引擎用于设置页试听
    pub provider_override: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PhonemeSynthesizeRequest {
    /// 对应前端 ipaData.ts 的 PhonemeItem.id（如 "i:", "ae", "T", "S"）
    pub phoneme_id: String,
    /// 可选 IPA 符号字符串（如 "/iː/"），用于 Azure IPA SSML 精确合成
    #[serde(default)]
    pub ipa_symbol: String,
    /// "US" | "UK"
    #[serde(default = "default_accent")]
    pub accent: String,
    #[serde(default = "default_rate")]
    pub rate: f32,
    /// 可选临时覆盖指定音标音源
    pub provider_override: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CustomPhonemeUploadRequest {
    pub phoneme_id: String,
    /// "US" | "UK" | "ANY"
    #[serde(default = "default_accent")]
    pub accent: String,
    /// Base64 编码音频（允许携带 data:audio/...;base64, 前缀）
    pub audio_base64: String,
}

fn default_accent() -> String {
    "US".into()
}
fn default_rate() -> f32 {
    1.0
}

pub enum TtsSynthesizeOutput {
    Audio {
        bytes: Vec<u8>,
        content_type: &'static str,
        provider_used: String,
        cache_hit: bool,
        fallback_from: Option<String>,
    },
    UseClientLocal {
        reason: String,
        fallback_from: Option<String>,
    },
}

pub struct TtsEngine {
    cfg: AppConfig,
    http: Client,
    runtime: RwLock<TtsRuntimeConfig>,
    cache_dir: PathBuf,
}

impl TtsEngine {
    pub fn new(cfg: AppConfig, initial: Option<TtsRuntimeConfig>) -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(12))
            .build()
            .expect("failed to build TTS reqwest client");

        let default_rt = initial.unwrap_or_else(|| {
            let mut rt = TtsRuntimeConfig::default();
            if !cfg.tts_default_provider.is_empty() {
                rt.active_provider = cfg.tts_default_provider.clone();
            } else if !cfg.dashscope_api_key.trim().is_empty() {
                rt.active_provider = "aliyun_tts".into();
            } else if !cfg.azure_speech_key.trim().is_empty() {
                rt.active_provider = "azure_tts".into();
            }
            rt
        });

        let cache_dir = PathBuf::from(&cfg.tts_cache_dir);
        let _ = fs::create_dir_all(&cache_dir);

        Self {
            cfg,
            http,
            runtime: RwLock::new(default_rt),
            cache_dir,
        }
    }

    pub fn get_runtime_config(&self) -> TtsRuntimeConfig {
        self.runtime.read().unwrap().clone()
    }

    pub fn update_runtime_config(&self, next: TtsRuntimeConfig) -> Result<TtsRuntimeConfig> {
        let valid = [
            "baidu_tts",
            "aliyun_tts",
            "azure_tts",
            "youdao_dict",
            "wiktionary",
            "browser_local",
        ];
        let valid_ipa = [
            "wikimedia_ipa",
            "aliyun_ipa",
            "azure_ipa_ssml",
            "youdao_ipa",
            "baidu_ipa",
            "custom_ipa",
        ];
        if !valid.contains(&next.active_provider.as_str()) {
            return Err(anyhow!("不支持的发音引擎: {}", next.active_provider));
        }
        if !valid.contains(&next.fallback_provider.as_str()) {
            return Err(anyhow!("不支持的回退引擎: {}", next.fallback_provider));
        }
        if !valid_ipa.contains(&next.ipa_provider.as_str()) {
            return Err(anyhow!("不支持的音标音源: {}", next.ipa_provider));
        }
        if !valid.contains(&next.ipa_word_provider.as_str()) {
            return Err(anyhow!("不支持的音标示范词音源: {}", next.ipa_word_provider));
        }
        let mut guard = self.runtime.write().unwrap();
        *guard = next.clone();
        Ok(next)
    }

    pub fn describe(&self) -> TtsConfigView {
        let config = self.get_runtime_config();
        let dashscope_ready = !self.cfg.dashscope_api_key.trim().is_empty();
        let azure_ready =
            !self.cfg.azure_speech_key.trim().is_empty() && !self.cfg.azure_speech_region.trim().is_empty();

        let providers = vec![
            TtsProviderOption {
                id: "baidu_tts".into(),
                name: "百度双口音语音（免 Key 整句推荐）".into(),
                description: "国内高速直连、无需 API Key，完整支持全文长句与单词朗读，原生区分纯正美音(en)/英音(uk)（开发内测首选，商业上线建议切百炼/Azure）".into(),
                configured: true,
                supports_sentences: true,
                commercial_ready: false,
                us_voices: vec!["baidu-en (美音)".into()],
                uk_voices: vec!["baidu-uk (英音)".into()],
            },
            TtsProviderOption {
                id: "aliyun_tts".into(),
                name: "阿里云百炼 Qwen3-TTS".into(),
                description: "国内商业合规首选，复用 DASHSCOPE_API_KEY（默认 qwen3-tts-flash），高拟真神经语音，支持全文朗读与磁盘缓存复用".into(),
                configured: dashscope_ready,
                supports_sentences: true,
                commercial_ready: true,
                us_voices: vec![
                    "Ethan".into(),
                    "Jennifer".into(),
                    "Aiden".into(),
                    "Cherry".into(),
                    "Chelsie".into(),
                ],
                uk_voices: vec!["Serena".into(), "Ryan".into(), "Cherry".into()],
            },
            TtsProviderOption {
                id: "azure_tts".into(),
                name: "微软 Azure Neural TTS".into(),
                description: "全球英语教学标杆，极度纯正的美音(Aria/Guy)与英音(Sonia/Ryan)，每月 50 万字符免费商用额度".into(),
                configured: azure_ready,
                supports_sentences: true,
                commercial_ready: true,
                us_voices: vec!["en-US-AriaNeural".into(), "en-US-GuyNeural".into(), "en-US-JennyNeural".into()],
                uk_voices: vec!["en-GB-SoniaNeural".into(), "en-GB-RyanNeural".into(), "en-GB-LibbyNeural".into()],
            },
            TtsProviderOption {
                id: "youdao_dict".into(),
                name: "有道词典双口音（免 Key 单词/短语）".into(),
                description: "国内高速直连、纯正词典美音/英音（仅支持单个单词与 2 词短语，整句朗读自动交由回退引擎播报）".into(),
                configured: true,
                supports_sentences: false,
                commercial_ready: false,
                us_voices: vec!["youdao-us (type=2)".into()],
                uk_voices: vec!["youdao-uk (type=1)".into()],
            },
            TtsProviderOption {
                id: "wiktionary".into(),
                name: "开源词典真人录音（Wiktionary）".into(),
                description: "拉取维基词典单词真人录制的英/美发音 MP3（仅限单个英文单词，整句朗读自动交由回退引擎播报）".into(),
                configured: true,
                supports_sentences: false,
                commercial_ready: true,
                us_voices: vec!["human-us".into()],
                uk_voices: vec!["human-uk".into()],
            },
            TtsProviderOption {
                id: "browser_local".into(),
                name: "客户端本地系统语音（离线兜底）".into(),
                description: "使用用户电脑/手机自带系统语音引擎（Windows/Android），完全离线、零服务端带宽成本".into(),
                configured: true,
                supports_sentences: true,
                commercial_ready: true,
                us_voices: vec!["OS en-US".into()],
                uk_voices: vec!["OS en-GB".into()],
            },
        ];

        let custom_ipa_records = self.list_custom_phoneme_records();
        let ipa_providers = vec![
            IpaProviderOption {
                id: "wikimedia_ipa".into(),
                name: "内置语音学家纯单音（48/48 实测全准 · 离线默认）".into(),
                description: "已预置 54 条经逐条复听与响度校准的纯单音 .ogg，全 48 音标 100% 准确、零延迟离线可用".into(),
                configured: true,
                offline: true,
                commercial_ready: true,
                supports_custom_upload: false,
            },
            IpaProviderOption {
                id: "aliyun_ipa".into(),
                name: "阿里云百炼 Qwen3-TTS 音素（防幻觉安全模式）".into(),
                description: "复用 DASHSCOPE_API_KEY（qwen3-tts-flash），仅对实测无幻觉的 19 个音素走百炼合成；短元音与易幻觉音素自动回退离线纯单音并在徽标提示".into(),
                configured: dashscope_ready,
                offline: false,
                commercial_ready: true,
                supports_custom_upload: false,
            },
            IpaProviderOption {
                id: "azure_ipa_ssml".into(),
                name: "微软 Azure IPA SSML 专业音素".into(),
                description: "调用官方 W3C <phoneme alphabet=\"ipa\"> SSML 协议直驱神经语音精准合成全部 48 单音标（需配置 AZURE_SPEECH_KEY）".into(),
                configured: azure_ready,
                offline: false,
                commercial_ready: true,
                supports_custom_upload: false,
            },
            IpaProviderOption {
                id: "youdao_ipa".into(),
                name: "有道词典双口音音素（免 Key · 智能兜底）".into(),
                description: "34 个实测准确的长元音/双元音/辅音直连有道双口音；文本 TTS 无法纯读的短元音与特殊辅音自动回退离线纯单音并提示".into(),
                configured: true,
                offline: false,
                commercial_ready: false,
                supports_custom_upload: false,
            },
            IpaProviderOption {
                id: "baidu_ipa".into(),
                name: "百度双口音音素（免 Key · 智能兜底）".into(),
                description: "34 个实测准确的长元音/双元音/辅音直连百度双口音；文本 TTS 无法纯读的短元音与特殊辅音自动回退离线纯单音并提示".into(),
                configured: true,
                offline: false,
                commercial_ready: false,
                supports_custom_upload: false,
            },
            IpaProviderOption {
                id: "custom_ipa".into(),
                name: format!("自定义 / 名师上传录音（已上传 {} 条）", custom_ipa_records.len()),
                description: "优先播放您或教研老师为指定音标上传的 .mp3/.wav/.ogg 真人单音；尚未上传的音标自动平滑回退至内置离线纯单音".into(),
                configured: true,
                offline: false,
                commercial_ready: true,
                supports_custom_upload: true,
            },
        ];

        TtsConfigView {
            config,
            providers,
            ipa_providers,
            custom_ipa_records,
            cache_stats: self.cache_stats(),
        }
    }

    pub fn cache_stats(&self) -> TtsCacheStats {
        let mut count = 0usize;
        let mut total_bytes = 0u64;
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            for e in entries.flatten() {
                if let Ok(meta) = e.metadata() {
                    if meta.is_file() {
                        count += 1;
                        total_bytes += meta.len();
                    }
                }
            }
        }
        TtsCacheStats {
            cached_files: count,
            total_size_kb: total_bytes / 1024,
            cache_dir: self.cache_dir.display().to_string(),
        }
    }

    pub fn clear_cache(&self) -> Result<usize> {
        let mut removed = 0usize;
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            for e in entries.flatten() {
                if e.path().is_file() && fs::remove_file(e.path()).is_ok() {
                    removed += 1;
                }
            }
        }
        Ok(removed)
    }

    /// 统一合成入口：主引擎 → 磁盘缓存 → 回退引擎 → 客户端本地兜底
    pub async fn synthesize(&self, req: &TtsSynthesizeRequest) -> Result<TtsSynthesizeOutput> {
        let text = req.text.trim();
        if text.is_empty() {
            return Err(anyhow!("朗读文本不能为空"));
        }
        if text.chars().count() > MAX_TTS_TEXT_LEN {
            return Err(anyhow!("单次合成文本请控制在 {MAX_TTS_TEXT_LEN} 字符以内"));
        }

        let rt = self.get_runtime_config();
        let accent = if req.accent.eq_ignore_ascii_case("UK") {
            "UK"
        } else {
            "US"
        };
        let primary = req
            .provider_override
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&rt.active_provider)
            .to_string();

        let mut chain = vec![primary.clone()];
        if !chain.contains(&rt.fallback_provider) {
            chain.push(rt.fallback_provider.clone());
        }

        let mut last_err: Option<String> = None;

        for (step_idx, provider) in chain.into_iter().enumerate() {
            let fallback_from = if step_idx > 0 {
                Some(primary.clone())
            } else {
                None
            };

            if provider == "browser_local" {
                let reason = match (&fallback_from, &last_err) {
                    (Some(from), Some(err)) => format!("{from} 不可用（{err}），已回退本机语音"),
                    (Some(from), None) => format!("{from} 已回退本机语音"),
                    _ => "configured_local".into(),
                };
                return Ok(TtsSynthesizeOutput::UseClientLocal {
                    reason,
                    fallback_from,
                });
            }

            let voice = if accent == "UK" {
                rt.uk_voice.as_str()
            } else {
                rt.us_voice.as_str()
            };
            let cache_path = self.build_cache_path(&provider, accent, voice, text);

            if rt.cache_enabled && cache_path.exists() {
                if let Ok(bytes) = fs::read(&cache_path) {
                    if bytes.len() > 256 {
                        return Ok(TtsSynthesizeOutput::Audio {
                            content_type: detect_audio_content_type(&bytes),
                            bytes,
                            provider_used: provider,
                            cache_hit: true,
                            fallback_from,
                        });
                    }
                }
            }

            let fetched = match provider.as_str() {
                "baidu_tts" => self.synth_baidu(text, accent).await,
                "aliyun_tts" => self.synth_aliyun(text, accent, voice).await,
                "azure_tts" => self.synth_azure(text, accent, voice, req.rate).await,
                "youdao_dict" => self.synth_youdao(text, accent).await,
                "wiktionary" => self.synth_wiktionary_word(text, accent).await,
                _ => Err(anyhow!("unknown provider")),
            };

            match fetched {
                Ok((bytes, content_type)) if bytes.len() > 256 => {
                    if rt.cache_enabled {
                        self.write_cache_bounded(&cache_path, &bytes);
                    }
                    return Ok(TtsSynthesizeOutput::Audio {
                        bytes,
                        content_type,
                        provider_used: provider,
                        cache_hit: false,
                        fallback_from,
                    });
                }
                Ok(_) => {
                    tracing::warn!("TTS [{provider}] 返回空音频，尝试回退链路");
                    last_err = Some("返回空音频".into());
                }
                Err(e) => {
                    tracing::warn!("TTS [{provider}] 合成失败，尝试回退链路: {e}");
                    last_err = Some(e.to_string());
                }
            }
        }

        let reason = match last_err {
            Some(err) => format!("{primary} 不可用（{err}），已回退本机语音"),
            None => "upstream_unavailable_fallback_local".into(),
        };
        Ok(TtsSynthesizeOutput::UseClientLocal {
            reason,
            fallback_from: Some(primary),
        })
    }

    fn build_cache_path(&self, provider: &str, accent: &str, voice: &str, text: &str) -> PathBuf {
        let mut hasher = Sha256::new();
        hasher.update(provider.as_bytes());
        hasher.update(b"|");
        hasher.update(accent.as_bytes());
        hasher.update(b"|");
        hasher.update(voice.as_bytes());
        hasher.update(b"|");
        hasher.update(text.trim().to_lowercase().as_bytes());
        let digest = hasher.finalize();
        let hex: String = digest.iter().take(16).map(|b| format!("{b:02x}")).collect();
        self.cache_dir.join(format!("{provider}_{accent}_{hex}.mp3"))
    }

    fn write_cache_bounded(&self, path: &Path, bytes: &[u8]) {
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            if entries.count() >= MAX_CACHE_FILES {
                return;
            }
        }
        let _ = fs::write(path, bytes);
    }

    /// 1. 阿里云百炼 Qwen3-TTS REST 合成（复用 DASHSCOPE_API_KEY，支持 qwen3-tts-flash 与纯正英文发音）
    async fn synth_aliyun(
        &self,
        text: &str,
        accent: &str,
        voice: &str,
    ) -> Result<(Vec<u8>, &'static str)> {
        if self.cfg.dashscope_api_key.trim().is_empty() {
            return Err(anyhow!("DASHSCOPE_API_KEY 未配置"));
        }
        let allowed_voices = [
            "Ethan", "Jennifer", "Aiden", "Cherry", "Chelsie", "Serena", "Ryan",
        ];
        let chosen_voice = if allowed_voices.contains(&voice.trim()) {
            voice.trim()
        } else if accent == "UK" {
            "Serena"
        } else {
            "Ethan"
        };

        let body = json!({
            "model": self.cfg.dashscope_tts_model,
            "input": {
                "text": text,
                "voice": chosen_voice,
                "language_type": "English"
            }
        });

        let resp = self
            .http
            .post("https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation")
            .bearer_auth(self.cfg.dashscope_api_key.trim())
            .json(&body)
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err = resp.text().await.unwrap_or_default();
            return Err(anyhow!("百炼 TTS 返回 {status}: {err}"));
        }

        let val: Value = resp.json().await?;
        if let Some(audio_url) = val["output"]["audio"]["url"].as_str().filter(|s| s.starts_with("http")) {
            let audio_resp = self.http.get(audio_url).send().await?;
            let bytes = audio_resp.bytes().await?.to_vec();
            let ct = detect_audio_content_type(&bytes);
            return Ok((bytes, ct));
        }
        if let Some(b64) = val["output"]["audio"]["data"].as_str().filter(|s| !s.is_empty()) {
            let bytes = BASE64.decode(b64)?;
            let ct = detect_audio_content_type(&bytes);
            return Ok((bytes, ct));
        }
        Err(anyhow!("百炼 TTS 响应未包含音频数据"))
    }

    /// 2. 微软 Azure Neural TTS（官方商业 SSML 接口）
    async fn synth_azure(
        &self,
        text: &str,
        accent: &str,
        voice: &str,
        rate: f32,
    ) -> Result<(Vec<u8>, &'static str)> {
        if self.cfg.azure_speech_key.trim().is_empty() || self.cfg.azure_speech_region.trim().is_empty() {
            return Err(anyhow!("AZURE_SPEECH_KEY / AZURE_SPEECH_REGION 未配置"));
        }
        let lang = if accent == "UK" { "en-GB" } else { "en-US" };
        let voice_name = if voice.contains("Neural") {
            voice
        } else if accent == "UK" {
            "en-GB-SoniaNeural"
        } else {
            "en-US-AriaNeural"
        };
        let rate_pct = (((rate.clamp(0.5, 1.8) - 1.0) * 100.0).round() as i32).clamp(-50, 80);
        let escaped = text
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");

        let ssml = format!(
            "<speak version='1.0' xml:lang='{lang}'><voice xml:lang='{lang}' name='{voice_name}'><prosody rate='{rate_pct:+}%'>{escaped}</prosody></voice></speak>"
        );

        let url = format!(
            "https://{}.tts.speech.microsoft.com/cognitiveservices/v1",
            self.cfg.azure_speech_region.trim()
        );
        let resp = self
            .http
            .post(&url)
            .header("Ocp-Apim-Subscription-Key", self.cfg.azure_speech_key.trim())
            .header("Content-Type", "application/ssml+xml")
            .header("X-Microsoft-OutputFormat", "audio-24khz-48kbitrate-mono-mp3")
            .header("User-Agent", "ListenTalk-Server")
            .body(ssml)
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Azure TTS 返回 {status}: {err}"));
        }
        Ok((resp.bytes().await?.to_vec(), "audio/mpeg"))
    }

    /// 0. 百度翻译双口音语音（lan=uk 英音 / lan=en 美音，免 Key 国内高速，完整支持单词与整句）
    async fn synth_baidu(&self, text: &str, accent: &str) -> Result<(Vec<u8>, &'static str)> {
        let lan = if accent == "UK" { "uk" } else { "en" };
        let mut url = url::Url::parse("https://fanyi.baidu.com/gettts")?;
        url.query_pairs_mut()
            .append_pair("lan", lan)
            .append_pair("text", text)
            .append_pair("spd", "3")
            .append_pair("source", "web");

        let resp = self
            .http
            .get(url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await?;
        if !resp.status().is_success() {
            return Err(anyhow!("百度语音接口返回 {}", resp.status()));
        }
        let ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_lowercase();
        let bytes = resp.bytes().await?.to_vec();
        if !ct.contains("audio") && bytes.len() < 1024 {
            return Err(anyhow!("百度语音返回非音频内容"));
        }
        Ok((bytes, "audio/mpeg"))
    }

    /// 3. 有道词典双口音语音（type=1 英音 / type=2 美音，仅支持单词与 2 词短语，整句接口会报 500）
    async fn synth_youdao(&self, text: &str, accent: &str) -> Result<(Vec<u8>, &'static str)> {
        if text.split_whitespace().count() > 2 {
            return Err(anyhow!("有道词典仅支持单词或2词短语，整句自动回退"));
        }
        let accent_type = if accent == "UK" { "1" } else { "2" };
        let mut url = url::Url::parse("https://dict.youdao.com/dictvoice")?;
        url.query_pairs_mut()
            .append_pair("audio", text)
            .append_pair("type", accent_type);

        let resp = self
            .http
            .get(url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await?;
        if !resp.status().is_success() {
            return Err(anyhow!("有道语音接口返回 {}", resp.status()));
        }
        Ok((resp.bytes().await?.to_vec(), "audio/mpeg"))
    }

    /// 4. 开源词典 Wiktionary 真人录音 MP3（仅限单个单词）
    async fn synth_wiktionary_word(
        &self,
        text: &str,
        accent: &str,
    ) -> Result<(Vec<u8>, &'static str)> {
        if text.contains(' ') {
            return Err(anyhow!("Wiktionary 仅支持单个单词真人录音，整句自动回退"));
        }
        let clean: String = text
            .chars()
            .filter(|c| c.is_ascii_alphabetic() || *c == '-')
            .collect::<String>()
            .to_lowercase();
        if clean.is_empty() {
            return Err(anyhow!("非纯英文单词"));
        }

        let url = format!("https://api.dictionaryapi.dev/api/v2/entries/en/{clean}");
        let resp = self.http.get(&url).send().await?;
        if !resp.status().is_success() {
            return Err(anyhow!("Wiktionary 未收录该词"));
        }
        let val: Value = resp.json().await?;
        let phonetics = val
            .as_array()
            .and_then(|a| a.first())
            .and_then(|f| f["phonetics"].as_array())
            .ok_or_else(|| anyhow!("无音标音频节点"))?;

        let mut preferred_url: Option<String> = None;
        let mut any_url: Option<String> = None;
        for p in phonetics {
            if let Some(a) = p["audio"].as_str().filter(|s| s.starts_with("http")) {
                let lower = a.to_lowercase();
                if any_url.is_none() {
                    any_url = Some(a.to_string());
                }
                if accent == "UK" && (lower.contains("-uk.") || lower.contains("-gb.")) {
                    preferred_url = Some(a.to_string());
                    break;
                }
                if accent == "US" && lower.contains("-us.") {
                    preferred_url = Some(a.to_string());
                    break;
                }
            }
        }

        let target = preferred_url
            .or(any_url)
            .ok_or_else(|| anyhow!("该词暂无真人录音"))?;
        let audio_bytes = self.http.get(&target).send().await?.bytes().await?.to_vec();
        Ok((audio_bytes, "audio/mpeg"))
    }

    fn custom_ipa_dir(&self) -> PathBuf {
        self.cache_dir.join("custom_ipa")
    }

    /// 音标学习专用：多源单音合成入口（支持 6 种音源热切换 + 自定义上传音频 + 优雅回退内置离线纯单音）
    pub async fn synthesize_phoneme(
        &self,
        req: &PhonemeSynthesizeRequest,
    ) -> Result<TtsSynthesizeOutput> {
        let phoneme_id = req.phoneme_id.trim();
        if phoneme_id.is_empty() {
            return Err(anyhow!("phoneme_id 不能为空"));
        }
        let rt = self.get_runtime_config();
        let accent = if req.accent.eq_ignore_ascii_case("UK") {
            "UK"
        } else {
            "US"
        };
        let provider = req
            .provider_override
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&rt.ipa_provider)
            .to_string();

        if provider == "wikimedia_ipa" {
            return Ok(TtsSynthesizeOutput::UseClientLocal {
                reason: "configured_offline_ipa".into(),
                fallback_from: None,
            });
        }

        let slug = canonical_phoneme_slug(phoneme_id);

        if provider == "custom_ipa" {
            if let Some((bytes, content_type)) = self.load_custom_phoneme_audio(&slug, accent) {
                return Ok(TtsSynthesizeOutput::Audio {
                    bytes,
                    content_type,
                    provider_used: "custom_ipa".into(),
                    cache_hit: true,
                    fallback_from: None,
                });
            }
            return Ok(TtsSynthesizeOutput::UseClientLocal {
                reason: format!(
                    "音标 {phoneme_id}（{accent}）尚未上传自定义录音，已自动使用内置语音学家离线纯单音"
                ),
                fallback_from: Some("custom_ipa".into()),
            });
        }

        let spec = lookup_phoneme_spec(phoneme_id);
        let ipa_clean = clean_ipa_for_ssml(
            if !req.ipa_symbol.trim().is_empty() {
                req.ipa_symbol.trim()
            } else if accent == "UK" {
                spec.ipa_uk
            } else {
                spec.ipa_us
            },
        );
        let voice = if accent == "UK" {
            rt.uk_voice.as_str()
        } else {
            rt.us_voice.as_str()
        };

        // 文本 TTS 音源安全门禁：对实测无法准确独立合成的短元音、易幻觉拟声词或丢音辅音，
        // 主动回退至 48/48 实测准确的内置离线纯单音，并在前端徽标如实说明原因。
        let resolved_cue: &str = match provider.as_str() {
            "azure_ipa_ssml" => spec.ssml_fallback_text,
            "youdao_ipa" => match spec.youdao_cue {
                Some(cue) => cue,
                None => {
                    return Ok(TtsSynthesizeOutput::UseClientLocal {
                        reason: format!(
                            "有道文本接口{} /{ipa_clean}/，已自动使用 48/48 实测准确的离线纯单音",
                            spec.fallback_hint
                        ),
                        fallback_from: Some("youdao_ipa".into()),
                    });
                }
            },
            "baidu_ipa" => match spec.baidu_cue {
                Some(cue) => cue,
                None => {
                    return Ok(TtsSynthesizeOutput::UseClientLocal {
                        reason: format!(
                            "百度文本接口{} /{ipa_clean}/，已自动使用 48/48 实测准确的离线纯单音",
                            spec.fallback_hint
                        ),
                        fallback_from: Some("baidu_ipa".into()),
                    });
                }
            },
            "aliyun_ipa" => match spec.aliyun_cue {
                Some(cue) => cue,
                None => {
                    return Ok(TtsSynthesizeOutput::UseClientLocal {
                        reason: format!(
                            "百炼大模型{} /{ipa_clean}/（防短拟声词幻觉），已自动使用 48/48 实测准确的离线纯单音",
                            spec.fallback_hint
                        ),
                        fallback_from: Some("aliyun_ipa".into()),
                    });
                }
            },
            _ => {
                return Ok(TtsSynthesizeOutput::UseClientLocal {
                    reason: format!("不支持的音标音源 {provider}，已回退离线纯单音"),
                    fallback_from: Some(provider),
                });
            }
        };

        let cache_key_text = format!("v2|{slug}|{ipa_clean}|{resolved_cue}");
        let cache_path = self.build_cache_path(
            &format!("ipa_{provider}"),
            accent,
            voice,
            &cache_key_text,
        );

        if rt.cache_enabled && cache_path.exists() {
            if let Ok(bytes) = fs::read(&cache_path) {
                if bytes.len() > 256 {
                    return Ok(TtsSynthesizeOutput::Audio {
                        content_type: detect_audio_content_type(&bytes),
                        bytes,
                        provider_used: provider,
                        cache_hit: true,
                        fallback_from: None,
                    });
                }
            }
        }

        let fetched = match provider.as_str() {
            "aliyun_ipa" => self.synth_aliyun(resolved_cue, accent, voice).await,
            "azure_ipa_ssml" => {
                self.synth_azure_ipa_ssml(&ipa_clean, resolved_cue, accent, voice, req.rate)
                    .await
            }
            "youdao_ipa" => self.synth_youdao(resolved_cue, accent).await,
            "baidu_ipa" => self.synth_baidu(resolved_cue, accent).await,
            _ => Err(anyhow!("不支持的音标音源: {provider}")),
        };

        match fetched {
            Ok((bytes, content_type)) if bytes.len() > 256 => {
                if rt.cache_enabled {
                    self.write_cache_bounded(&cache_path, &bytes);
                }
                Ok(TtsSynthesizeOutput::Audio {
                    bytes,
                    content_type,
                    provider_used: provider,
                    cache_hit: false,
                    fallback_from: None,
                })
            }
            Ok(_) => Ok(TtsSynthesizeOutput::UseClientLocal {
                reason: format!("{provider} 返回空音频，已自动回退内置离线纯单音"),
                fallback_from: Some(provider),
            }),
            Err(e) => {
                tracing::warn!("IPA [{provider}] 音标 {phoneme_id} 合成失败，回退离线纯单音: {e}");
                Ok(TtsSynthesizeOutput::UseClientLocal {
                    reason: format!("{provider} 不可用（{e}），已自动回退内置离线纯单音"),
                    fallback_from: Some(provider),
                })
            }
        }
    }

    /// 微软 Azure Neural 官方 W3C `<phoneme alphabet="ipa">` 音素级 SSML 合成
    async fn synth_azure_ipa_ssml(
        &self,
        ipa_clean: &str,
        fallback_text: &str,
        accent: &str,
        voice: &str,
        rate: f32,
    ) -> Result<(Vec<u8>, &'static str)> {
        if self.cfg.azure_speech_key.trim().is_empty()
            || self.cfg.azure_speech_region.trim().is_empty()
        {
            return Err(anyhow!("AZURE_SPEECH_KEY / AZURE_SPEECH_REGION 未配置"));
        }
        let ssml = build_azure_ipa_ssml(ipa_clean, fallback_text, accent, voice, rate);
        let url = format!(
            "https://{}.tts.speech.microsoft.com/cognitiveservices/v1",
            self.cfg.azure_speech_region.trim()
        );
        let resp = self
            .http
            .post(&url)
            .header("Ocp-Apim-Subscription-Key", self.cfg.azure_speech_key.trim())
            .header("Content-Type", "application/ssml+xml")
            .header("X-Microsoft-OutputFormat", "audio-24khz-48kbitrate-mono-mp3")
            .header("User-Agent", "ListenTalk-Server")
            .body(ssml)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let err = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Azure IPA SSML 返回 {status}: {err}"));
        }
        Ok((resp.bytes().await?.to_vec(), "audio/mpeg"))
    }

    /// 保存用户/老师上传的自定义音标录音（.mp3 / .wav / .ogg / .m4a，最大 2 MB）
    pub fn save_custom_phoneme_audio(
        &self,
        req: &CustomPhonemeUploadRequest,
    ) -> Result<CustomIpaRecord> {
        let phoneme_id = req.phoneme_id.trim();
        if phoneme_id.is_empty() {
            return Err(anyhow!("phoneme_id 不能为空"));
        }
        let accent = match req.accent.trim().to_uppercase().as_str() {
            "UK" => "UK",
            "ANY" => "ANY",
            _ => "US",
        };
        let b64_payload = req
            .audio_base64
            .trim()
            .split_once("base64,")
            .map(|(_, rest)| rest)
            .unwrap_or_else(|| req.audio_base64.trim());
        let cleaned_b64: String = b64_payload
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect();
        let bytes = BASE64
            .decode(&cleaned_b64)
            .map_err(|_| anyhow!("音频 Base64 编码格式无效"))?;

        if bytes.len() < 128 {
            return Err(anyhow!("音频文件过小，请上传有效的录音文件"));
        }
        if bytes.len() > MAX_CUSTOM_IPA_BYTES {
            return Err(anyhow!("单个音标录音请控制在 2 MB 以内"));
        }
        let (ext, content_type) = detect_upload_audio_format(&bytes)
            .ok_or_else(|| anyhow!("仅支持标准 MP3 / WAV / OGG / M4A 音频文件"))?;

        let dir = self.custom_ipa_dir();
        fs::create_dir_all(&dir)?;

        let slug = canonical_phoneme_slug(phoneme_id);
        let key = format!("{slug}__{accent}");
        // 移除同音标同口音的旧扩展名文件，避免冲突
        for old_ext in ["mp3", "wav", "ogg", "m4a"] {
            let old_path = dir.join(format!("{key}.{old_ext}"));
            if old_path.exists() {
                let _ = fs::remove_file(old_path);
            }
        }

        let target = dir.join(format!("{key}.{ext}"));
        fs::write(&target, &bytes)?;

        Ok(CustomIpaRecord {
            key,
            phoneme_id: slug_to_phoneme_id(&slug).unwrap_or_else(|| phoneme_id.to_string()),
            accent: accent.into(),
            content_type: content_type.into(),
            size_bytes: bytes.len() as u64,
        })
    }

    pub fn list_custom_phoneme_records(&self) -> Vec<CustomIpaRecord> {
        let dir = self.custom_ipa_dir();
        let mut records = Vec::new();
        let Ok(entries) = fs::read_dir(&dir) else {
            return records;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let Some((slug, accent)) = stem.rsplit_once("__") else {
                continue;
            };
            let ext = path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            let content_type = match ext.as_str() {
                "wav" => "audio/wav",
                "ogg" => "audio/ogg",
                "m4a" => "audio/mp4",
                "mp3" => "audio/mpeg",
                _ => continue,
            };
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            records.push(CustomIpaRecord {
                key: stem.to_string(),
                phoneme_id: slug_to_phoneme_id(slug).unwrap_or_else(|| slug.to_string()),
                accent: accent.to_string(),
                content_type: content_type.into(),
                size_bytes,
            });
        }
        records.sort_by(|a, b| a.key.cmp(&b.key));
        records
    }

    pub fn delete_custom_phoneme_audio(&self, key: &str) -> Result<bool> {
        let safe = key.trim();
        if safe.is_empty()
            || !safe
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            return Err(anyhow!("非法的自定义音标键名"));
        }
        let dir = self.custom_ipa_dir();
        let mut deleted = false;
        for ext in ["mp3", "wav", "ogg", "m4a"] {
            let p = dir.join(format!("{safe}.{ext}"));
            if p.exists() && fs::remove_file(p).is_ok() {
                deleted = true;
            }
        }
        Ok(deleted)
    }

    fn load_custom_phoneme_audio(&self, slug: &str, accent: &str) -> Option<(Vec<u8>, &'static str)> {
        let dir = self.custom_ipa_dir();
        let other = if accent == "UK" { "US" } else { "UK" };
        for candidate_accent in [accent, "ANY", other] {
            for (ext, ct) in [
                ("ogg", "audio/ogg"),
                ("wav", "audio/wav"),
                ("mp3", "audio/mpeg"),
                ("m4a", "audio/mp4"),
            ] {
                let p = dir.join(format!("{slug}__{candidate_accent}.{ext}"));
                if p.is_file() {
                    if let Ok(bytes) = fs::read(&p) {
                        if bytes.len() >= 128 {
                            return Some((bytes, ct));
                        }
                    }
                }
            }
        }
        None
    }
}

struct PhonemeSynthesisSpec {
    id: &'static str,
    slug: &'static str,
    ipa_us: &'static str,
    ipa_uk: &'static str,
    /// Azure IPA SSML `<phoneme alphabet="ipa">` 标签内备用文本
    ssml_fallback_text: &'static str,
    /// 经逐条实听校验无幻觉的阿里云百炼 cue（None 表示自动回退离线纯单音）
    aliyun_cue: Option<&'static str>,
    /// 经逐条实听校验准确的有道双口音 cue（None 表示自动回退离线纯单音）
    youdao_cue: Option<&'static str>,
    /// 经逐条实听校验准确的百度双口音 cue（None 表示自动回退离线纯单音）
    baidu_cue: Option<&'static str>,
    /// 自动回退时呈现给用户的透明说明
    fallback_hint: &'static str,
}

const PHONEME_SPECS: &[PhonemeSynthesisSpec] = &[
    // 长元音 5（有道/百度 5/5 实听全准；百炼 3/5 无幻觉）
    PhonemeSynthesisSpec { id: "i:", slug: "i_long", ipa_us: "iː", ipa_uk: "iː", ssml_fallback_text: "ee", aliyun_cue: None, youdao_cue: Some("ee"), baidu_cue: Some("ee"), fallback_hint: "易偏读长元音" },
    PhonemeSynthesisSpec { id: "a:", slug: "a_long", ipa_us: "ɑː", ipa_uk: "ɑː", ssml_fallback_text: "ah", aliyun_cue: Some("ah"), youdao_cue: Some("ah"), baidu_cue: Some("ah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "O:", slug: "aw_long", ipa_us: "ɔː", ipa_uk: "ɔː", ssml_fallback_text: "awe", aliyun_cue: None, youdao_cue: Some("awe"), baidu_cue: Some("awe"), fallback_hint: "易产生尾音杂音" },
    PhonemeSynthesisSpec { id: "u:", slug: "u_long", ipa_us: "uː", ipa_uk: "uː", ssml_fallback_text: "oo", aliyun_cue: Some("oo"), youdao_cue: Some("ooh"), baidu_cue: Some("ooh"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "3:", slug: "er_long", ipa_us: "ɜːr", ipa_uk: "ɜː", ssml_fallback_text: "er", aliyun_cue: Some("err"), youdao_cue: Some("er"), baidu_cue: Some("er"), fallback_hint: "无法独立准确发" },
    // 短元音 7（英语短元音无独立拼写，文本 TTS 易拼字母或混读，统一安全回退至 48/48 离线纯单音）
    PhonemeSynthesisSpec { id: "I", slug: "ih", ipa_us: "ɪ", ipa_uk: "ɪ", ssml_fallback_text: "ih", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发短元音" },
    PhonemeSynthesisSpec { id: "e", slug: "eh", ipa_us: "ɛ", ipa_uk: "e", ssml_fallback_text: "eh", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发短元音" },
    PhonemeSynthesisSpec { id: "ae", slug: "ae", ipa_us: "æ", ipa_uk: "æ", ssml_fallback_text: "aa", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发短元音" },
    PhonemeSynthesisSpec { id: "V", slug: "uh", ipa_us: "ʌ", ipa_uk: "ʌ", ssml_fallback_text: "uh", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发短元音" },
    PhonemeSynthesisSpec { id: "Q", slug: "short_o", ipa_us: "ɑ", ipa_uk: "ɒ", ssml_fallback_text: "aw", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发短元音" },
    PhonemeSynthesisSpec { id: "U", slug: "oo_short", ipa_us: "ʊ", ipa_uk: "ʊ", ssml_fallback_text: "uh", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发短元音" },
    PhonemeSynthesisSpec { id: "schwa", slug: "schwa", ipa_us: "ə", ipa_uk: "ə", ssml_fallback_text: "uh", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发短元音" },
    // 双元音 8（前 7 个有道/百度全准；/ʊə/ 避免读成整词 poor 而自动回退离线纯单音）
    PhonemeSynthesisSpec { id: "eI", slug: "ei", ipa_us: "eɪ", ipa_uk: "eɪ", ssml_fallback_text: "ay", aliyun_cue: None, youdao_cue: Some("ay"), baidu_cue: Some("ay"), fallback_hint: "易偏读双元音" },
    PhonemeSynthesisSpec { id: "aI", slug: "ai", ipa_us: "aɪ", ipa_uk: "aɪ", ssml_fallback_text: "eye", aliyun_cue: None, youdao_cue: Some("eye"), baidu_cue: Some("eye"), fallback_hint: "易触发幻觉扩写" },
    PhonemeSynthesisSpec { id: "OI", slug: "oi", ipa_us: "ɔɪ", ipa_uk: "ɔɪ", ssml_fallback_text: "oy", aliyun_cue: None, youdao_cue: Some("oy"), baidu_cue: Some("oy"), fallback_hint: "易偏读双元音" },
    PhonemeSynthesisSpec { id: "aU", slug: "au", ipa_us: "aʊ", ipa_uk: "aʊ", ssml_fallback_text: "ow", aliyun_cue: None, youdao_cue: Some("ow"), baidu_cue: Some("ow"), fallback_hint: "易偏读双元音" },
    PhonemeSynthesisSpec { id: "@U", slug: "ou", ipa_us: "oʊ", ipa_uk: "əʊ", ssml_fallback_text: "oh", aliyun_cue: Some("oh"), youdao_cue: Some("oh"), baidu_cue: Some("oh"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "I@", slug: "ia", ipa_us: "ɪr", ipa_uk: "ɪə", ssml_fallback_text: "ear", aliyun_cue: Some("ear"), youdao_cue: Some("ear"), baidu_cue: Some("ear"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "e@", slug: "ea", ipa_us: "er", ipa_uk: "eə", ssml_fallback_text: "air", aliyun_cue: None, youdao_cue: Some("air"), baidu_cue: Some("air"), fallback_hint: "易触发幻觉笑声" },
    PhonemeSynthesisSpec { id: "U@", slug: "ua", ipa_us: "ʊr", ipa_uk: "ʊə", ssml_fallback_text: "oor", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法发纯双元音" },
    // 清辅音 11（ts/θ 避免读成 zar 或整词 thin 而回退离线纯单音）
    PhonemeSynthesisSpec { id: "p", slug: "p", ipa_us: "p", ipa_uk: "p", ssml_fallback_text: "pah", aliyun_cue: Some("pah"), youdao_cue: Some("pah"), baidu_cue: Some("pah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "t", slug: "t", ipa_us: "t", ipa_uk: "t", ssml_fallback_text: "tah", aliyun_cue: Some("tah"), youdao_cue: Some("tah"), baidu_cue: Some("tah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "k", slug: "k", ipa_us: "k", ipa_uk: "k", ssml_fallback_text: "kah", aliyun_cue: Some("kah"), youdao_cue: Some("kah"), baidu_cue: Some("kah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "f", slug: "f", ipa_us: "f", ipa_uk: "f", ssml_fallback_text: "fah", aliyun_cue: Some("fah"), youdao_cue: Some("fah"), baidu_cue: Some("fah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "T", slug: "th_voiceless", ipa_us: "θ", ipa_uk: "θ", ssml_fallback_text: "thah", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发咬舌清音" },
    PhonemeSynthesisSpec { id: "s", slug: "s", ipa_us: "s", ipa_uk: "s", ssml_fallback_text: "sah", aliyun_cue: None, youdao_cue: Some("sah"), baidu_cue: Some("sah"), fallback_hint: "易叠音重复" },
    PhonemeSynthesisSpec { id: "S", slug: "sh", ipa_us: "ʃ", ipa_uk: "ʃ", ssml_fallback_text: "shah", aliyun_cue: Some("shah"), youdao_cue: Some("shh"), baidu_cue: Some("shh"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "tS", slug: "ch", ipa_us: "tʃ", ipa_uk: "tʃ", ssml_fallback_text: "chah", aliyun_cue: Some("chah"), youdao_cue: Some("cha"), baidu_cue: Some("cha"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "h", slug: "h", ipa_us: "h", ipa_uk: "h", ssml_fallback_text: "hah", aliyun_cue: Some("hah"), youdao_cue: Some("hah"), baidu_cue: Some("hah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "ts", slug: "ts", ipa_us: "ts", ipa_uk: "ts", ssml_fallback_text: "tsah", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "易丢音或拼字母，无法发纯" },
    PhonemeSynthesisSpec { id: "tr", slug: "tr", ipa_us: "tr", ipa_uk: "tr", ssml_fallback_text: "trah", aliyun_cue: None, youdao_cue: Some("tra"), baidu_cue: Some("tra"), fallback_hint: "易误读为整词" },
    // 浊辅音 11（dr 已实测修正为 "draw"；ð/ʒ/dz 回退离线纯单音）
    PhonemeSynthesisSpec { id: "b", slug: "b", ipa_us: "b", ipa_uk: "b", ssml_fallback_text: "bah", aliyun_cue: Some("bah"), youdao_cue: Some("bah"), baidu_cue: Some("bah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "d", slug: "d", ipa_us: "d", ipa_uk: "d", ssml_fallback_text: "dah", aliyun_cue: None, youdao_cue: Some("dah"), baidu_cue: Some("dah"), fallback_hint: "易清化偏音" },
    PhonemeSynthesisSpec { id: "g", slug: "g", ipa_us: "ɡ", ipa_uk: "ɡ", ssml_fallback_text: "gah", aliyun_cue: None, youdao_cue: Some("gah"), baidu_cue: Some("gah"), fallback_hint: "易触发幻觉扩写" },
    PhonemeSynthesisSpec { id: "v", slug: "v", ipa_us: "v", ipa_uk: "v", ssml_fallback_text: "vah", aliyun_cue: None, youdao_cue: Some("vah"), baidu_cue: Some("vah"), fallback_hint: "易触发幻觉扩写" },
    PhonemeSynthesisSpec { id: "D", slug: "th_voiced", ipa_us: "ð", ipa_uk: "ð", ssml_fallback_text: "the", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法独立准确发咬舌浊音" },
    PhonemeSynthesisSpec { id: "z", slug: "z", ipa_us: "z", ipa_uk: "z", ssml_fallback_text: "zah", aliyun_cue: Some("zah"), youdao_cue: Some("zah"), baidu_cue: Some("zah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "Z", slug: "zh", ipa_us: "ʒ", ipa_uk: "ʒ", ssml_fallback_text: "zhah", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法发纯孤立浊摩擦音" },
    PhonemeSynthesisSpec { id: "dZ", slug: "jh", ipa_us: "dʒ", ipa_uk: "dʒ", ssml_fallback_text: "jah", aliyun_cue: Some("jah"), youdao_cue: Some("jah"), baidu_cue: Some("jah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "r", slug: "r", ipa_us: "r", ipa_uk: "r", ssml_fallback_text: "rah", aliyun_cue: None, youdao_cue: Some("rah"), baidu_cue: Some("rah"), fallback_hint: "易触发幻觉扩写" },
    PhonemeSynthesisSpec { id: "dz", slug: "dz", ipa_us: "dz", ipa_uk: "dz", ssml_fallback_text: "dzah", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法发纯孤立破擦音" },
    PhonemeSynthesisSpec { id: "dr", slug: "dr", ipa_us: "dr", ipa_uk: "dr", ssml_fallback_text: "draw", aliyun_cue: None, youdao_cue: Some("draw"), baidu_cue: Some("draw"), fallback_hint: "易偏读成 gr" },
    // 鼻音 / 舌侧音 / 半元音 6（百度 /w/ 已实测修正为 "whoa"，彻底解决 wah->ma 误读；/ŋ/ 回退离线纯单音）
    PhonemeSynthesisSpec { id: "m", slug: "m", ipa_us: "m", ipa_uk: "m", ssml_fallback_text: "mah", aliyun_cue: Some("mah"), youdao_cue: Some("mah"), baidu_cue: Some("mah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "n", slug: "n", ipa_us: "n", ipa_uk: "n", ssml_fallback_text: "nah", aliyun_cue: Some("nah"), youdao_cue: Some("nah"), baidu_cue: Some("nah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "N", slug: "ng", ipa_us: "ŋ", ipa_uk: "ŋ", ssml_fallback_text: "ung", aliyun_cue: None, youdao_cue: None, baidu_cue: None, fallback_hint: "无法发纯孤立后鼻音" },
    PhonemeSynthesisSpec { id: "l", slug: "l", ipa_us: "l", ipa_uk: "l", ssml_fallback_text: "lah", aliyun_cue: Some("lah"), youdao_cue: Some("lah"), baidu_cue: Some("lah"), fallback_hint: "无法独立准确发" },
    PhonemeSynthesisSpec { id: "w", slug: "w", ipa_us: "w", ipa_uk: "w", ssml_fallback_text: "wah", aliyun_cue: None, youdao_cue: Some("wah"), baidu_cue: Some("whoa"), fallback_hint: "易触发幻觉扩写" },
    PhonemeSynthesisSpec { id: "j", slug: "j", ipa_us: "j", ipa_uk: "j", ssml_fallback_text: "yah", aliyun_cue: Some("yah"), youdao_cue: Some("yah"), baidu_cue: Some("yah"), fallback_hint: "无法独立准确发" },
];

const FALLBACK_SPEC: PhonemeSynthesisSpec = PhonemeSynthesisSpec {
    id: "schwa",
    slug: "schwa",
    ipa_us: "ə",
    ipa_uk: "ə",
    ssml_fallback_text: "uh",
    aliyun_cue: None,
    youdao_cue: None,
    baidu_cue: None,
    fallback_hint: "无法独立准确发短元音",
};

fn lookup_phoneme_spec(phoneme_id: &str) -> &'static PhonemeSynthesisSpec {
    PHONEME_SPECS
        .iter()
        .find(|s| s.id == phoneme_id)
        .unwrap_or(&FALLBACK_SPEC)
}

fn canonical_phoneme_slug(phoneme_id: &str) -> String {
    if let Some(spec) = PHONEME_SPECS.iter().find(|s| s.id == phoneme_id) {
        return spec.slug.to_string();
    }
    let prefix: String = phoneme_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .take(12)
        .collect();
    let mut hasher = Sha256::new();
    hasher.update(phoneme_id.as_bytes());
    let digest = hasher.finalize();
    let hex: String = digest.iter().take(4).map(|b| format!("{b:02x}")).collect();
    if prefix.is_empty() {
        format!("p_{hex}")
    } else {
        format!("{prefix}_{hex}")
    }
}

fn slug_to_phoneme_id(slug: &str) -> Option<String> {
    PHONEME_SPECS
        .iter()
        .find(|s| s.slug == slug)
        .map(|s| s.id.to_string())
}

fn clean_ipa_for_ssml(raw: &str) -> String {
    raw.trim()
        .trim_matches('/')
        .trim_matches('[')
        .trim_matches(']')
        .replace('\'', "")
        .replace('"', "")
        .replace('<', "")
        .replace('>', "")
        .replace('&', "")
}

fn build_azure_ipa_ssml(
    ipa_clean: &str,
    fallback_text: &str,
    accent: &str,
    voice: &str,
    rate: f32,
) -> String {
    let lang = if accent == "UK" { "en-GB" } else { "en-US" };
    let voice_name = if voice.contains("Neural") {
        voice
    } else if accent == "UK" {
        "en-GB-SoniaNeural"
    } else {
        "en-US-AriaNeural"
    };
    let rate_pct = (((rate.clamp(0.5, 1.5) - 1.0) * 100.0).round() as i32).clamp(-45, 50);
    let escaped_text = fallback_text
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    format!(
        "<speak version='1.0' xml:lang='{lang}'><voice xml:lang='{lang}' name='{voice_name}'><prosody rate='{rate_pct:+}%'><phoneme alphabet='ipa' ph='{ipa_clean}'>{escaped_text}</phoneme></prosody></voice></speak>"
    )
}

fn detect_upload_audio_format(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        Some(("wav", "audio/wav"))
    } else if bytes.len() >= 4 && &bytes[..4] == b"OggS" {
        Some(("ogg", "audio/ogg"))
    } else if bytes.len() >= 3 && &bytes[..3] == b"ID3" {
        Some(("mp3", "audio/mpeg"))
    } else if bytes.len() >= 2 && bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0 {
        Some(("mp3", "audio/mpeg"))
    } else if bytes.len() >= 8 && &bytes[4..8] == b"ftyp" {
        Some(("m4a", "audio/mp4"))
    } else {
        None
    }
}

fn detect_audio_content_type(bytes: &[u8]) -> &'static str {
    if bytes.len() >= 4 && &bytes[..4] == b"RIFF" {
        "audio/wav"
    } else if bytes.len() >= 4 && &bytes[..4] == b"OggS" {
        "audio/ogg"
    } else if bytes.len() >= 8 && &bytes[4..8] == b"ftyp" {
        "audio/mp4"
    } else {
        "audio/mpeg"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tts_runtime_config_switch_and_validation() {
        let mut cfg = AppConfig::from_env();
        cfg.dashscope_api_key.clear();
        cfg.azure_speech_key.clear();
        cfg.tts_default_provider.clear();
        cfg.tts_cache_dir = std::env::temp_dir()
            .join("listentalk_tts_test_cache")
            .to_string_lossy()
            .to_string();
        let engine = TtsEngine::new(cfg, None);
        let view = engine.describe();
        assert_eq!(view.providers.len(), 6);
        assert_eq!(view.ipa_providers.len(), 6);
        assert_eq!(view.config.active_provider, "baidu_tts");
        assert_eq!(view.config.ipa_provider, "wikimedia_ipa");
        assert_eq!(view.config.ipa_word_provider, "youdao_dict");
        assert_eq!(detect_audio_content_type(b"RIFF\x24\x00\x00\x00WAVE"), "audio/wav");
        assert_eq!(detect_audio_content_type(b"OggS\x00\x02"), "audio/ogg");
        assert_eq!(detect_audio_content_type(b"ID3\x03\x00"), "audio/mpeg");

        let updated = engine
            .update_runtime_config(TtsRuntimeConfig {
                active_provider: "azure_tts".into(),
                fallback_provider: "youdao_dict".into(),
                us_voice: "en-US-GuyNeural".into(),
                uk_voice: "en-GB-RyanNeural".into(),
                cache_enabled: true,
                ipa_provider: "aliyun_ipa".into(),
                ipa_word_provider: "wiktionary".into(),
            })
            .unwrap();
        assert_eq!(updated.active_provider, "azure_tts");
        assert_eq!(updated.ipa_provider, "aliyun_ipa");
        assert_eq!(updated.ipa_word_provider, "wiktionary");
        assert_eq!(engine.get_runtime_config().uk_voice, "en-GB-RyanNeural");

        assert!(engine
            .update_runtime_config(TtsRuntimeConfig {
                active_provider: "invalid_engine".into(),
                ..updated.clone()
            })
            .is_err());

        assert!(engine
            .update_runtime_config(TtsRuntimeConfig {
                ipa_provider: "invalid_ipa".into(),
                ..updated
            })
            .is_err());
    }

    #[test]
    fn test_phoneme_specs_unique_slugs_and_azure_ssml() {
        assert_eq!(PHONEME_SPECS.len(), 48);
        let mut slugs = std::collections::HashSet::new();
        for spec in PHONEME_SPECS {
            assert!(
                slugs.insert(spec.slug.to_lowercase()),
                "duplicate case-insensitive slug: {}",
                spec.slug
            );
            assert_eq!(slug_to_phoneme_id(spec.slug).as_deref(), Some(spec.id));
        }

        let ssml = build_azure_ipa_ssml("θ", "thhh", "UK", "en-GB-SoniaNeural", 0.9);
        assert!(ssml.contains("alphabet='ipa' ph='θ'"));
        assert!(ssml.contains("en-GB-SoniaNeural"));
        assert!(ssml.contains("-10%"));
    }

    #[tokio::test]
    async fn test_custom_phoneme_upload_synthesize_and_delete() {
        let dir = std::env::temp_dir().join(format!(
            "listentalk_custom_ipa_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let mut cfg = AppConfig::from_env();
        cfg.dashscope_api_key.clear();
        cfg.azure_speech_key.clear();
        cfg.tts_cache_dir = dir.to_string_lossy().to_string();
        let engine = TtsEngine::new(cfg, None);

        // 构造合法的 OggS 测试字节
        let mut fake_ogg = b"OggS".to_vec();
        fake_ogg.extend_from_slice(&[0u8; 300]);
        let b64 = format!("data:audio/ogg;base64,{}", BASE64.encode(&fake_ogg));

        let rec = engine
            .save_custom_phoneme_audio(&CustomPhonemeUploadRequest {
                phoneme_id: "i:".into(),
                accent: "US".into(),
                audio_base64: b64,
            })
            .unwrap();
        assert_eq!(rec.key, "i_long__US");
        assert_eq!(rec.phoneme_id, "i:");
        assert_eq!(rec.content_type, "audio/ogg");

        let out = engine
            .synthesize_phoneme(&PhonemeSynthesizeRequest {
                phoneme_id: "i:".into(),
                ipa_symbol: "/iː/".into(),
                accent: "US".into(),
                rate: 1.0,
                provider_override: Some("custom_ipa".into()),
            })
            .await
            .unwrap();
        match out {
            TtsSynthesizeOutput::Audio {
                bytes,
                content_type,
                provider_used,
                ..
            } => {
                assert_eq!(provider_used, "custom_ipa");
                assert_eq!(content_type, "audio/ogg");
                assert_eq!(bytes.len(), fake_ogg.len());
            }
            _ => panic!("expected custom audio"),
        }

        // 未上传的音标应自动回退内置离线纯单音
        let missing = engine
            .synthesize_phoneme(&PhonemeSynthesizeRequest {
                phoneme_id: "T".into(),
                ipa_symbol: "/θ/".into(),
                accent: "UK".into(),
                rate: 1.0,
                provider_override: Some("custom_ipa".into()),
            })
            .await
            .unwrap();
        match missing {
            TtsSynthesizeOutput::UseClientLocal { fallback_from, .. } => {
                assert_eq!(fallback_from.as_deref(), Some("custom_ipa"));
            }
            _ => panic!("expected fallback to offline ipa"),
        }

        assert!(engine.delete_custom_phoneme_audio(&rec.key).unwrap());
        assert!(engine.list_custom_phoneme_records().is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn test_cloud_ipa_short_vowel_and_hallucination_guardrails() {
        let mut cfg = AppConfig::from_env();
        cfg.dashscope_api_key.clear();
        cfg.azure_speech_key.clear();
        cfg.tts_cache_dir = std::env::temp_dir()
            .join("listentalk_ipa_guardrail_test")
            .to_string_lossy()
            .to_string();
        let engine = TtsEngine::new(cfg, None);

        // 短元音在有道/百度/百炼均应透明回退至离线纯单音（绝不拼读 I-H 或混音）
        for prov in ["youdao_ipa", "baidu_ipa", "aliyun_ipa"] {
            for short_v in ["I", "e", "ae", "V", "Q", "U", "schwa", "U@", "ts"] {
                let out = engine
                    .synthesize_phoneme(&PhonemeSynthesizeRequest {
                        phoneme_id: short_v.into(),
                        ipa_symbol: "".into(),
                        accent: "US".into(),
                        rate: 1.0,
                        provider_override: Some(prov.into()),
                    })
                    .await
                    .unwrap();
                match out {
                    TtsSynthesizeOutput::UseClientLocal {
                        reason,
                        fallback_from,
                    } => {
                        assert_eq!(fallback_from.as_deref(), Some(prov));
                        assert!(reason.contains("离线纯单音"));
                    }
                    _ => panic!("expected offline pure fallback for {prov}/{short_v}"),
                }
            }
        }

        // 校验修正后的提示词：dr -> draw, 百度 w -> whoa
        assert_eq!(lookup_phoneme_spec("dr").youdao_cue, Some("draw"));
        assert_eq!(lookup_phoneme_spec("dr").baidu_cue, Some("draw"));
        assert_eq!(lookup_phoneme_spec("w").baidu_cue, Some("whoa"));
        assert_eq!(lookup_phoneme_spec("w").youdao_cue, Some("wah"));
        // 易幻觉的百炼音素（如 w / T / aI）应全部门禁回退
        assert_eq!(lookup_phoneme_spec("w").aliyun_cue, None);
        assert_eq!(lookup_phoneme_spec("T").aliyun_cue, None);
        assert_eq!(lookup_phoneme_spec("aI").aliyun_cue, None);
    }
}
