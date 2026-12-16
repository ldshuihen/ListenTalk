use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum UserTier {
    Free,
    Vip,
    Pro,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PracticeMode {
    Read,
    Spell,
    Cloze,
    Sentence,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WordItem {
    pub id: String,
    pub lemma: String,
    pub phonetic_us: String,
    pub phonetic_uk: String,
    pub pos: String,
    pub meaning_zh: String,
    pub meaning_en: String,
    pub example_en: String,
    pub example_zh: String,
    pub wordbook: String,
    pub audio_us_url: Option<String>,
    pub source_segment_id: Option<String>,
    pub source_sentence: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FsrsCardState {
    pub word_id: String,
    pub stability: f64,
    pub difficulty: f64,
    pub elapsed_days: f64,
    pub scheduled_days: f64,
    pub reps: u32,
    pub lapses: u32,
    /// 0=New, 1=Learning, 2=Review, 3=Relearning
    pub state: u8,
    pub due_at: DateTime<Utc>,
    pub last_review_at: Option<DateTime<Utc>>,
    pub sync_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DueWordCard {
    pub word: WordItem,
    pub card: FsrsCardState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReviewLogEntry {
    pub id: String,
    pub word_id: String,
    /// 1=Again, 2=Hard, 3=Good, 4=Easy
    pub rating: u8,
    pub mode: PracticeMode,
    pub duration_ms: u32,
    pub reviewed_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub id: String,
    pub media_id: String,
    pub seq_index: u32,
    pub start_ms: u64,
    pub end_ms: u64,
    pub en_text: String,
    pub zh_text: String,
    pub key_words: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListeningMaterial {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub category: String,
    pub level: String,
    pub accent: String,
    pub duration_sec: u32,
    pub audio_url: Option<String>,
    pub is_official: bool,
    pub segments: Vec<TranscriptSegment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhonemeScore {
    pub symbol: String,
    pub score: f32,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WordPronunciationScore {
    pub word: String,
    pub score: f32,
    pub stress_ok: bool,
    pub phonemes: Vec<PhonemeScore>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PronunciationAssessmentResult {
    /// "iflytek" | "chivox" | "sandbox"
    pub provider: String,
    pub overall_score: f32,
    pub accuracy_score: f32,
    pub fluency_score: f32,
    pub integrity_score: f32,
    pub words: Vec<WordPronunciationScore>,
    pub feedback_zh: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncPushRequest {
    pub device_id: String,
    pub last_server_seq: i64,
    pub review_logs: Vec<ReviewLogEntry>,
    pub cards: Vec<FsrsCardState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncPullResponse {
    pub server_seq: i64,
    pub synced_at: DateTime<Utc>,
    pub updated_cards: Vec<FsrsCardState>,
    pub accepted_logs: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HeatmapDay {
    pub date: String,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardStats {
    pub due_today: u32,
    pub reviewed_today: u32,
    pub total_words: u32,
    pub mastered_words: u32,
    pub listening_minutes_week: u32,
    pub speaking_sessions_week: u32,
    pub streak_days: u32,
    pub heatmap: Vec<HeatmapDay>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentItem {
    pub id: String,
    pub title: String,
    pub file_type: String,
    pub content: String,
    pub word_count: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportWordInput {
    pub lemma: String,
    #[serde(default)]
    pub phonetic_us: String,
    #[serde(default)]
    pub phonetic_uk: String,
    #[serde(default)]
    pub pos: String,
    #[serde(default)]
    pub meaning_zh: String,
    #[serde(default)]
    pub meaning_en: String,
    #[serde(default)]
    pub example_en: String,
    #[serde(default)]
    pub example_zh: String,
    #[serde(default)]
    pub wordbook: String,
    #[serde(default)]
    pub audio_us_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchImportWordsResult {
    pub imported_count: usize,
    pub updated_count: usize,
    pub skipped_count: usize,
    pub wordbook: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WordbookSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub total_words: u32,
    pub due_words: u32,
    pub mastered_words: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WordMasteryEntry {
    pub lemma: String,
    pub state: u8,
    pub stability: f64,
    pub lapses: u32,
    pub meaning_zh: String,
    pub phonetic_us: String,
    pub wordbook: String,
}
