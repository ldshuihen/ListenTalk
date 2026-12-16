// ListenTalk 商业级前后端共享领域模型与 API 契约

export type UserTier = 'free' | 'vip' | 'pro';

export type ReviewRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export type CardState = 0 | 1 | 2 | 3; // 0=New, 1=Learning, 2=Review, 3=Relearning

export type PracticeMode = 'read' | 'spell' | 'cloze' | 'sentence';

export interface UserProfile {
  id: string;
  phone_or_email: string;
  nickname: string;
  tier: UserTier;
  ai_credits: number;
  speaking_minutes_remaining: number;
  daily_goal_words: number;
  streak_days: number;
}

export interface WordItem {
  id: string;
  lemma: string;
  phonetic_us: string;
  phonetic_uk: string;
  pos: string;
  meaning_zh: string;
  meaning_en: string;
  example_en: string;
  example_zh: string;
  wordbook: string;
  audio_us_url?: string | null;
  source_segment_id?: string | null;
  source_sentence?: string | null;
}

export interface FsrsCardState {
  word_id: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  state: CardState;
  due_at: string;
  last_review_at?: string | null;
  sync_version: number;
}

export interface DueWordCard {
  word: WordItem;
  card: FsrsCardState;
}

export interface ReviewSubmission {
  word_id: string;
  rating: ReviewRating;
  mode: PracticeMode;
  duration_ms: number;
}

export interface ReviewResult {
  card: FsrsCardState;
  next_interval_days: number;
  retrievability: number;
}

export interface TranscriptSegment {
  id: string;
  media_id: string;
  seq_index: number;
  start_ms: number;
  end_ms: number;
  en_text: string;
  zh_text: string;
  key_words: string[];
}

export interface ListeningMaterial {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  accent: 'US' | 'UK';
  duration_sec: number;
  audio_url?: string | null;
  is_official: boolean;
  segments: TranscriptSegment[];
}

export type DiffStatus = 'correct' | 'typo' | 'missing' | 'extra';

export interface DictationTokenDiff {
  expected?: string | null;
  actual?: string | null;
  status: DiffStatus;
}

export interface DictationCheckResult {
  accuracy_percent: number;
  correct_count: number;
  total_expected: number;
  tokens: DictationTokenDiff[];
}

export interface PhonemeScore {
  symbol: string;
  score: number;
  status: 'good' | 'fair' | 'poor';
}

export interface WordPronunciationScore {
  word: string;
  score: number;
  stress_ok: boolean;
  phonemes: PhonemeScore[];
}

export interface PronunciationAssessmentResult {
  provider: 'iflytek' | 'chivox' | 'sandbox';
  overall_score: number;
  accuracy_score: number;
  fluency_score: number;
  integrity_score: number;
  words: WordPronunciationScore[];
  feedback_zh: string;
}

export interface SentenceGradingRequest {
  target_word: string;
  user_sentence: string;
}

export interface SentenceGradingResponse {
  model_used: string;
  score: number;
  is_natural: boolean;
  grammar_issues: string[];
  improved_sentence: string;
  explanation_zh: string;
  native_collocations: string[];
  credits_cost: number;
}

export interface ContextLookupResponse {
  model_used: string;
  word: string;
  phonetic_us: string;
  phonetic_uk: string;
  audio_us_url?: string | null;
  audio_uk_url?: string | null;
  contextual_meaning_zh: string;
  grammar_role: string;
  memory_tip: string;
  collocations: string[];
  cached: boolean;
}

export interface RoleplayMessage {
  role: 'user' | 'assistant';
  content: string;
  correction?: string | null;
  native_suggestion?: string | null;
}

export interface RoleplayRequest {
  scenario_id: string;
  scenario_title: string;
  target_words: string[];
  history: RoleplayMessage[];
  user_message: string;
}

export interface RoleplayResponse {
  model_used: string;
  reply_en: string;
  reply_zh: string;
  grammar_correction?: string | null;
  native_expression?: string | null;
  used_target_words: string[];
  suggested_replies: string[];
  credits_cost: number;
}

export interface DashboardStats {
  due_today: number;
  reviewed_today: number;
  total_words: number;
  mastered_words: number;
  listening_minutes_week: number;
  speaking_sessions_week: number;
  streak_days: number;
  heatmap: { date: string; count: number }[];
}

export interface BillingPlan {
  id: string;
  tier: UserTier;
  name: string;
  price_cny: number;
  period_label: string;
  ai_credits_monthly: number;
  speaking_minutes_monthly: number;
  features: string[];
}

export interface SyncStatus {
  pending_outbox_count: number;
  last_synced_at?: string | null;
  server_seq: number;
  online: boolean;
}

export type DocumentFileType = 'txt' | 'md' | 'docx' | 'pdf' | 'paste';

export interface DocumentItem {
  id: string;
  title: string;
  file_type: DocumentFileType;
  content: string;
  word_count: number;
  created_at: string;
}

export interface ImportWordInput {
  lemma: string;
  phonetic_us?: string;
  phonetic_uk?: string;
  pos?: string;
  meaning_zh: string;
  meaning_en?: string;
  example_en?: string;
  example_zh?: string;
  wordbook: string;
  audio_us_url?: string | null;
}

export interface BatchImportWordsResult {
  imported_count: number;
  updated_count: number;
  skipped_count: number;
  wordbook: string;
}

export interface WordbookSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  total_words: number;
  due_words: number;
  mastered_words: number;
  created_at: string;
}

export interface WordMasteryEntry {
  lemma: string;
  state: CardState;
  stability: number;
  lapses: number;
  meaning_zh: string;
  phonetic_us: string;
  wordbook: string;
}

export interface SpeechAnalysisResponse {
  model_used: string;
  sentence: string;
  linking_marked: string;
  translation_zh: string;
  phonetic_tips: { pattern: string; rule: string; tip_zh: string }[];
  sentence_structure: {
    core_clause: string;
    modifiers: string[];
    grammar_note_zh: string;
  };
  credits_cost: number;
}

export interface VocabStoryResponse {
  model_used: string;
  title: string;
  story_en: string;
  summary_zh: string;
  highlighted_words: string[];
  credits_cost: number;
}

export interface EnrichedWordItem {
  lemma: string;
  phonetic_us: string;
  phonetic_uk: string;
  pos: string;
  meaning_zh: string;
  meaning_en: string;
  example_en: string;
  example_zh: string;
  memory_tip: string;
  audio_us_url?: string | null;
  audio_uk_url?: string | null;
}

export interface EnrichWordsResponse {
  model_used: string;
  items: EnrichedWordItem[];
  credits_cost: number;
}

export interface RetellGradeResponse {
  model_used: string;
  mode: 'retell' | 'translate';
  overall_score: number;
  completeness_score: number;
  naturalness_score: number;
  missing_points: string[];
  improved_version_en: string;
  feedback_zh: string;
  credits_cost: number;
}
