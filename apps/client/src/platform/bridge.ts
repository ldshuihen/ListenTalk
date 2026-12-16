/**
 * PlatformBridge — 跨端能力统一抽象层（桌面 Tauri 2.0 + 未来 Android 端 + 浏览器预览）
 * 1. Local-First 数据读写优先走 Tauri Rust 原生 SQLite (listentalk-core FSRS v5)，离线秒开
 * 2. AI 网关（Qwen/DeepSeek）、讯飞/驰声口语评测、账号与微信/支付宝收单统一走 Rust Axum 商业后端
 * 3. 内置音频播报（支持服务端 CosyVoice URL 与 Web Speech 示范降级）及标准 SRT 字幕解析
 */

import { invoke } from '@tauri-apps/api/core';
import type {
  BatchImportWordsResult,
  BillingPlan,
  ContextLookupResponse,
  DashboardStats,
  DictationCheckResult,
  DocumentFileType,
  DocumentItem,
  DueWordCard,
  EnrichWordsResponse,
  ImportWordInput,
  ListeningMaterial,
  PracticeMode,
  PronunciationAssessmentResult,
  RetellGradeResponse,
  ReviewRating,
  ReviewResult,
  RoleplayRequest,
  RoleplayResponse,
  SentenceGradingResponse,
  SpeechAnalysisResponse,
  SyncStatus,
  TranscriptSegment,
  UserProfile,
  VocabStoryResponse,
  WordbookSummary,
  WordItem,
  WordMasteryEntry,
} from '@listentalk/shared-types';

export interface ProviderHealth {
  qwen_dashscope_configured: boolean;
  deepseek_configured: boolean;
  iflytek_configured: boolean;
  chivox_configured: boolean;
  active_pronunciation_provider: string;
  wechat_pay_configured: boolean;
  alipay_configured: boolean;
  qwen_fast_model: string;
  deepseek_model: string;
  qwen_omni_model: string;
}

export interface CheckoutOrderResult {
  out_trade_no: string;
  plan_name: string;
  channel: string;
  amount_cny: number;
  qr_code_url: string;
  mode: string;
  message: string;
}

export interface OmniSessionTicket {
  model: string;
  ws_endpoint: string;
  mode: string;
  voice: string;
  max_duration_sec: number;
  note: string;
}

export interface SystemMetricsSnapshot {
  uptime_secs: number;
  total_requests: number;
  error_responses: number;
  rate_limited_requests: number;
  avg_latency_ms: number;
  ai_cache_hits: number;
  ai_cache_misses: number;
  ai_cache_hit_rate_pct: number;
  ai_failovers: number;
  active_rate_limit_buckets: number;
}

export interface PaymentOrderRecord {
  out_trade_no: string;
  plan_id: string;
  channel: string;
  amount_fen: number;
  status: string;
  paid_at?: string | null;
  created_at: string;
}

export interface LocalBackupSnapshot {
  schema_version: number;
  exported_at: string;
  wordbooks: WordbookSummary[];
  words: WordItem[];
  cards: unknown[];
  documents: DocumentItem[];
}

export interface RestoreBackupResult {
  wordbooks_restored: number;
  words_restored: number;
  cards_restored: number;
  documents_restored: number;
}

export type TtsProviderId =
  | 'baidu_tts'
  | 'aliyun_tts'
  | 'azure_tts'
  | 'youdao_dict'
  | 'wiktionary'
  | 'browser_local';

export type IpaProviderId =
  | 'wikimedia_ipa'
  | 'aliyun_ipa'
  | 'azure_ipa_ssml'
  | 'youdao_ipa'
  | 'baidu_ipa'
  | 'custom_ipa';

export interface TtsRuntimeConfig {
  active_provider: TtsProviderId;
  fallback_provider: TtsProviderId;
  us_voice: string;
  uk_voice: string;
  cache_enabled: boolean;
  ipa_provider?: IpaProviderId;
  ipa_word_provider?: TtsProviderId;
}

export interface TtsProviderOption {
  id: TtsProviderId;
  name: string;
  description: string;
  configured: boolean;
  supports_sentences: boolean;
  commercial_ready: boolean;
  us_voices: string[];
  uk_voices: string[];
}

export interface IpaProviderOption {
  id: IpaProviderId;
  name: string;
  description: string;
  configured: boolean;
  offline: boolean;
  commercial_ready: boolean;
  supports_custom_upload: boolean;
}

export interface CustomIpaRecord {
  key: string;
  phoneme_id: string;
  accent: string;
  content_type: string;
  size_bytes: number;
}

export interface TtsConfigView {
  config: TtsRuntimeConfig;
  providers: TtsProviderOption[];
  ipa_providers?: IpaProviderOption[];
  custom_ipa_records?: CustomIpaRecord[];
  cache_stats: {
    cached_files: number;
    total_size_kb: number;
    cache_dir: string;
  };
}

export interface TtsPlaybackMeta {
  provider_used: string;
  cache_status: string;
  fallback_from?: string | null;
  fallback_reason?: string | null;
}

export interface TtsTestResult extends TtsPlaybackMeta {}

export function formatIpaProviderLabel(id: string): string {
  switch (id) {
    case 'wikimedia_ipa':
      return '内置语音学家纯单音（离线）';
    case 'aliyun_ipa':
      return '阿里云百炼 Qwen3-TTS 音素';
    case 'azure_ipa_ssml':
      return '微软 Azure IPA SSML';
    case 'youdao_ipa':
      return '有道词典音素（免 Key）';
    case 'baidu_ipa':
      return '百度双口音音素（免 Key）';
    case 'custom_ipa':
      return '自定义/名师上传录音';
    default:
      return id;
  }
}

export function formatTtsProviderLabel(id: string): string {
  switch (id) {
    case 'baidu_tts':
      return '百度双口音 TTS';
    case 'aliyun_tts':
      return '阿里云百炼 Qwen-TTS';
    case 'azure_tts':
      return '微软 Azure Neural';
    case 'youdao_dict':
      return '有道词典语音';
    case 'wiktionary':
      return 'Wiktionary 真人词典';
    case 'browser_local':
      return '本机系统语音';
    default:
      return id;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const DEFAULT_API_BASE = 'http://127.0.0.1:8080';
const LOCAL_DOCS_STORAGE_KEY = 'listentalk_browser_documents_v1';

let speechGeneration = 0;
let activeAudioElement: HTMLAudioElement | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let activeBackendTtsProvider: TtsProviderId = 'baidu_tts';
let activeBackendIpaProvider: IpaProviderId = 'wikimedia_ipa';
let activeBackendIpaWordProvider: TtsProviderId = 'youdao_dict';
let activeBackendTtsConfigSig = 'baidu_tts|browser_local|baidu-en|baidu-uk|wikimedia_ipa|youdao_dict';
const clientTtsBlobCache = new Map<
  string,
  { url: string; provider: string; fallback_from?: string | null }
>();
const inFlightPrefetchKeys = new Set<string>();
const MAX_CLIENT_BLOB_CACHE = 100;

function clearClientTtsBlobCache() {
  clientTtsBlobCache.forEach((v) => URL.revokeObjectURL(v.url));
  clientTtsBlobCache.clear();
  inFlightPrefetchKeys.clear();
}

function applyBackendTtsConfigSnapshot(cfg: TtsRuntimeConfig) {
  const ipaP = cfg.ipa_provider || 'wikimedia_ipa';
  const ipaWordP = cfg.ipa_word_provider || 'youdao_dict';
  const nextSig = `${cfg.active_provider}|${cfg.fallback_provider}|${cfg.us_voice}|${cfg.uk_voice}|${ipaP}|${ipaWordP}`;
  if (nextSig !== activeBackendTtsConfigSig) {
    clearClientTtsBlobCache();
    activeBackendTtsConfigSig = nextSig;
  }
  activeBackendTtsProvider = cfg.active_provider;
  activeBackendIpaProvider = ipaP;
  activeBackendIpaWordProvider = ipaWordP;
}

function refreshSpeechVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const list = window.speechSynthesis.getVoices();
  if (list.length > 0) {
    cachedVoices = list;
  }
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshSpeechVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    refreshSpeechVoices();
  };
}

const BROWSER_SAMPLE_DOCS: DocumentItem[] = [
  {
    id: 'doc-sample-1',
    title: 'Why Reading Aloud Accelerates English Fluency',
    file_type: 'md',
    content:
      'Learning English through authentic documents is one of the fastest ways to build real fluency. When you read and listen simultaneously, your brain connects spelling, pronunciation, and natural rhythm together.\n\nInstead of memorizing isolated word lists, try clicking any unfamiliar word right inside an article. Listen to its pronunciation, inspect its meaning in context, and save it to your spaced repetition deck. Over time, small daily sessions create unstoppable momentum.',
    word_count: 68,
    created_at: new Date().toISOString(),
  },
  {
    id: 'doc-sample-2',
    title: 'Clear Communication in Global Tech Teams',
    file_type: 'txt',
    content:
      'In modern global teams, clear communication matters just as much as technical skill. Great engineers do not simply deliver features; they articulate trade-offs in a concise and resilient way.\n\nBefore joining an international meeting, reading your notes aloud helps you notice subtle nuances in stress and intonation. Even five minutes of focused shadowing each morning can transform your confidence.',
    word_count: 58,
    created_at: new Date().toISOString(),
  },
];

function selectBestEnglishVoice(accent: 'US' | 'UK'): SpeechSynthesisVoice | null {
  const voices = refreshSpeechVoices();
  if (voices.length === 0) return null;
  const targetPrefix = accent === 'UK' ? 'en-gb' : 'en-us';
  const langMatches = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(targetPrefix));
  const pool =
    langMatches.length > 0
      ? langMatches
      : voices.filter((v) => v.lang.toLowerCase().startsWith('en'));

  // 优先选择 Windows / Edge / Chrome 的高质量神经语音
  const preferredNames =
    accent === 'UK'
      ? ['Libby', 'Sonia', 'Ryan', 'George', 'Hazel', 'Susan', 'Natural', 'Google UK English']
      : ['Aria', 'Jenny', 'Guy', 'Natural', 'Google US English', 'Samantha', 'Zira', 'David'];

  for (const kw of preferredNames) {
    const found = pool.find((v) => v.name.toLowerCase().includes(kw.toLowerCase()));
    if (found) return found;
  }
  return pool[0] ?? null;
}

export interface SpeechVoiceCapabilities {
  hasUSVoice: boolean;
  hasUKVoice: boolean;
  usVoiceName: string;
  ukVoiceName: string;
}

function getApiBase(): string {
  return localStorage.getItem('listentalk_api_base') || DEFAULT_API_BASE;
}

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('listentalk_jwt');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function tryRefreshAccessToken(): Promise<boolean> {
  const refreshToken = localStorage.getItem('listentalk_refresh_jwt');
  if (!refreshToken) return false;
  try {
    const resp = await fetch(`${getApiBase().replace(/\/$/, '')}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!resp.ok) {
      localStorage.removeItem('listentalk_jwt');
      localStorage.removeItem('listentalk_refresh_jwt');
      return false;
    }
    const data = await resp.json();
    if (data?.access_token) {
      localStorage.setItem('listentalk_jwt', data.access_token);
      if (data.refresh_token) {
        localStorage.setItem('listentalk_refresh_jwt', data.refresh_token);
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function apiRequest<T>(path: string, init?: RequestInit, allowRefresh = true): Promise<T> {
  const url = `${getApiBase().replace(/\/$/, '')}${path}`;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 25_000);

  try {
    const resp = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        ...getAuthHeaders(),
        ...(init?.headers ?? {}),
      },
    });

    if (resp.status === 401 && allowRefresh && !path.startsWith('/api/v1/auth/')) {
      const refreshed = await tryRefreshAccessToken();
      if (refreshed) {
        return apiRequest<T>(path, init, false);
      }
    }

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const reqId = data?.request_id || resp.headers.get('x-request-id');
      const baseMsg = data?.error || `请求失败 (${resp.status})`;
      throw new Error(reqId ? `${baseMsg} [${reqId}]` : baseMsg);
    }
    return data as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('网络请求超时（25s），请检查后端服务状态后重试');
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

export const PlatformBridge = {
  runtimeLabel(): string {
    return isTauriRuntime() ? 'Tauri 2.0 Native (Local SQLite)' : 'Web Preview + Cloud API';
  },

  setApiBase(url: string) {
    localStorage.setItem('listentalk_api_base', url.trim() || DEFAULT_API_BASE);
  },

  getApiBase,

  // -------------------- 账号与系统状态（双 Token 自动续期） --------------------

  async register(
    phoneOrEmail: string,
    password: string,
    nickname?: string,
  ): Promise<{ access_token: string; refresh_token?: string; user: UserProfile }> {
    const res = await apiRequest<{
      access_token: string;
      refresh_token?: string;
      user: UserProfile;
    }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ phone_or_email: phoneOrEmail, password, nickname }),
    });
    localStorage.setItem('listentalk_jwt', res.access_token);
    if (res.refresh_token) localStorage.setItem('listentalk_refresh_jwt', res.refresh_token);
    return res;
  },

  async login(
    phoneOrEmail: string,
    password?: string,
    nickname?: string,
  ): Promise<{ access_token: string; refresh_token?: string; user: UserProfile }> {
    const res = await apiRequest<{
      access_token: string;
      refresh_token?: string;
      user: UserProfile;
    }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phone_or_email: phoneOrEmail, password, nickname }),
    });
    localStorage.setItem('listentalk_jwt', res.access_token);
    if (res.refresh_token) localStorage.setItem('listentalk_refresh_jwt', res.refresh_token);
    return res;
  },

  logout() {
    localStorage.removeItem('listentalk_jwt');
    localStorage.removeItem('listentalk_refresh_jwt');
  },

  async getMe(): Promise<UserProfile> {
    return apiRequest<UserProfile>('/api/v1/auth/me');
  },

  async getProviderHealth(): Promise<ProviderHealth> {
    return apiRequest<ProviderHealth>('/api/v1/system/providers');
  },

  async getSystemMetrics(): Promise<SystemMetricsSnapshot> {
    return apiRequest<SystemMetricsSnapshot>('/api/v1/system/metrics');
  },

  // -------------------- Local-First 学习数据（Tauri 优先走本地 SQLite） --------------------

  async getDashboardStats(): Promise<DashboardStats> {
    if (isTauriRuntime()) {
      return invoke<DashboardStats>('get_dashboard_stats');
    }
    return apiRequest<DashboardStats>('/api/v1/dashboard');
  },

  async listWords(): Promise<WordItem[]> {
    if (isTauriRuntime()) {
      return invoke<WordItem[]>('list_words');
    }
    const res = await apiRequest<{ items: WordItem[] }>('/api/v1/vocab/words');
    return res.items;
  },

  async listMasteryEntries(): Promise<WordMasteryEntry[]> {
    if (isTauriRuntime()) {
      return invoke<WordMasteryEntry[]>('list_mastery_entries');
    }
    const res = await apiRequest<{ items: WordMasteryEntry[] }>('/api/v1/vocab/mastery-map');
    return res.items;
  },

  async listWordbooks(): Promise<WordbookSummary[]> {
    if (isTauriRuntime()) {
      return invoke<WordbookSummary[]>('list_wordbooks');
    }
    const res = await apiRequest<{ items: WordbookSummary[] }>('/api/v1/vocab/wordbooks');
    return res.items;
  },

  async createWordbook(payload: {
    name: string;
    description: string;
    category: string;
  }): Promise<WordbookSummary> {
    if (isTauriRuntime()) {
      return invoke<WordbookSummary>('create_wordbook', payload);
    }
    return apiRequest<WordbookSummary>('/api/v1/vocab/wordbooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteWordbook(name: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_wordbook', { name });
    }
    await apiRequest('/api/v1/vocab/wordbooks/delete', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  async getDueCards(
    limit = 20,
    wordbook?: string,
    includeFuture = false,
  ): Promise<DueWordCard[]> {
    const cleanBook = wordbook && wordbook !== '全部词书' ? wordbook : undefined;
    if (isTauriRuntime()) {
      return invoke<DueWordCard[]>('get_due_cards', {
        limit,
        wordbook: cleanBook ?? null,
        includeFuture,
      });
    }
    const qs = new URLSearchParams({ limit: String(limit) });
    if (cleanBook) qs.set('wordbook', cleanBook);
    if (includeFuture) qs.set('include_future', 'true');
    const res = await apiRequest<{ items: DueWordCard[] }>(`/api/v1/vocab/due?${qs.toString()}`);
    return res.items;
  },

  async submitReview(
    wordId: string,
    rating: ReviewRating,
    mode: PracticeMode,
    durationMs: number,
  ): Promise<ReviewResult> {
    if (isTauriRuntime()) {
      return invoke<ReviewResult>('submit_review', {
        wordId,
        rating,
        mode,
        durationMs,
      });
    }
    return apiRequest<ReviewResult>('/api/v1/vocab/review', {
      method: 'POST',
      body: JSON.stringify({ word_id: wordId, rating, mode, duration_ms: durationMs }),
    });
  },

  async saveWordFromSegment(payload: {
    lemma: string;
    meaning_zh: string;
    phonetic_us: string;
    segment_id: string;
    source_sentence: string;
  }): Promise<WordItem> {
    if (isTauriRuntime()) {
      return invoke<WordItem>('save_word_from_segment', {
        lemma: payload.lemma,
        meaningZh: payload.meaning_zh,
        phoneticUs: payload.phonetic_us,
        segmentId: payload.segment_id,
        sourceSentence: payload.source_sentence,
      });
    }
    return apiRequest<WordItem>('/api/v1/vocab/save-from-segment', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async batchImportWords(
    items: ImportWordInput[],
    wordbook: string,
  ): Promise<BatchImportWordsResult> {
    if (isTauriRuntime()) {
      return invoke<BatchImportWordsResult>('batch_import_words', {
        items,
        wordbook,
      });
    }
    return apiRequest<BatchImportWordsResult>('/api/v1/vocab/import', {
      method: 'POST',
      body: JSON.stringify({ items, wordbook }),
    });
  },

  async listListeningMaterials(): Promise<ListeningMaterial[]> {
    if (isTauriRuntime()) {
      return invoke<ListeningMaterial[]>('list_listening_materials');
    }
    const res = await apiRequest<{ items: ListeningMaterial[] }>('/api/v1/listening/materials');
    return res.items;
  },

  async checkDictation(expectedText: string, actualText: string): Promise<DictationCheckResult> {
    if (isTauriRuntime()) {
      return invoke<DictationCheckResult>('check_dictation_local', {
        expectedText,
        actualText,
      });
    }
    return apiRequest<DictationCheckResult>('/api/v1/listening/dictation-check', {
      method: 'POST',
      body: JSON.stringify({ expected_text: expectedText, actual_text: actualText }),
    });
  },

  // -------------------- PC <-> Android 多端增量云同步 --------------------

  async getSyncStatus(): Promise<SyncStatus> {
    if (isTauriRuntime()) {
      return invoke<SyncStatus>('get_sync_status');
    }
    return {
      pending_outbox_count: 0,
      last_synced_at: new Date().toISOString(),
      server_seq: 1,
      online: true,
    };
  },

  async syncNow(): Promise<{ server_seq: number; accepted_logs: number; synced_at: string }> {
    if (isTauriRuntime()) {
      const pending = await invoke<{
        last_server_seq: number;
        review_logs: unknown[];
        cards: unknown[];
      }>('collect_pending_sync');
      const res = await apiRequest<{
        server_seq: number;
        accepted_logs: number;
        synced_at: string;
      }>('/api/v1/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          device_id: 'desktop-tauri-win',
          last_server_seq: pending.last_server_seq,
          review_logs: pending.review_logs,
          cards: pending.cards,
        }),
      });
      await invoke('mark_synced', {
        serverSeq: res.server_seq,
        syncedAt: res.synced_at,
      });
      return res;
    }
    return apiRequest('/api/v1/sync/push', {
      method: 'POST',
      body: JSON.stringify({
        device_id: 'web-client',
        last_server_seq: 0,
        review_logs: [],
        cards: [],
      }),
    });
  },

  // -------------------- 商业 AI 编排网关 (Qwen / DeepSeek) --------------------

  async contextLookup(word: string, sentence: string): Promise<ContextLookupResponse> {
    return apiRequest<ContextLookupResponse>('/api/v1/ai/context-lookup', {
      method: 'POST',
      body: JSON.stringify({ word, sentence }),
    });
  },

  async gradeSentence(targetWord: string, userSentence: string): Promise<SentenceGradingResponse> {
    return apiRequest<SentenceGradingResponse>('/api/v1/ai/grade-sentence', {
      method: 'POST',
      body: JSON.stringify({ target_word: targetWord, user_sentence: userSentence }),
    });
  },

  async analyzeSpeech(sentence: string): Promise<SpeechAnalysisResponse> {
    return apiRequest<SpeechAnalysisResponse>('/api/v1/ai/speech-analysis', {
      method: 'POST',
      body: JSON.stringify({ sentence }),
    });
  },

  async generateVocabStory(words: string[], theme: string): Promise<VocabStoryResponse> {
    return apiRequest<VocabStoryResponse>('/api/v1/ai/vocab-story', {
      method: 'POST',
      body: JSON.stringify({ words, theme }),
    });
  },

  async enrichWords(words: string[], warmAudio = true): Promise<EnrichWordsResponse> {
    return apiRequest<EnrichWordsResponse>('/api/v1/ai/enrich-words', {
      method: 'POST',
      body: JSON.stringify({ words, warm_audio: warmAudio }),
    });
  },

  async gradeRetell(
    mode: 'retell' | 'translate',
    referenceContent: string,
    userOutput: string,
  ): Promise<RetellGradeResponse> {
    return apiRequest<RetellGradeResponse>('/api/v1/ai/retell-grade', {
      method: 'POST',
      body: JSON.stringify({
        mode,
        reference_content: referenceContent,
        user_output: userOutput,
      }),
    });
  },

  async roleplayTurn(req: RoleplayRequest): Promise<RoleplayResponse> {
    return apiRequest<RoleplayResponse>('/api/v1/speaking/roleplay', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async assessPronunciation(payload: {
    reference_text: string;
    audio_base64?: string;
    spoken_transcript?: string;
    duration_ms?: number;
    preferred_provider?: 'iflytek' | 'chivox';
  }): Promise<PronunciationAssessmentResult> {
    return apiRequest<PronunciationAssessmentResult>('/api/v1/speaking/assess', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async requestOmniRealtimeTicket(): Promise<OmniSessionTicket> {
    return apiRequest<OmniSessionTicket>('/api/v1/speaking/omni-session', {
      method: 'POST',
    });
  },

  // -------------------- 中国大陆商业支付（微信 / 支付宝） --------------------

  async getBillingPlans(): Promise<BillingPlan[]> {
    const res = await apiRequest<{ plans: BillingPlan[] }>('/api/v1/billing/plans');
    return res.plans;
  },

  async createCheckoutOrder(
    planId: string,
    channel: 'wechat' | 'alipay',
    idempotencyKey?: string,
  ): Promise<CheckoutOrderResult> {
    const idem = idempotencyKey || `chk-${planId}-${channel}-${Math.floor(Date.now() / 5000)}`;
    return apiRequest<CheckoutOrderResult>('/api/v1/billing/checkout', {
      method: 'POST',
      headers: { 'Idempotency-Key': idem },
      body: JSON.stringify({ plan_id: planId, channel }),
    });
  },

  async getBillingOrders(): Promise<PaymentOrderRecord[]> {
    const res = await apiRequest<{ items: PaymentOrderRecord[] }>('/api/v1/billing/orders');
    return res.items;
  },

  async confirmSandboxPayment(
    outTradeNo: string,
    channel: string,
  ): Promise<{ fulfilled_now: boolean; idempotent_replay: boolean; user: UserProfile }> {
    return apiRequest(`/api/v1/billing/webhook/${channel}`, {
      method: 'POST',
      body: JSON.stringify({ out_trade_no: outTradeNo, sandbox_confirm: true }),
    });
  },

  // -------------------- 企业级本地数据资产备份与恢复 --------------------

  async exportFullBackup(): Promise<LocalBackupSnapshot> {
    if (isTauriRuntime()) {
      return invoke<LocalBackupSnapshot>('export_full_backup');
    }
    const [wordbooks, words, documents] = await Promise.all([
      this.listWordbooks(),
      this.listWords(),
      this.listDocuments(),
    ]);
    return {
      schema_version: 1,
      exported_at: new Date().toISOString(),
      wordbooks,
      words,
      cards: [],
      documents,
    };
  },

  async restoreFullBackup(snapshot: LocalBackupSnapshot): Promise<RestoreBackupResult> {
    if (isTauriRuntime()) {
      return invoke<RestoreBackupResult>('restore_full_backup', { snapshot });
    }
    if (snapshot.words?.length) {
      await this.batchImportWords(
        snapshot.words.map((w) => ({
          lemma: w.lemma,
          phonetic_us: w.phonetic_us,
          phonetic_uk: w.phonetic_uk,
          pos: w.pos,
          meaning_zh: w.meaning_zh,
          meaning_en: w.meaning_en,
          example_en: w.example_en,
          example_zh: w.example_zh,
          wordbook: w.wordbook,
        })),
        '默认单词本',
      );
    }
    return {
      wordbooks_restored: snapshot.wordbooks?.length ?? 0,
      words_restored: snapshot.words?.length ?? 0,
      cards_restored: snapshot.cards?.length ?? 0,
      documents_restored: snapshot.documents?.length ?? 0,
    };
  },

  // -------------------- 本地导入文档持久化（SQLite / 浏览器兜底） --------------------

  async listDocuments(): Promise<DocumentItem[]> {
    if (isTauriRuntime()) {
      return invoke<DocumentItem[]>('list_documents');
    }
    const raw = localStorage.getItem(LOCAL_DOCS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_DOCS_STORAGE_KEY, JSON.stringify(BROWSER_SAMPLE_DOCS));
      return BROWSER_SAMPLE_DOCS;
    }
    try {
      const parsed = JSON.parse(raw) as DocumentItem[];
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : BROWSER_SAMPLE_DOCS;
    } catch {
      return BROWSER_SAMPLE_DOCS;
    }
  },

  async saveDocument(payload: {
    title: string;
    file_type: DocumentFileType;
    content: string;
  }): Promise<DocumentItem> {
    if (isTauriRuntime()) {
      return invoke<DocumentItem>('save_document', {
        title: payload.title,
        fileType: payload.file_type,
        content: payload.content,
      });
    }
    const existing = await this.listDocuments();
    const normalized = payload.content.replace(/\r\n/g, '\n').trim();
    const item: DocumentItem = {
      id: `doc-${Date.now()}`,
      title: payload.title.trim() || '未命名英文文档',
      file_type: payload.file_type,
      content: normalized,
      word_count: normalized.split(/\s+/).filter(Boolean).length,
      created_at: new Date().toISOString(),
    };
    localStorage.setItem(LOCAL_DOCS_STORAGE_KEY, JSON.stringify([item, ...existing]));
    return item;
  },

  async deleteDocument(id: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_document', { id });
    }
    const existing = await this.listDocuments();
    const next = existing.filter((d) => d.id !== id);
    localStorage.setItem(LOCAL_DOCS_STORAGE_KEY, JSON.stringify(next));
  },

  // -------------------- 后端多源发音引擎管理与实时热切换 --------------------

  getActiveTtsProvider(): TtsProviderId {
    return activeBackendTtsProvider;
  },

  getActiveIpaProvider(): IpaProviderId {
    return activeBackendIpaProvider;
  },

  getActiveIpaWordProvider(): TtsProviderId {
    return activeBackendIpaWordProvider;
  },

  async getTtsConfig(): Promise<TtsConfigView> {
    const view = await apiRequest<TtsConfigView>('/api/v1/tts/config');
    applyBackendTtsConfigSnapshot(view.config);
    return view;
  },

  async updateTtsConfig(config: TtsRuntimeConfig): Promise<TtsConfigView> {
    const view = await apiRequest<TtsConfigView>('/api/v1/tts/config', {
      method: 'POST',
      body: JSON.stringify(config),
    });
    applyBackendTtsConfigSnapshot(view.config);
    clearClientTtsBlobCache();
    return view;
  },

  async uploadCustomPhonemeAudio(
    phonemeId: string,
    accent: 'US' | 'UK' | 'ANY',
    file: File,
  ): Promise<{ record: CustomIpaRecord; tts_config: TtsConfigView }> {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取本地音频文件失败'));
      reader.readAsDataURL(file);
    });
    const res = await apiRequest<{ record: CustomIpaRecord; tts_config: TtsConfigView }>(
      '/api/v1/tts/phoneme/upload',
      {
        method: 'POST',
        body: JSON.stringify({
          phoneme_id: phonemeId,
          accent,
          audio_base64: dataUrl,
        }),
      },
    );
    if (res.tts_config?.config) {
      applyBackendTtsConfigSnapshot(res.tts_config.config);
    }
    clearClientTtsBlobCache();
    return res;
  },

  async deleteCustomPhonemeAudio(
    key: string,
  ): Promise<{ deleted: boolean; tts_config: TtsConfigView }> {
    const res = await apiRequest<{ deleted: boolean; tts_config: TtsConfigView }>(
      `/api/v1/tts/phoneme/custom/${encodeURIComponent(key)}`,
      { method: 'DELETE' },
    );
    if (res.tts_config?.config) {
      applyBackendTtsConfigSnapshot(res.tts_config.config);
    }
    clearClientTtsBlobCache();
    return res;
  },

  async clearTtsCache(): Promise<{ removed_files: number; cache_stats: TtsConfigView['cache_stats'] }> {
    clearClientTtsBlobCache();
    return apiRequest('/api/v1/tts/cache/clear', { method: 'POST' });
  },

  /**
   * 试听指定发音引擎并返回实际命中的引擎名、回退状态与服务端缓存状态（HIT / MISS）
   */
  async testTtsVoice(
    text: string,
    accent: 'US' | 'UK',
    providerOverride?: TtsProviderId,
  ): Promise<TtsTestResult> {
    this.stopSpeaking();
    const targetProvider = providerOverride || activeBackendTtsProvider;
    if (targetProvider === 'browser_local') {
      this.speakLocalSpeech(text, 0.96, accent);
      return { provider_used: 'browser_local', cache_status: 'LOCAL' };
    }

    const url = `${getApiBase().replace(/\/$/, '')}/api/v1/tts/synthesize`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ text, accent, rate: 1.0, provider_override: targetProvider }),
    });
    const providerUsed = resp.headers.get('x-tts-provider') || targetProvider;
    const cacheStatus = resp.headers.get('x-tts-cache') || 'LOCAL';
    const fallbackFrom = resp.headers.get('x-tts-fallback-from');
    const contentType = resp.headers.get('content-type') || '';

    if (resp.ok && contentType.startsWith('audio/')) {
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const audio = new Audio(blobUrl);
      activeAudioElement = audio;
      audio.onended = () => URL.revokeObjectURL(blobUrl);
      await audio.play();
      return { provider_used: providerUsed, cache_status: cacheStatus, fallback_from: fallbackFrom };
    }

    const data = await resp.json().catch(() => ({}));
    this.speakLocalSpeech(text, 0.96, accent);
    return {
      provider_used: 'browser_local',
      cache_status: 'FALLBACK',
      fallback_from: data?.fallback_from || fallbackFrom || targetProvider,
      fallback_reason: data?.reason || '主引擎不可用，已回退本机语音',
    };
  },

  // -------------------- 跨端语音播报（后端多源 TTS 优先 + 真人口音 + 本地离线兜底） --------------------

  getVoiceCapabilities(): SpeechVoiceCapabilities {
    const voices = refreshSpeechVoices();
    const usVoice = voices.find((v) => v.lang.toLowerCase().replace('_', '-').startsWith('en-us'));
    const ukVoice = voices.find((v) => v.lang.toLowerCase().replace('_', '-').startsWith('en-gb'));
    return {
      hasUSVoice: Boolean(usVoice),
      hasUKVoice: Boolean(ukVoice),
      usVoiceName: usVoice?.name || '未检测到系统美音包',
      ukVoiceName: ukVoice?.name || '未安装 Windows 英音包（已由后端发音引擎接管）',
    };
  },

  speakLocalSpeech(
    text: string,
    rate = 1.0,
    accent: 'US' | 'UK' = 'US',
    onEnd?: () => void,
    onBoundary?: (charIndex: number) => void,
    genOverride?: number,
  ) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      return;
    }
    const gen = genOverride ?? ++speechGeneration;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = accent === 'UK' ? 'en-GB' : 'en-US';
    utter.rate = Math.min(2.0, Math.max(0.5, rate));
    const preferred = selectBestEnglishVoice(accent);
    if (preferred) {
      utter.voice = preferred;
    }
    if (onBoundary) {
      utter.onboundary = (ev) => {
        if (gen !== speechGeneration) return;
        if (typeof ev.charIndex === 'number') {
          onBoundary(ev.charIndex);
        }
      };
    }
    utter.onend = () => {
      if (gen !== speechGeneration) return;
      onEnd?.();
    };
    utter.onerror = (ev) => {
      if (gen !== speechGeneration) return;
      if (ev.error === 'interrupted' || ev.error === 'canceled') return;
      onEnd?.();
    };
    window.speechSynthesis.speak(utter);
  },

  /**
   * 单词精准发音：按后端配置的 TTS 引擎发声（若显式传入真人音频且配置为 wiktionary 则直放），失败无缝回退本地语音
   */
  speakWord(
    word: string,
    accent: 'US' | 'UK' = 'US',
    audioUrl?: string | null,
    rate = 0.92,
    onMeta?: (meta: TtsPlaybackMeta) => void,
  ) {
    if (activeBackendTtsProvider === 'wiktionary' && audioUrl && audioUrl.startsWith('http')) {
      this.stopSpeaking();
      const gen = ++speechGeneration;
      const audio = new Audio(audioUrl);
      audio.playbackRate = Math.min(1.5, Math.max(0.6, rate));
      activeAudioElement = audio;
      onMeta?.({ provider_used: 'wiktionary', cache_status: 'DIRECT' });
      audio.onerror = () => {
        if (gen !== speechGeneration) return;
        onMeta?.({
          provider_used: 'browser_local',
          cache_status: 'FALLBACK',
          fallback_from: 'wiktionary',
          fallback_reason: '真人音频加载失败，已回退本机语音',
        });
        this.speakLocalSpeech(word, rate, accent, undefined, undefined, gen);
      };
      audio.play().catch(() => {
        if (gen !== speechGeneration) return;
        this.speakLocalSpeech(word, rate, accent, undefined, undefined, gen);
      });
      return;
    }

    this.speakEnglish(word, rate, accent, undefined, undefined, onMeta);
  },

  /**
   * 后台静默预加载下一句音频到客户端 Blob 缓存，实现文档「播放全文」零停顿无缝连读
   */
  prefetchEnglish(text: string, accent: 'US' | 'UK' = 'US', rate = 1.0) {
    const cleanText = text.trim();
    if (!cleanText || activeBackendTtsProvider === 'browser_local') return;
    const sigAtCall = activeBackendTtsConfigSig;
    const cacheKey = `${sigAtCall}|${accent}|${cleanText.toLowerCase()}`;
    if (clientTtsBlobCache.has(cacheKey) || inFlightPrefetchKeys.has(cacheKey)) return;

    inFlightPrefetchKeys.add(cacheKey);
    fetch(`${getApiBase().replace(/\/$/, '')}/api/v1/tts/synthesize`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ text: cleanText, accent, rate }),
    })
      .then(async (resp) => {
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || !ct.startsWith('audio/')) return;
        const blob = await resp.blob();
        if (sigAtCall !== activeBackendTtsConfigSig) return;
        const blobUrl = URL.createObjectURL(blob);
        if (clientTtsBlobCache.size >= MAX_CLIENT_BLOB_CACHE) {
          const firstKey = clientTtsBlobCache.keys().next().value;
          if (firstKey) {
            const old = clientTtsBlobCache.get(firstKey);
            if (old) URL.revokeObjectURL(old.url);
            clientTtsBlobCache.delete(firstKey);
          }
        }
        clientTtsBlobCache.set(cacheKey, {
          url: blobUrl,
          provider: resp.headers.get('x-tts-provider') || activeBackendTtsProvider,
          fallback_from: resp.headers.get('x-tts-fallback-from'),
        });
      })
      .catch(() => {
        // 预加载失败静默忽略，实际播到该句时再正常兜底
      })
      .finally(() => {
        inFlightPrefetchKeys.delete(cacheKey);
      });
  },

  /**
   * 播放内置离线静态音频（如 48 个国际音标纯正真人独立发音 .ogg）
   */
  playLocalAsset(assetPath: string, rate = 1.0, onEnd?: () => void, onError?: () => void) {
    this.stopSpeaking();
    const gen = ++speechGeneration;
    const audio = new Audio(assetPath);
    audio.playbackRate = Math.min(1.5, Math.max(0.6, rate));
    activeAudioElement = audio;
    audio.onended = () => {
      if (gen !== speechGeneration) return;
      onEnd?.();
    };
    audio.onerror = () => {
      if (gen !== speechGeneration) return;
      onError?.();
    };
    audio.play().catch(() => {
      if (gen !== speechGeneration) return;
      onError?.();
    });
  },

  /**
   * 音标学习专用多源单音播放：
   * 支持 6 种音标音源（内置语音学家离线 .ogg / 阿里云百炼 Qwen3-TTS / Azure IPA SSML / 有道 / 百度 / 自定义名师录音）
   * 任何云端音源未配置、网络超时或自定义音标尚未上传时，自动无缝降级至内置离线语音学家纯单音 .ogg
   */
  playPhonemeAudio(
    params: {
      phonemeId: string;
      ipaSymbol: string;
      offlineAsset: string;
      accent?: 'US' | 'UK';
      rate?: number;
      providerOverride?: IpaProviderId;
    },
    onMeta?: (meta: TtsPlaybackMeta) => void,
    onEnd?: () => void,
    onError?: () => void,
  ) {
    const accent = params.accent ?? 'US';
    const rate = params.rate ?? 1.0;
    const effectiveProvider = params.providerOverride || activeBackendIpaProvider;

    const playOffline = (meta: TtsPlaybackMeta, expectedGen?: number) => {
      if (expectedGen !== undefined && expectedGen !== speechGeneration) return;
      onMeta?.(meta);
      this.playLocalAsset(params.offlineAsset, rate, onEnd, onError);
    };

    if (effectiveProvider === 'wikimedia_ipa') {
      playOffline({ provider_used: 'wikimedia_ipa', cache_status: 'OFFLINE' });
      return;
    }

    this.stopSpeaking();
    const gen = ++speechGeneration;

    const playBlobUrl = (blobUrl: string) => {
      if (gen !== speechGeneration) return;
      const audio = new Audio(blobUrl);
      audio.playbackRate = Math.min(1.5, Math.max(0.6, rate));
      activeAudioElement = audio;
      audio.onended = () => {
        if (gen !== speechGeneration) return;
        onEnd?.();
      };
      audio.onerror = () => {
        if (gen !== speechGeneration) return;
        playOffline(
          {
            provider_used: 'wikimedia_ipa',
            cache_status: 'FALLBACK',
            fallback_from: effectiveProvider,
            fallback_reason: '音标音频解码失败，已回退内置离线纯单音',
          },
          gen,
        );
      };
      audio.play().catch(() => {
        if (gen !== speechGeneration) return;
        playOffline(
          {
            provider_used: 'wikimedia_ipa',
            cache_status: 'FALLBACK',
            fallback_from: effectiveProvider,
            fallback_reason: '浏览器阻止自动播放或音频异常，已回退内置离线纯单音',
          },
          gen,
        );
      });
    };

    const cacheKey = `ipa:${effectiveProvider}|${accent}|${params.phonemeId}`;
    const cached = clientTtsBlobCache.get(cacheKey);
    if (cached) {
      onMeta?.({
        provider_used: cached.provider,
        cache_status: 'CLIENT_HIT',
        fallback_from: cached.fallback_from,
      });
      playBlobUrl(cached.url);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    fetch(`${getApiBase().replace(/\/$/, '')}/api/v1/tts/phoneme`, {
      method: 'POST',
      signal: controller.signal,
      headers: getAuthHeaders(),
      body: JSON.stringify({
        phoneme_id: params.phonemeId,
        ipa_symbol: params.ipaSymbol,
        accent,
        rate,
        provider_override: effectiveProvider,
      }),
    })
      .then(async (resp) => {
        window.clearTimeout(timer);
        if (gen !== speechGeneration) return;
        const ct = resp.headers.get('content-type') || '';
        const providerUsed = resp.headers.get('x-tts-provider') || effectiveProvider;
        const cacheStatus = resp.headers.get('x-tts-cache') || 'MISS';
        const fallbackFrom = resp.headers.get('x-tts-fallback-from');

        if (resp.ok && ct.startsWith('audio/')) {
          const blob = await resp.blob();
          if (gen !== speechGeneration) return;
          const blobUrl = URL.createObjectURL(blob);
          if (clientTtsBlobCache.size >= MAX_CLIENT_BLOB_CACHE) {
            const firstKey = clientTtsBlobCache.keys().next().value;
            if (firstKey) {
              const old = clientTtsBlobCache.get(firstKey);
              if (old) URL.revokeObjectURL(old.url);
              clientTtsBlobCache.delete(firstKey);
            }
          }
          clientTtsBlobCache.set(cacheKey, {
            url: blobUrl,
            provider: providerUsed,
            fallback_from: fallbackFrom,
          });
          onMeta?.({
            provider_used: providerUsed,
            cache_status: cacheStatus,
            fallback_from: fallbackFrom,
          });
          playBlobUrl(blobUrl);
          return;
        }

        const data = await resp.json().catch(() => ({}));
        const reason =
          data?.reason ||
          (resp.status === 404
            ? '后端尚未重启加载新音标接口，已自动使用内置离线纯单音'
            : `${formatIpaProviderLabel(effectiveProvider)} 暂不可用，已回退内置离线纯单音`);
        playOffline(
          {
            provider_used: 'wikimedia_ipa',
            cache_status: 'FALLBACK',
            fallback_from: data?.fallback_from || fallbackFrom || effectiveProvider,
            fallback_reason: reason,
          },
          gen,
        );
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (gen !== speechGeneration) return;
        playOffline(
          {
            provider_used: 'wikimedia_ipa',
            cache_status: 'FALLBACK',
            fallback_from: effectiveProvider,
            fallback_reason: '后端服务未连接或请求超时，已自动使用内置离线纯单音',
          },
          gen,
        );
      });
  },

  speakEnglish(
    text: string,
    rate = 1.0,
    accent: 'US' | 'UK' = 'US',
    onEnd?: () => void,
    onBoundary?: (charIndex: number) => void,
    onMeta?: (meta: TtsPlaybackMeta) => void,
    providerOverride?: TtsProviderId,
  ) {
    this.stopSpeaking();
    const gen = ++speechGeneration;
    const cleanText = text.trim();
    if (!cleanText) {
      onEnd?.();
      return;
    }

    const effectiveProvider = providerOverride || activeBackendTtsProvider;

    // 显式切换为客户端本地系统语音时直接零延迟走本地
    if (effectiveProvider === 'browser_local') {
      onMeta?.({ provider_used: 'browser_local', cache_status: 'LOCAL' });
      this.speakLocalSpeech(cleanText, rate, accent, onEnd, onBoundary, gen);
      return;
    }

    const playAudioUrl = (blobUrl: string) => {
      if (gen !== speechGeneration) return;
      const audio = new Audio(blobUrl);
      audio.playbackRate = Math.min(2.0, Math.max(0.5, rate));
      activeAudioElement = audio;

      if (onBoundary) {
        audio.ontimeupdate = () => {
          if (gen !== speechGeneration) return;
          if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
            const pct = Math.min(0.99, Math.max(0, audio.currentTime / audio.duration));
            onBoundary(Math.floor(pct * cleanText.length));
          }
        };
      }
      audio.onended = () => {
        if (gen !== speechGeneration) return;
        onEnd?.();
      };
      audio.onerror = () => {
        if (gen !== speechGeneration) return;
        onMeta?.({
          provider_used: 'browser_local',
          cache_status: 'FALLBACK',
          fallback_from: effectiveProvider,
          fallback_reason: '音频解码失败，已回退本机语音',
        });
        this.speakLocalSpeech(cleanText, rate, accent, onEnd, onBoundary, gen);
      };
      audio.play().catch(() => {
        if (gen !== speechGeneration) return;
        this.speakLocalSpeech(cleanText, rate, accent, onEnd, onBoundary, gen);
      });
    };

    const sigAtCall = providerOverride ? `override:${providerOverride}` : activeBackendTtsConfigSig;
    const cacheKey = `${sigAtCall}|${accent}|${cleanText.toLowerCase()}`;
    const hit = clientTtsBlobCache.get(cacheKey);
    if (hit) {
      onMeta?.({
        provider_used: hit.provider,
        cache_status: 'CLIENT_HIT',
        fallback_from: hit.fallback_from,
      });
      playAudioUrl(hit.url);
      return;
    }

    // 请求后端统一 TTS 编排引擎（支持百度双口音 / 阿里云百炼 / Azure / 有道 / Wiktionary + 服务端磁盘缓存）
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8_000);
    fetch(`${getApiBase().replace(/\/$/, '')}/api/v1/tts/synthesize`, {
      method: 'POST',
      signal: controller.signal,
      headers: getAuthHeaders(),
      body: JSON.stringify({
        text: cleanText,
        accent,
        rate,
        ...(providerOverride ? { provider_override: providerOverride } : {}),
      }),
    })
      .then(async (resp) => {
        window.clearTimeout(timer);
        if (gen !== speechGeneration) return;
        const ct = resp.headers.get('content-type') || '';
        const providerUsed = resp.headers.get('x-tts-provider') || effectiveProvider;
        const cacheStatus = resp.headers.get('x-tts-cache') || 'MISS';
        const fallbackFrom = resp.headers.get('x-tts-fallback-from');

        if (resp.ok && ct.startsWith('audio/')) {
          const blob = await resp.blob();
          if (gen !== speechGeneration) return;
          const blobUrl = URL.createObjectURL(blob);
          if (providerOverride || sigAtCall === activeBackendTtsConfigSig) {
            if (clientTtsBlobCache.size >= MAX_CLIENT_BLOB_CACHE) {
              const firstKey = clientTtsBlobCache.keys().next().value;
              if (firstKey) {
                const old = clientTtsBlobCache.get(firstKey);
                if (old) URL.revokeObjectURL(old.url);
                clientTtsBlobCache.delete(firstKey);
              }
            }
            clientTtsBlobCache.set(cacheKey, {
              url: blobUrl,
              provider: providerUsed,
              fallback_from: fallbackFrom,
            });
          }
          onMeta?.({
            provider_used: providerUsed,
            cache_status: cacheStatus,
            fallback_from: fallbackFrom,
          });
          playAudioUrl(blobUrl);
          return;
        }

        const data = await resp.json().catch(() => ({}));
        onMeta?.({
          provider_used: 'browser_local',
          cache_status: 'FALLBACK',
          fallback_from: data?.fallback_from || fallbackFrom || activeBackendTtsProvider,
          fallback_reason: data?.reason || '后端主引擎暂不可用，已回退本机语音',
        });
        this.speakLocalSpeech(cleanText, rate, accent, onEnd, onBoundary, gen);
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (gen !== speechGeneration) return;
        onMeta?.({
          provider_used: 'browser_local',
          cache_status: 'FALLBACK',
          fallback_from: activeBackendTtsProvider,
          fallback_reason: '后端服务未连接或请求超时，已回退本机语音',
        });
        this.speakLocalSpeech(cleanText, rate, accent, onEnd, onBoundary, gen);
      });
  },

  stopSpeaking() {
    speechGeneration++;
    if (activeAudioElement) {
      activeAudioElement.pause();
      activeAudioElement = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  },
};

/**
 * 解析标准 SRT 字幕文件，方便桌面端/手机端直接导入个人音视频精听素材
 */
export function parseSrtContent(srtRaw: string, mediaId: string): TranscriptSegment[] {
  const blocks = srtRaw.replace(/\r\n/g, '\n').trim().split(/\n\s*\n/);
  const toMs = (ts: string) => {
    const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return (
      Number(m[1]) * 3600_000 +
      Number(m[2]) * 60_000 +
      Number(m[3]) * 1000 +
      Number(m[4].padEnd(3, '0'))
    );
  };

  const segments: TranscriptSegment[] = [];
  blocks.forEach((block, idx) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) return;
    const [startRaw, endRaw] = lines[timeLineIdx].split('-->');
    const textLines = lines.slice(timeLineIdx + 1);
    const enText = textLines[0] || '';
    const zhText = textLines[1] || '（本地导入字幕）';
    if (!enText) return;
    segments.push({
      id: `${mediaId}-seg-${idx}`,
      media_id: mediaId,
      seq_index: segments.length,
      start_ms: toMs(startRaw),
      end_ms: toMs(endRaw),
      en_text: enText,
      zh_text: zhText,
      key_words: [],
    });
  });
  return segments;
}
