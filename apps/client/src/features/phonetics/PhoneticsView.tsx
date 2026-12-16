import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  BookmarkPlus,
  CheckCircle2,
  Ear,
  GitCompareArrows,
  Grid2x2,
  Layers,
  Mic,
  Play,
  RefreshCw,
  Search,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type { PronunciationAssessmentResult } from '@listentalk/shared-types';
import {
  PlatformBridge,
  formatIpaProviderLabel,
  formatTtsProviderLabel,
  type CustomIpaRecord,
  type IpaProviderId,
  type IpaProviderOption,
  type TtsConfigView,
  type TtsPlaybackMeta,
  type TtsProviderId,
  type TtsProviderOption,
} from '../../platform/bridge';
import { useAppStore } from '../../store/useAppStore';
import {
  IPA_PHONEMES,
  MINIMAL_PAIR_GROUPS,
  PHONEME_CATEGORY_META,
  type IpaPhoneme,
  type MinimalPairGroup,
  type MouthVisual,
  type PhonemeCategory,
} from './ipaData';
import {
  COMMON_WORD_BREAKDOWNS,
  WORD_BREAKDOWN_CATEGORY_META,
  parseIpaToSyllables,
  type WordBreakdownCategory,
  type WordPhonemeBreakdown,
} from './wordBreakdownData';
import {
  AZ_LETTER_RULES,
  COMBO_CATEGORY_META,
  COMBO_PRONUNCIATION_RULES,
  type ComboCategory,
  type ComboPronunciationRule,
  type LetterPronunciationRule,
  type PronunciationVariant,
  type SoundFrequency,
} from './letterRulesData';

const FREQ_BADGE_STYLE: Record<SoundFrequency, string> = {
  最常见: 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200',
  高频: 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-200',
  条件规律: 'bg-sky-100 text-sky-800 ring-1 ring-sky-200',
  少数特例: 'bg-amber-100 text-amber-800 ring-1 ring-amber-200',
};

type PhoneticsSubTab = 'chart' | 'words' | 'pairs' | 'quiz' | 'phonics';

const IPA_BY_ID: Record<string, IpaPhoneme> = Object.fromEntries(
  IPA_PHONEMES.map((p) => [p.id, p]),
);

const TOKEN_CATEGORY_STYLE: Record<PhonemeCategory, { idle: string; tag: string }> = {
  long_vowel: {
    idle: 'border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:border-indigo-400 hover:bg-indigo-100/80',
    tag: '长元音',
  },
  short_vowel: {
    idle: 'border-rose-200 bg-rose-50/70 text-rose-800 hover:border-rose-400 hover:bg-rose-100/80',
    tag: '短元音',
  },
  diphthong: {
    idle: 'border-violet-200 bg-violet-50/70 text-violet-800 hover:border-violet-400 hover:bg-violet-100/80',
    tag: '双元音',
  },
  voiceless_consonant: {
    idle: 'border-sky-200 bg-sky-50/70 text-sky-800 hover:border-sky-400 hover:bg-sky-100/80',
    tag: '清辅音',
  },
  voiced_consonant: {
    idle: 'border-teal-200 bg-teal-50/70 text-teal-800 hover:border-teal-400 hover:bg-teal-100/80',
    tag: '浊辅音',
  },
  sonorant: {
    idle: 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:border-emerald-400 hover:bg-emerald-100/80',
    tag: '鼻/近音',
  },
};

const MASTERED_STORAGE_KEY = 'listentalk_mastered_ipa_v1';
const WEAK_PHONEME_KEY = 'listentalk_weak_phonemes_v1';

const CATEGORY_ORDER: PhonemeCategory[] = [
  'long_vowel',
  'short_vowel',
  'diphthong',
  'voiceless_consonant',
  'voiced_consonant',
  'sonorant',
];

const PLACE_LABEL: Record<MouthVisual['place'], string> = {
  front: '舌前位',
  center: '舌中放松位',
  back: '舌后缩位',
  lips: '双唇闭合/收圆',
  teeth: '齿间/唇齿接触',
  ridge: '舌尖抵上齿龈',
  palate: '舌前抬近硬腭',
  velar: '舌后贴软腭',
  glottal: '声门轻呼气',
};

const AIRFLOW_LABEL: Record<MouthVisual['airflow'], string> = {
  smooth: '平稳元音气流',
  plosive: '蓄气瞬间爆破',
  fricative: '窄缝持续摩擦',
  affricate: '先爆破后摩擦',
  nasal: '鼻腔共鸣出气',
  glide: '顺滑过渡近音',
};

function loadMasteredIds(): string[] {
  try {
    const raw = localStorage.getItem(MASTERED_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function loadWeakPhonemes(): Record<string, number> {
  try {
    const raw = localStorage.getItem(WEAK_PHONEME_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

/** 将单词里对应的拼读字母片段高亮标红（如 sh[ee]p） */
function HighlightedWord({ word, highlight }: { word: string; highlight: string }) {
  const cleanHl = highlight.trim();
  if (!cleanHl) return <span>{word}</span>;
  const idx = word.toLowerCase().indexOf(cleanHl.toLowerCase());
  if (idx < 0) return <span>{word}</span>;
  return (
    <span>
      {word.slice(0, idx)}
      <span className="rounded bg-indigo-100 px-0.5 font-extrabold text-indigo-700 underline decoration-indigo-400">
        {word.slice(idx, idx + cleanHl.length)}
      </span>
      {word.slice(idx + cleanHl.length)}
    </span>
  );
}

/** 交互式口腔舌位与声带振动示意 SVG */
function MouthArticulationDiagram({
  visual,
  symbol,
}: {
  visual: MouthVisual;
  symbol: string;
}) {
  // 根据张口度与唇圆度计算开口椭圆尺寸
  const rx = Math.round(34 - (visual.lipRound / 100) * 16); // 圆唇越圆越窄
  const ry = Math.max(5, Math.round(6 + (visual.jawOpen / 100) * 20)); // 张口越大越高

  const placeCoord: Record<MouthVisual['place'], { cx: number; cy: number }> = {
    lips: { cx: 34, cy: 56 },
    teeth: { cx: 48, cy: 50 },
    ridge: { cx: 64, cy: 40 },
    front: { cx: 70, cy: 52 },
    palate: { cx: 84, cy: 38 },
    center: { cx: 92, cy: 56 },
    velar: { cx: 112, cy: 44 },
    back: { cx: 112, cy: 58 },
    glottal: { cx: 132, cy: 76 },
  };
  const pt = placeCoord[visual.place];

  return (
    <div className="grid grid-cols-1 gap-3 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 via-white to-teal-50/50 p-3.5 sm:grid-cols-2">
      {/* 左侧：口腔侧剖舌位焦点示意 */}
      <div className="flex flex-col items-center justify-center rounded-xl bg-white/90 p-2.5 border border-slate-100">
        <svg viewBox="0 0 160 100" className="h-24 w-full max-w-[190px]" aria-label="口腔舌位示意图">
          {/* 上颚与鼻腔轮廓 */}
          <path
            d="M 28 48 C 44 26, 94 22, 126 42 L 138 78"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* 下颌轮廓 */}
          <path
            d={`M 28 ${56 + Math.round(visual.jawOpen * 0.14)} C 56 ${76 + Math.round(visual.jawOpen * 0.1)}, 102 82, 126 84`}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* 上下门牙 */}
          <rect x="40" y="42" width="6" height="9" rx="2" fill="#e2e8f0" stroke="#64748b" strokeWidth="1.2" />
          <rect
            x="40"
            y={54 + Math.round(visual.jawOpen * 0.12)}
            width="6"
            height="8"
            rx="2"
            fill="#e2e8f0"
            stroke="#64748b"
            strokeWidth="1.2"
          />
          {/* 舌体曲线 */}
          <path
            d={`M 50 ${66 + Math.round(visual.jawOpen * 0.08)} Q ${pt.cx} ${Math.min(72, pt.cy + 8)}, 122 76`}
            fill="none"
            stroke="#f43f5e"
            strokeWidth="5"
            strokeLinecap="round"
            opacity="0.78"
          />
          {/* 发音接触/发力焦点 */}
          <circle cx={pt.cx} cy={pt.cy} r="9" fill="#4f46e5" opacity="0.18" />
          <circle cx={pt.cx} cy={pt.cy} r="4.5" fill="#4f46e5" />
          {/* 鼻腔气流指示 */}
          {visual.airflow === 'nasal' && (
            <path
              d="M 110 34 Q 78 14, 34 24"
              fill="none"
              stroke="#0d9488"
              strokeWidth="2.5"
              strokeDasharray="4 3"
            />
          )}
          {/* 口腔出气箭 */}
          {visual.airflow !== 'nasal' && (
            <path
              d="M 48 54 L 14 54"
              fill="none"
              stroke="#0ea5e9"
              strokeWidth="2.2"
              strokeDasharray={visual.airflow === 'fricative' ? '3 2' : undefined}
            />
          )}
          {/* 喉部声带振动波 */}
          <circle
            cx="134"
            cy="82"
            r="7"
            fill={visual.voiced ? '#10b981' : '#e2e8f0'}
            opacity={visual.voiced ? 0.25 : 0.7}
          />
          <circle cx="134" cy="82" r="3.5" fill={visual.voiced ? '#059669' : '#94a3b8'} />
        </svg>
        <div className="mt-1 text-[11px] font-semibold text-slate-600">
          发音焦点：<span className="text-indigo-700">{PLACE_LABEL[visual.place]}</span>
        </div>
      </div>

      {/* 右侧：正面唇形 + 声带与气流核心参数 */}
      <div className="flex flex-col justify-between rounded-xl bg-white/90 p-3 border border-slate-100">
        <div className="flex items-center justify-between gap-2">
          <svg viewBox="0 0 100 64" className="h-14 w-24 shrink-0" aria-label="正面唇形示意">
            <ellipse
              cx="50"
              cy="32"
              rx={rx + 8}
              ry={ry + 6}
              fill="#fecdd3"
              stroke="#e11d48"
              strokeWidth="2"
            />
            <ellipse cx="50" cy="32" rx={rx} ry={ry} fill="#334155" />
            <text
              x="50"
              y="36"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="11"
              fontWeight="700"
            >
              {symbol}
            </text>
          </svg>
          <div className="space-y-1 text-[11px]">
            <div>
              <span className="text-slate-400">张口度：</span>
              <strong className="text-slate-800">{visual.jawOpen}%</strong>
            </div>
            <div>
              <span className="text-slate-400">圆唇度：</span>
              <strong className="text-slate-800">{visual.lipRound}%</strong>
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-bold">
          <span
            className={`rounded-full px-2 py-0.5 ${
              visual.voiced
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            {visual.voiced ? '● 声带振动（摸喉有震感）' : '○ 声带不振动（纯气流）'}
          </span>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800">
            {AIRFLOW_LABEL[visual.airflow]}
          </span>
        </div>
      </div>
    </div>
  );
}

interface QuizQuestion {
  group: MinimalPairGroup;
  pairIndex: number;
  answerSide: 0 | 1;
}

function generateQuizQuestion(groupFilterId: string): QuizQuestion {
  const pool =
    groupFilterId === 'all'
      ? MINIMAL_PAIR_GROUPS
      : MINIMAL_PAIR_GROUPS.filter((g) => g.id === groupFilterId);
  const group = pool[Math.floor(Math.random() * pool.length)] ?? MINIMAL_PAIR_GROUPS[0];
  const pairIndex = Math.floor(Math.random() * group.pairs.length);
  const answerSide: 0 | 1 = Math.random() < 0.5 ? 0 : 1;
  return { group, pairIndex, answerSide };
}

const FALLBACK_IPA_OPTIONS: IpaProviderOption[] = [
  {
    id: 'wikimedia_ipa',
    name: '内置语音学家纯单音（48/48 实测全准 · 离线默认）',
    description: '预置 54 条经逐条复听与响度校准的纯单音 .ogg，全 48 音标 100% 准确、零延迟完全离线',
    configured: true,
    offline: true,
    commercial_ready: true,
    supports_custom_upload: false,
  },
  {
    id: 'aliyun_ipa',
    name: '阿里云百炼 Qwen3-TTS 音素（防幻觉安全模式）',
    description: '复用 DASHSCOPE_API_KEY，仅对实测无幻觉的 19 个音素走百炼合成；短元音与易幻觉音素自动回退离线纯单音并在徽标提示',
    configured: true,
    offline: false,
    commercial_ready: true,
    supports_custom_upload: false,
  },
  {
    id: 'azure_ipa_ssml',
    name: '微软 Azure IPA SSML 专业音素',
    description: '官方 W3C <phoneme alphabet="ipa"> 音素级神经语音合成全部 48 单音标（需配置 Azure Key）',
    configured: false,
    offline: false,
    commercial_ready: true,
    supports_custom_upload: false,
  },
  {
    id: 'youdao_ipa',
    name: '有道词典双口音音素（免 Key · 智能兜底）',
    description: '34 个实测准确音素直连有道双口音；短元音与特殊辅音自动回退离线纯单音并在徽标提示',
    configured: true,
    offline: false,
    commercial_ready: false,
    supports_custom_upload: false,
  },
  {
    id: 'baidu_ipa',
    name: '百度双口音音素（免 Key · 智能兜底）',
    description: '34 个实测准确音素直连百度双口音；短元音与特殊辅音自动回退离线纯单音并在徽标提示',
    configured: true,
    offline: false,
    commercial_ready: false,
    supports_custom_upload: false,
  },
  {
    id: 'custom_ipa',
    name: '自定义 / 名师上传录音',
    description: '优先播放您为单个音标上传的 .mp3/.wav/.ogg 真人录音，未上传项自动回退离线纯单音',
    configured: true,
    offline: false,
    commercial_ready: true,
    supports_custom_upload: true,
  },
];

const FALLBACK_WORD_OPTIONS: Array<{ id: TtsProviderId; name: string; configured: boolean }> = [
  { id: 'youdao_dict', name: '有道词典标准美/英词音（教学推荐）', configured: true },
  { id: 'wiktionary', name: 'Wiktionary 开源真人词典录音', configured: true },
  { id: 'aliyun_tts', name: '阿里云百炼 Qwen3-TTS', configured: true },
  { id: 'baidu_tts', name: '百度双口音语音（免 Key）', configured: true },
  { id: 'azure_tts', name: '微软 Azure Neural TTS', configured: false },
  { id: 'browser_local', name: '本机系统离线语音', configured: true },
];

export function PhoneticsView() {
  const { jumpToShadowing, showToast, refreshGlobalData } = useAppStore();

  const [subTab, setSubTab] = useState<PhoneticsSubTab>('chart');
  const [accent, setAccent] = useState<'US' | 'UK'>('US');
  const [slowMode, setSlowMode] = useState<boolean>(false);
  const [chartFilter, setChartFilter] = useState<'all' | 'hard' | 'unmastered'>('all');

  // 音标多音源热切换状态（纯音标 6 源 + 示范词 6 源 + 自定义单音上传）
  const [ttsConfigView, setTtsConfigView] = useState<TtsConfigView | null>(null);
  const [ipaProvider, setIpaProvider] = useState<IpaProviderId>(() =>
    PlatformBridge.getActiveIpaProvider(),
  );
  const [ipaWordProvider, setIpaWordProvider] = useState<TtsProviderId>(() =>
    PlatformBridge.getActiveIpaWordProvider(),
  );
  const [switchingSource, setSwitchingSource] = useState<boolean>(false);
  const [uploadingCustom, setUploadingCustom] = useState<boolean>(false);
  const [lastAudioMeta, setLastAudioMeta] = useState<
    (TtsPlaybackMeta & { kind: 'ipa' | 'word'; label: string; accent: 'US' | 'UK' }) | null
  >(null);

  const [selectedId, setSelectedId] = useState<string>(IPA_PHONEMES[0].id);
  const [playingPureId, setPlayingPureId] = useState<string | null>(null);
  const [masteredIds, setMasteredIds] = useState<string[]>(() => loadMasteredIds());
  const [weakMap] = useState<Record<string, number>>(() => loadWeakPhonemes());

  // 音标跟读小测验状态
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [assessing, setAssessing] = useState<boolean>(false);
  const [assessResult, setAssessResult] = useState<PronunciationAssessmentResult | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);

  // 易混对比状态
  const [activePairGroupId, setActivePairGroupId] = useState<string>(MINIMAL_PAIR_GROUPS[0].id);
  const [playingPairBadge, setPlayingPairBadge] = useState<string | null>(null);
  const pairTimerRef = useRef<number | null>(null);

  // 听音辨音标测验状态
  const [quizGroupFilter, setQuizGroupFilter] = useState<string>('all');
  const [quizQ, setQuizQ] = useState<QuizQuestion>(() => generateQuizQuestion('all'));
  const [quizSelected, setQuizSelected] = useState<0 | 1 | null>(null);
  const [quizStats, setQuizStats] = useState({ total: 0, correct: 0, streak: 0 });

  // A–Z 字母与常见字母组合发音规律状态（如 book 中的 oo、A-Z 在单词中的发音）
  const [phonicsQuery, setPhonicsQuery] = useState<string>('');
  const [rulesMode, setRulesMode] = useState<'combos' | 'az'>('combos');
  const [selectedAzLetter, setSelectedAzLetter] = useState<string>('A');
  const [selectedComboId, setSelectedComboId] = useState<string>('oo');
  const [comboCategoryFilter, setComboCategoryFilter] = useState<'all' | ComboCategory>('all');
  const [playingRuleVariantIdx, setPlayingRuleVariantIdx] = useState<number | null>(null);

  // 常见单词「逐音标拆解拼读」状态
  const [wordCategory, setWordCategory] = useState<'all' | WordBreakdownCategory>('all');
  const [wordSearch, setWordSearch] = useState<string>('');
  const [customBreakdownWords, setCustomBreakdownWords] = useState<WordPhonemeBreakdown[]>([]);
  const [selectedWordKey, setSelectedWordKey] = useState<string>(COMMON_WORD_BREAKDOWNS[0].word);
  const [inspectedTokenPhonemeId, setInspectedTokenPhonemeId] = useState<string | null>(
    COMMON_WORD_BREAKDOWNS[0].syllablesUs[0]?.tokens[0]?.phonemeId ?? null,
  );
  const [blendingPhase, setBlendingPhase] = useState<{
    mode: 'blend' | 'phonemes_only';
    activeTokenIndex: number | 'whole';
  } | null>(null);
  const [lookingUpCustomWord, setLookingUpCustomWord] = useState<boolean>(false);
  const blendingRunRef = useRef<number>(0);
  const blendingTimerRef = useRef<number | null>(null);

  const allBreakdownWords = useMemo(
    () => [...customBreakdownWords, ...COMMON_WORD_BREAKDOWNS],
    [customBreakdownWords],
  );

  const filteredBreakdownWords = useMemo(() => {
    const q = wordSearch.trim().toLowerCase();
    return allBreakdownWords.filter((item) => {
      if (wordCategory !== 'all' && !item.isCustomLookup && item.category !== wordCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.zh.toLowerCase().includes(q) ||
        item.ipaUs.toLowerCase().includes(q) ||
        item.ipaUk.toLowerCase().includes(q)
      );
    });
  }, [allBreakdownWords, wordCategory, wordSearch]);

  const activeWordItem: WordPhonemeBreakdown = useMemo(
    () =>
      allBreakdownWords.find((w) => w.word.toLowerCase() === selectedWordKey.toLowerCase()) ??
      COMMON_WORD_BREAKDOWNS[0],
    [allBreakdownWords, selectedWordKey],
  );

  const activeWordSyllables = useMemo(
    () =>
      accent === 'UK' && activeWordItem.syllablesUk
        ? activeWordItem.syllablesUk
        : activeWordItem.syllablesUs,
    [accent, activeWordItem],
  );

  const inspectedPhonemeObj = inspectedTokenPhonemeId ? IPA_BY_ID[inspectedTokenPhonemeId] ?? null : null;

  const selectedPhoneme: IpaPhoneme = useMemo(
    () => IPA_PHONEMES.find((p) => p.id === selectedId) ?? IPA_PHONEMES[0],
    [selectedId],
  );

  const activePairGroup: MinimalPairGroup = useMemo(
    () => MINIMAL_PAIR_GROUPS.find((g) => g.id === activePairGroupId) ?? MINIMAL_PAIR_GROUPS[0],
    [activePairGroupId],
  );

  const speakRate = slowMode ? 0.72 : 0.94;

  // 将口语实战中积累的薄弱音素匹配到 48 音标卡片
  const weakPhonemeEntries = useMemo(() => {
    const entries = Object.entries(weakMap)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    return entries
      .map(([sym, count]) => {
        const clean = sym.replace(/\//g, '').trim();
        const found = IPA_PHONEMES.find(
          (p) => p.symbol.replace(/\//g, '') === clean || p.id.toLowerCase() === clean.toLowerCase(),
        );
        return found ? { phoneme: found, count } : null;
      })
      .filter((x): x is { phoneme: IpaPhoneme; count: number } => Boolean(x));
  }, [weakMap]);

  useEffect(() => {
    let active = true;
    PlatformBridge.getTtsConfig()
      .then((view) => {
        if (!active) return;
        setTtsConfigView(view);
        if (view.config.ipa_provider) setIpaProvider(view.config.ipa_provider);
        if (view.config.ipa_word_provider) setIpaWordProvider(view.config.ipa_word_provider);
      })
      .catch(() => {
        // 离线模式保留默认离线语音学家纯单音
      });
    return () => {
      active = false;
      blendingRunRef.current += 1;
      if (blendingTimerRef.current) window.clearTimeout(blendingTimerRef.current);
      if (pairTimerRef.current) window.clearTimeout(pairTimerRef.current);
      PlatformBridge.stopSpeaking();
    };
  }, []);

  const ipaProviderOptions: IpaProviderOption[] =
    ttsConfigView?.ipa_providers && ttsConfigView.ipa_providers.length > 0
      ? ttsConfigView.ipa_providers
      : FALLBACK_IPA_OPTIONS;

  const wordProviderOptions: Array<Pick<TtsProviderOption, 'id' | 'name' | 'configured'>> =
    ttsConfigView?.providers && ttsConfigView.providers.length > 0
      ? ttsConfigView.providers
      : FALLBACK_WORD_OPTIONS;

  const customIpaRecords: CustomIpaRecord[] = ttsConfigView?.custom_ipa_records ?? [];

  const selectedCustomRecord = useMemo(() => {
    return (
      customIpaRecords.find(
        (r) => r.phoneme_id === selectedPhoneme.id && r.accent === accent,
      ) ||
      customIpaRecords.find((r) => r.phoneme_id === selectedPhoneme.id) ||
      null
    );
  }, [customIpaRecords, selectedPhoneme.id, accent]);

  const toggleMastered = (id: string) => {
    setMasteredIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      localStorage.setItem(MASTERED_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  /** 播放纯音标单音：支持 6 种音源热切换（内置离线语音学家 / 百炼 / Azure IPA SSML / 有道 / 百度 / 自定义录音） */
  const playPurePhoneme = (
    p: IpaPhoneme,
    forceAccent?: 'US' | 'UK',
    onEnd?: () => void,
    providerOverride?: IpaProviderId,
  ) => {
    const targetAccent = forceAccent ?? accent;
    const asset = targetAccent === 'US' && p.usAudioFile ? p.usAudioFile : p.audioFile;
    const ipaSymbol = targetAccent === 'US' && p.usVariant ? p.usVariant : p.symbol;
    const chosenProvider = providerOverride ?? ipaProvider;
    setPlayingPureId(p.id);
    PlatformBridge.playPhonemeAudio(
      {
        phonemeId: p.id,
        ipaSymbol,
        offlineAsset: asset,
        accent: targetAccent,
        rate: slowMode ? 0.82 : 1.0,
        providerOverride: chosenProvider,
      },
      (meta) => {
        setLastAudioMeta({
          ...meta,
          kind: 'ipa',
          label: `${ipaSymbol}`,
          accent: targetAccent,
        });
      },
      () => {
        setPlayingPureId((cur) => (cur === p.id ? null : cur));
        onEnd?.();
      },
      () => {
        setPlayingPureId((cur) => (cur === p.id ? null : cur));
        if (p.examples[0]) {
          speakPhoneticsWord(p.examples[0].word, targetAccent, onEnd);
        } else {
          onEnd?.();
        }
      },
    );
  };

  /** 播放示范单词（支持 6 种词典/AI 音源自由切换，默认有道标准美/英词典词音） */
  const speakPhoneticsWord = (
    word: string,
    targetAccent: 'US' | 'UK' = accent,
    onEnd?: () => void,
    providerOverride?: TtsProviderId,
  ) => {
    const chosenWordProvider = providerOverride ?? ipaWordProvider;
    PlatformBridge.speakEnglish(
      word,
      speakRate,
      targetAccent,
      onEnd,
      undefined,
      (meta) => {
        setLastAudioMeta({
          ...meta,
          kind: 'word',
          label: word,
          accent: targetAccent,
        });
      },
      chosenWordProvider,
    );
  };

  /** 切换纯音标音源并持久化到后端设置 + 立即试听当前音标 */
  const handleChangeIpaProvider = async (next: IpaProviderId) => {
    setIpaProvider(next);
    setSwitchingSource(true);
    try {
      const base = ttsConfigView?.config ?? {
        active_provider: PlatformBridge.getActiveTtsProvider(),
        fallback_provider: 'browser_local' as TtsProviderId,
        us_voice: 'baidu-en (美音)',
        uk_voice: 'baidu-uk (英音)',
        cache_enabled: true,
      };
      const updated = await PlatformBridge.updateTtsConfig({
        ...base,
        ipa_provider: next,
        ipa_word_provider: ipaWordProvider,
      });
      setTtsConfigView(updated);
      showToast(`纯音标音源已切换为：${formatIpaProviderLabel(next)}`);
    } catch {
      showToast(`已在当前页切换纯音标音源为：${formatIpaProviderLabel(next)}`);
    } finally {
      setSwitchingSource(false);
    }
    playPurePhoneme(selectedPhoneme, accent, undefined, next);
  };

  /** 切换示范词音源并持久化到后端设置 + 立即试听第一个示范词 */
  const handleChangeIpaWordProvider = async (next: TtsProviderId) => {
    setIpaWordProvider(next);
    setSwitchingSource(true);
    try {
      const base = ttsConfigView?.config ?? {
        active_provider: PlatformBridge.getActiveTtsProvider(),
        fallback_provider: 'browser_local' as TtsProviderId,
        us_voice: 'baidu-en (美音)',
        uk_voice: 'baidu-uk (英音)',
        cache_enabled: true,
      };
      const updated = await PlatformBridge.updateTtsConfig({
        ...base,
        ipa_provider: ipaProvider,
        ipa_word_provider: next,
      });
      setTtsConfigView(updated);
      showToast(`示范词音源已切换为：${formatTtsProviderLabel(next)}`);
    } catch {
      showToast(`已在当前页切换示范词音源为：${formatTtsProviderLabel(next)}`);
    } finally {
      setSwitchingSource(false);
    }
    if (selectedPhoneme.examples[0]) {
      speakPhoneticsWord(selectedPhoneme.examples[0].word, accent, undefined, next);
    }
  };

  /** 上传自定义/名师音标单音录音并立即试听 */
  const handleUploadCustomIpa = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('单个音标录音请控制在 2 MB 以内');
      return;
    }
    setUploadingCustom(true);
    try {
      const res = await PlatformBridge.uploadCustomPhonemeAudio(
        selectedPhoneme.id,
        accent,
        file,
      );
      setTtsConfigView(res.tts_config);
      setIpaProvider('custom_ipa');
      // 持久化切换为自定义音源，方便连续回放
      await PlatformBridge.updateTtsConfig({
        ...res.tts_config.config,
        ipa_provider: 'custom_ipa',
        ipa_word_provider: ipaWordProvider,
      }).then((v) => setTtsConfigView(v)).catch(() => {});
      showToast(
        `已为 ${selectedPhoneme.symbol}（${accent}）上传自定义录音，正在试听...`,
      );
      playPurePhoneme(selectedPhoneme, accent, undefined, 'custom_ipa');
    } catch (err) {
      showToast(
        `上传失败：${err instanceof Error ? err.message : '请确认已登录并重启后端服务'}`,
      );
    } finally {
      setUploadingCustom(false);
    }
  };

  const handleDeleteCustomIpa = async (record: CustomIpaRecord) => {
    try {
      const res = await PlatformBridge.deleteCustomPhonemeAudio(record.key);
      setTtsConfigView(res.tts_config);
      showToast(`已移除 ${selectedPhoneme.symbol}（${record.accent}）的自定义录音`);
    } catch (err) {
      showToast(`删除失败：${err instanceof Error ? err.message : '请确认后端服务已启动'}`);
    }
  };

  /** 停止正在进行的单词逐音标拼读连播 */
  const stopWordBlending = () => {
    blendingRunRef.current += 1;
    if (blendingTimerRef.current) {
      window.clearTimeout(blendingTimerRef.current);
      blendingTimerRef.current = null;
    }
    setBlendingPhase(null);
    PlatformBridge.stopSpeaking();
  };

  /** 选中某个待拆解单词 */
  const handleSelectBreakdownWord = (item: WordPhonemeBreakdown) => {
    stopWordBlending();
    setSelectedWordKey(item.word);
    const syls = accent === 'UK' && item.syllablesUk ? item.syllablesUk : item.syllablesUs;
    setInspectedTokenPhonemeId(syls[0]?.tokens[0]?.phonemeId ?? null);
  };

  /** 点击单词拆解中的单个音标胶囊：播放纯音标单音并联动底部口型提示 */
  const handlePlaySingleBreakdownToken = (phonemeId: string, tokenFlatIndex: number) => {
    stopWordBlending();
    setInspectedTokenPhonemeId(phonemeId);
    const ph = IPA_BY_ID[phonemeId];
    if (!ph) return;
    setBlendingPhase({ mode: 'phonemes_only', activeTokenIndex: tokenFlatIndex });
    playPurePhoneme(ph, accent, () => {
      setBlendingPhase((cur) =>
        cur && cur.activeTokenIndex === tokenFlatIndex ? null : cur,
      );
    });
  };

  /** 逐音标顺序慢速拼读 ->（可选）自动拼合读出完整单词 */
  const startWordBlending = (
    item: WordPhonemeBreakdown,
    mode: 'blend' | 'phonemes_only',
  ) => {
    stopWordBlending();
    const syls = accent === 'UK' && item.syllablesUk ? item.syllablesUk : item.syllablesUs;
    const flatTokens = syls.flatMap((s) => s.tokens);
    if (flatTokens.length === 0) {
      speakPhoneticsWord(item.word, accent);
      return;
    }

    const runId = ++blendingRunRef.current;
    const gapMs = slowMode ? 320 : 190;

    const step = (idx: number) => {
      if (blendingRunRef.current !== runId) return;
      if (idx >= flatTokens.length) {
        if (mode === 'blend') {
          setBlendingPhase({ mode, activeTokenIndex: 'whole' });
          blendingTimerRef.current = window.setTimeout(() => {
            if (blendingRunRef.current !== runId) return;
            speakPhoneticsWord(item.word, accent, () => {
              if (blendingRunRef.current === runId) {
                setBlendingPhase(null);
              }
            });
          }, 340);
        } else {
          setBlendingPhase(null);
        }
        return;
      }

      const tok = flatTokens[idx];
      const ph = IPA_BY_ID[tok.phonemeId];
      setBlendingPhase({ mode, activeTokenIndex: idx });
      setInspectedTokenPhonemeId(tok.phonemeId);

      if (!ph) {
        blendingTimerRef.current = window.setTimeout(() => step(idx + 1), gapMs);
        return;
      }

      playPurePhoneme(ph, accent, () => {
        if (blendingRunRef.current !== runId) return;
        blendingTimerRef.current = window.setTimeout(() => step(idx + 1), gapMs);
      });
    };

    step(0);
  };

  /** 在线查词并自动拆解任意英文单词为逐个可点击音标胶囊 */
  const handleLookupCustomBreakdownWord = async () => {
    const raw = wordSearch.trim().replace(/[^a-zA-Z'-]/g, '');
    if (!raw) {
      showToast('请输入要拆解音标的英文单词（如 technology、tomorrow）');
      return;
    }
    const existing = allBreakdownWords.find((w) => w.word.toLowerCase() === raw.toLowerCase());
    if (existing) {
      handleSelectBreakdownWord(existing);
      return;
    }

    setLookingUpCustomWord(true);
    try {
      const res = await PlatformBridge.enrichWords([raw], false);
      const info = res.items?.[0];
      if (!info || (!info.phonetic_us && !info.phonetic_uk)) {
        showToast(`暂未查到 "${raw}" 的国际音标，请确认拼写后重试`);
        return;
      }
      const ipaUs = info.phonetic_us || info.phonetic_uk;
      const ipaUk = info.phonetic_uk || info.phonetic_us;
      const sylUs = parseIpaToSyllables(ipaUs, raw);
      const sylUk = parseIpaToSyllables(ipaUk, raw);
      if (sylUs.length === 0 && sylUk.length === 0) {
        showToast(`"${raw}" 的音标暂无法自动切分：${ipaUs}`);
        return;
      }
      const entry: WordPhonemeBreakdown = {
        word: info.lemma || raw,
        zh: info.meaning_zh || '在线查词拆解',
        category: 'daily',
        level: '四六级',
        ipaUs,
        ipaUk,
        syllablesUs: sylUs.length > 0 ? sylUs : sylUk,
        syllablesUk: sylUk.length > 0 ? sylUk : undefined,
        tipZh: `在线词典实时拆解（${info.pos || '词条'}）：点击上方任意音标胶囊可听该单音，点击「逐音标拼读 → 整词连读」即可听完整拼合示范。`,
        isCustomLookup: true,
      };
      setCustomBreakdownWords((prev) => [
        entry,
        ...prev.filter((w) => w.word.toLowerCase() !== entry.word.toLowerCase()),
      ]);
      setWordCategory('all');
      setSelectedWordKey(entry.word);
      setInspectedTokenPhonemeId(entry.syllablesUs[0]?.tokens[0]?.phonemeId ?? null);
      showToast(`已成功拆解 "${entry.word}"（${ipaUs}），点击下方即可逐音标拼读！`);
    } catch (err) {
      showToast(`在线拆解失败：${err instanceof Error ? err.message : '请确认后端服务已启动'}`);
    } finally {
      setLookingUpCustomWord(false);
    }
  };

  /** 先放纯音标独立发音，停顿 0.35 秒后接放代表示范词 */
  const playPhonemeThenExample = (p: IpaPhoneme) => {
    if (pairTimerRef.current) window.clearTimeout(pairTimerRef.current);
    playPurePhoneme(p, accent, () => {
      if (!p.examples[0]) return;
      pairTimerRef.current = window.setTimeout(() => {
        speakPhoneticsWord(p.examples[0].word, accent);
      }, 360);
    });
  };

  /** 逐个顺序连读当前音标的 4 个示范词（保持词典精准发音） */
  const playAllExamplesSequentially = (p: IpaPhoneme) => {
    if (pairTimerRef.current) window.clearTimeout(pairTimerRef.current);
    const words = p.examples.map((e) => e.word);
    const step = (idx: number) => {
      if (idx >= words.length) return;
      speakPhoneticsWord(words[idx], accent, () => {
        if (idx + 1 < words.length) {
          pairTimerRef.current = window.setTimeout(() => step(idx + 1), 320);
        }
      });
    };
    step(0);
  };

  const handleSelectPhoneme = (p: IpaPhoneme, autoSpeak = true) => {
    setSelectedId(p.id);
    setAssessResult(null);
    setRecordedUrl(null);
    if (autoSpeak) {
      playPurePhoneme(p, accent);
    }
  };

  const handleSaveExampleWord = async (word: string, ipaUs: string, ipaUk: string, zh: string) => {
    try {
      await PlatformBridge.batchImportWords(
        [
          {
            lemma: word,
            phonetic_us: ipaUs,
            phonetic_uk: ipaUk,
            pos: '音标示范',
            meaning_zh: zh,
            example_en: selectedPhoneme.practiceSentence,
            wordbook: '默认单词本',
          },
        ],
        '默认单词本',
      );
      await refreshGlobalData();
      showToast(`已将 "${word}"（${ipaUs}）加入《默认单词本》FSRS 记忆计划`);
    } catch (err) {
      showToast(`收藏失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleToggleMiniRecord = async () => {
    if (isRecording) {
      mediaRecRef.current?.stop();
      setIsRecording(false);
      return;
    }

    setAssessResult(null);
    const targetText = selectedPhoneme.practiceSentence;
    if (!navigator.mediaDevices?.getUserMedia) {
      // 无麦克风环境直接走后端评测沙盒演示
      setAssessing(true);
      try {
        const res = await PlatformBridge.assessPronunciation({
          reference_text: targetText,
          duration_ms: 2800,
        });
        setAssessResult(res);
      } catch (err) {
        showToast(`评测失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
      } finally {
        setAssessing(false);
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      recordStartRef.current = Date.now();
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setRecordedUrl(url);
        const duration = Math.max(800, Date.now() - recordStartRef.current);

        setAssessing(true);
        try {
          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = '';
          bytes.forEach((b) => (bin += String.fromCharCode(b)));
          const b64 = btoa(bin);
          const res = await PlatformBridge.assessPronunciation({
            reference_text: targetText,
            audio_base64: b64,
            duration_ms: duration,
          });
          setAssessResult(res);
          if (res.overall_score >= 85 && !masteredIds.includes(selectedPhoneme.id)) {
            toggleMastered(selectedPhoneme.id);
            showToast(`发音优秀（${res.overall_score}分）！已自动标记 ${selectedPhoneme.symbol} 为已掌握`);
          }
        } catch (err) {
          showToast(`评测失败：${err instanceof Error ? err.message : '请确认后端服务已启动'}`);
        } finally {
          setAssessing(false);
        }
      };
      mediaRecRef.current = rec;
      rec.start();
      setIsRecording(true);
    } catch {
      showToast('未获取到麦克风权限，请检查系统隐私设置后重试');
    }
  };

  /** A -> B 连续对比播报最小对立组（使用词典标准词音确保最小对立组准确无误） */
  const playPairAB = (leftWord: string, rightWord: string, key: string) => {
    if (pairTimerRef.current) window.clearTimeout(pairTimerRef.current);
    setPlayingPairBadge(`${key}:A`);
    speakPhoneticsWord(leftWord, accent, () => {
      pairTimerRef.current = window.setTimeout(() => {
        setPlayingPairBadge(`${key}:B`);
        speakPhoneticsWord(rightWord, accent, () => {
          setPlayingPairBadge(null);
        });
      }, 520);
    });
  };

  /** 连续对比播报两个易混音标的纯音标独立发音 */
  const playPurePairContrast = (leftId: string, rightId: string) => {
    const leftP = IPA_PHONEMES.find((p) => p.id === leftId);
    const rightP = IPA_PHONEMES.find((p) => p.id === rightId);
    if (!leftP || !rightP) return;
    if (pairTimerRef.current) window.clearTimeout(pairTimerRef.current);
    playPurePhoneme(leftP, accent, () => {
      pairTimerRef.current = window.setTimeout(() => {
        playPurePhoneme(rightP, accent);
      }, 450);
    });
  };

  /** 听音辨音标出题与判定 */
  const playQuizAudio = (q = quizQ) => {
    const targetWord = q.group.pairs[q.pairIndex][q.answerSide].word;
    speakPhoneticsWord(targetWord, accent);
  };

  const handleNextQuiz = (nextFilter = quizGroupFilter) => {
    const next = generateQuizQuestion(nextFilter);
    setQuizQ(next);
    setQuizSelected(null);
    window.setTimeout(() => playQuizAudio(next), 120);
  };

  const handleAnswerQuiz = (choice: 0 | 1) => {
    if (quizSelected !== null) return;
    setQuizSelected(choice);
    const isRight = choice === quizQ.answerSide;
    setQuizStats((prev) => ({
      total: prev.total + 1,
      correct: prev.correct + (isRight ? 1 : 0),
      streak: isRight ? prev.streak + 1 : 0,
    }));
  };

  /** 顺序播放某条发音规则里的纯音标（支持复合音如 X=/k/+/s/ 或 qu=/k/+/w/） */
  const playRuleVariantPhonemes = (variant: PronunciationVariant, variantIdx: number) => {
    stopWordBlending();
    if (variant.phonemeIds.length === 0) return;
    setPlayingRuleVariantIdx(variantIdx);
    const runId = ++blendingRunRef.current;
    const step = (i: number) => {
      if (blendingRunRef.current !== runId) return;
      if (i >= variant.phonemeIds.length) {
        setPlayingRuleVariantIdx(null);
        return;
      }
      const ph = IPA_BY_ID[variant.phonemeIds[i]];
      if (!ph) {
        step(i + 1);
        return;
      }
      playPurePhoneme(ph, accent, () => {
        if (blendingRunRef.current !== runId) return;
        blendingTimerRef.current = window.setTimeout(() => step(i + 1), 160);
      });
    };
    step(0);
  };

  /** 对比连播同一字母或组合的不同发音代表词（例如 oo：food /uː/ → book /ʊ/ → blood /ʌ/ → door /ɔː/） */
  const playAllRuleVariantsContrast = (variants: PronunciationVariant[]) => {
    stopWordBlending();
    const playable = variants
      .map((v, idx) => ({ idx, word: v.examples[0]?.word }))
      .filter((x): x is { idx: number; word: string } => Boolean(x.word));
    if (playable.length === 0) return;

    const runId = ++blendingRunRef.current;
    const step = (k: number) => {
      if (blendingRunRef.current !== runId) return;
      if (k >= playable.length) {
        setPlayingRuleVariantIdx(null);
        return;
      }
      setPlayingRuleVariantIdx(playable[k].idx);
      speakPhoneticsWord(playable[k].word, accent, () => {
        if (blendingRunRef.current !== runId) return;
        blendingTimerRef.current = window.setTimeout(() => step(k + 1), slowMode ? 520 : 380);
      });
    };
    step(0);
  };

  const filteredAzRules: LetterPronunciationRule[] = useMemo(() => {
    const q = phonicsQuery.trim().toLowerCase();
    if (!q) return AZ_LETTER_RULES;
    return AZ_LETTER_RULES.filter(
      (r) =>
        r.lower === q ||
        r.letter.toLowerCase() === q ||
        r.quickIpas.some((s) => s.toLowerCase().includes(q)) ||
        r.summaryZh.toLowerCase().includes(q) ||
        r.variants.some(
          (v) =>
            v.ipaDisplay.toLowerCase().includes(q) ||
            v.conditionZh.toLowerCase().includes(q) ||
            v.examples.some(
              (ex) => ex.word.toLowerCase().includes(q) || ex.zh.toLowerCase().includes(q),
            ),
        ),
    );
  }, [phonicsQuery]);

  const filteredComboRules: ComboPronunciationRule[] = useMemo(() => {
    const q = phonicsQuery.trim().toLowerCase();
    return COMBO_PRONUNCIATION_RULES.filter((r) => {
      if (!q && comboCategoryFilter !== 'all' && r.category !== comboCategoryFilter) return false;
      if (!q) return true;
      return (
        r.pattern.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.quickIpas.some((s) => s.toLowerCase().includes(q)) ||
        r.summaryZh.toLowerCase().includes(q) ||
        r.variants.some(
          (v) =>
            v.ipaDisplay.toLowerCase().includes(q) ||
            v.conditionZh.toLowerCase().includes(q) ||
            v.examples.some(
              (ex) => ex.word.toLowerCase().includes(q) || ex.zh.toLowerCase().includes(q),
            ),
        )
      );
    });
  }, [phonicsQuery, comboCategoryFilter]);

  const activeAzRule: LetterPronunciationRule = useMemo(
    () => AZ_LETTER_RULES.find((r) => r.letter === selectedAzLetter) ?? AZ_LETTER_RULES[0],
    [selectedAzLetter],
  );

  const activeComboRule: ComboPronunciationRule = useMemo(
    () =>
      COMBO_PRONUNCIATION_RULES.find((r) => r.id === selectedComboId) ??
      COMBO_PRONUNCIATION_RULES[0],
    [selectedComboId],
  );

  const handlePhonicsSearchChange = (val: string) => {
    setPhonicsQuery(val);
    const q = val.trim().toLowerCase();
    if (!q) return;
    // 若用户输入单字母（如 a / c / g），自动切到 26 字母规律并选中该字母
    if (/^[a-z]$/.test(q)) {
      setRulesMode('az');
      setSelectedAzLetter(q.toUpperCase());
      return;
    }
    // 优先匹配常见字母组合（如 oo / ea / th / book / ch）
    const exactCombo = COMBO_PRONUNCIATION_RULES.find(
      (r) =>
        r.id === q ||
        r.pattern.toLowerCase().includes(q) ||
        r.variants.some((v) => v.examples.some((ex) => ex.word.toLowerCase() === q)),
    );
    if (exactCombo) {
      setRulesMode('combos');
      setComboCategoryFilter('all');
      setSelectedComboId(exactCombo.id);
      return;
    }
    const matchingAz = AZ_LETTER_RULES.find((r) =>
      r.variants.some((v) => v.examples.some((ex) => ex.word.toLowerCase() === q)),
    );
    if (matchingAz) {
      setRulesMode('az');
      setSelectedAzLetter(matchingAz.letter);
    }
  };

  const masteredPct = Math.round((masteredIds.length / IPA_PHONEMES.length) * 100);
  const confusableTarget = selectedPhoneme.confusableWithId
    ? IPA_PHONEMES.find((p) => p.id === selectedPhoneme.confusableWithId)
    : null;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* 顶部音标学习总控横幅 */}
      <section className="rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-600 via-indigo-600 to-teal-600 p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-semibold">
              <Sparkles className="h-3.5 w-3.5" />
              <span>48 国际音标系统课 · 单词逐音标拆解拼读 · 口型舌位 · 最小对立组辨音 · 自然拼读</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight">英语音标与正音专项实验室</h1>
            <p className="text-xs text-indigo-100">
              从 48 个核心音素打通「看得懂音标 → 听得出区别 → 读得准单词 → 拼得出长词」全链路。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* 掌握进度条 */}
            <div className="rounded-xl bg-white/15 px-3.5 py-2 backdrop-blur">
              <div className="flex items-center justify-between gap-4 text-[11px]">
                <span className="font-semibold">音标掌握度</span>
                <span className="font-bold">
                  {masteredIds.length} / {IPA_PHONEMES.length} ({masteredPct}%)
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-36 overflow-hidden rounded-full bg-white/25">
                <div
                  className="h-full rounded-full bg-amber-300 transition-all duration-300"
                  style={{ width: `${masteredPct}%` }}
                />
              </div>
            </div>

            {/* 全局美音/英音 + 慢速 + 词汇发音精准模式开关 */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white/15 p-1 text-xs font-semibold backdrop-blur">
              {(['US', 'UK'] as const).map((acc) => (
                <button
                  key={acc}
                  onClick={() => {
                    stopWordBlending();
                    setAccent(acc);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 transition ${
                    accent === acc ? 'bg-white text-indigo-700 shadow-xs' : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  {acc === 'US' ? '美音 (GA)' : '英音 (RP)'}
                </button>
              ))}
              <button
                onClick={() => setSlowMode((v) => !v)}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  slowMode ? 'bg-amber-300 text-slate-900' : 'text-white/90 hover:bg-white/10'
                }`}
                title="开启 0.72x 慢速清晰示范"
              >
                {slowMode ? '0.72x 慢速' : '1.0x 常速'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 音标双路多音源热切换控制台（纯音标 6 源 + 示范词 6 源 + 实时发声状态） */}
      <section className="rounded-2xl border border-indigo-200/80 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-900">
              <Sliders className="h-4 w-4 text-indigo-600" />
              <span>音标音源切换：</span>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-600">纯音标音源</span>
              <select
                value={ipaProvider}
                disabled={switchingSource}
                onChange={(e) => handleChangeIpaProvider(e.target.value as IpaProviderId)}
                className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-2.5 py-1.5 text-xs font-semibold text-indigo-950 outline-none focus:border-indigo-500 disabled:opacity-60"
                title={
                  ipaProviderOptions.find((o) => o.id === ipaProvider)?.description ||
                  '切换 48 个纯音标的独立发声音源'
                }
              >
                {ipaProviderOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                    {!opt.configured ? '（未配 Key）' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-600">示范词音源</span>
              <select
                value={ipaWordProvider}
                disabled={switchingSource}
                onChange={(e) => handleChangeIpaWordProvider(e.target.value as TtsProviderId)}
                className="rounded-xl border border-teal-200 bg-teal-50/50 px-2.5 py-1.5 text-xs font-semibold text-teal-950 outline-none focus:border-teal-500 disabled:opacity-60"
                title="切换示范单词、最小对立组与听音辨音标测验的发声音源"
              >
                {wordProviderOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                    {!opt.configured ? '（未配 Key）' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* 实时发声来源诊断徽标 */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {lastAudioMeta ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${
                  lastAudioMeta.fallback_from
                    ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                    : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                }`}
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>
                  实际发声 [{lastAudioMeta.label} · {lastAudioMeta.accent}]：
                  {lastAudioMeta.kind === 'ipa'
                    ? formatIpaProviderLabel(lastAudioMeta.provider_used)
                    : formatTtsProviderLabel(lastAudioMeta.provider_used)}
                </span>
                <span className="rounded bg-white/80 px-1.5 py-0.2 font-mono text-[10px]">
                  {lastAudioMeta.cache_status}
                </span>
                {lastAudioMeta.fallback_from && (
                  <span className="text-amber-700">
                    （由{' '}
                    {lastAudioMeta.kind === 'ipa'
                      ? formatIpaProviderLabel(lastAudioMeta.fallback_from)
                      : formatTtsProviderLabel(lastAudioMeta.fallback_from)}{' '}
                    回退
                    {lastAudioMeta.fallback_reason ? `：${lastAudioMeta.fallback_reason}` : ''}）
                  </span>
                )}
              </span>
            ) : (
              <span className="text-slate-400">
                当前纯音标：{ipaProviderOptions.find((o) => o.id === ipaProvider)?.description}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 口语评测联动：若检测到薄弱音标，顶部直达专项修复 */}
      {weakPhonemeEntries.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span className="font-bold">口语薄弱音标联动提醒：</span>
            <span>你最近在口语评测中以下音素得分偏低，建议优先攻克：</span>
            {weakPhonemeEntries.slice(0, 6).map(({ phoneme, count }) => (
              <button
                key={phoneme.id}
                onClick={() => {
                  setSubTab('chart');
                  handleSelectPhoneme(phoneme, true);
                }}
                className="rounded-full bg-white px-2.5 py-0.5 font-mono font-bold text-amber-800 shadow-2xs ring-1 ring-amber-200 hover:bg-amber-100"
              >
                {phoneme.symbol} ×{count}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 五大功能子页签 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
          {(
            [
              ['chart', '48 音标总表与口型精讲', Grid2x2],
              ['phonics', '字母 A-Z 与组合发音 (58 规律)', BookOpen],
              ['words', `单词逐音标拼读 (${COMMON_WORD_BREAKDOWNS.length} 词)`, Layers],
              ['pairs', '易混音标对比 (12 组)', GitCompareArrows],
              ['quiz', '听音辨音标测验', Ear],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => {
                stopWordBlending();
                setPlayingRuleVariantIdx(null);
                setSubTab(id);
                if (id === 'quiz') {
                  window.setTimeout(() => playQuizAudio(quizQ), 150);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                subTab === id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {subTab === 'chart' && (
          <div className="flex items-center gap-1.5 text-xs">
            {(
              [
                ['all', '全部 48 音标'],
                ['hard', '高频易错重点 (12)'],
                ['unmastered', `未掌握 (${IPA_PHONEMES.length - masteredIds.length})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setChartFilter(k)}
                className={`rounded-xl border px-3 py-1.5 font-semibold transition ${
                  chartFilter === k
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ==================== 子页签 1：48 音标总表 + 右侧发音精讲台 ==================== */}
      {subTab === 'chart' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 左侧：按 6 大类分组的 48 音标互动矩阵 */}
          <div className="space-y-4 lg:col-span-7">
            {CATEGORY_ORDER.map((cat) => {
              const meta = PHONEME_CATEGORY_META[cat];
              const list = IPA_PHONEMES.filter((p) => {
                if (p.category !== cat) return false;
                if (chartFilter === 'hard') return p.difficulty === 3;
                if (chartFilter === 'unmastered') return !masteredIds.includes(p.id);
                return true;
              });
              if (list.length === 0) return null;

              return (
                <section
                  key={cat}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${meta.badgeCls}`}>
                        {meta.label}
                      </span>
                      <span className="text-[11px] text-slate-500">{meta.desc}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6">
                    {list.map((p) => {
                      const active = p.id === selectedPhoneme.id;
                      const isMastered = masteredIds.includes(p.id);
                      const hasCustomAudio = customIpaRecords.some((r) => r.phoneme_id === p.id);
                      const sample = p.examples[0]?.word || '';
                      return (
                        <button
                          key={p.id}
                          onClick={() => handleSelectPhoneme(p, true)}
                          className={`group relative flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-200'
                              : isMastered
                                ? 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-400'
                                : 'border-slate-200 bg-slate-50/50 hover:border-indigo-300 hover:bg-white'
                          }`}
                        >
                          {p.difficulty === 3 && (
                            <span
                              className="absolute top-1 left-1.5 text-[9px] font-bold text-amber-600"
                              title="中国学习者高频易错重难点"
                            >
                              ★
                            </span>
                          )}
                          {hasCustomAudio && (
                            <span
                              className="absolute bottom-1 right-1.5 h-1.5 w-1.5 rounded-full bg-violet-500"
                              title="已上传自定义/名师录音"
                            />
                          )}
                          {isMastered && (
                            <CheckCircle2 className="absolute top-1 right-1 h-3.5 w-3.5 text-emerald-600" />
                          )}
                          <span
                            className={`font-mono text-lg font-extrabold ${
                              active ? 'text-indigo-700' : 'text-slate-900'
                            }`}
                          >
                            {p.symbol}
                          </span>
                          <span className="mt-0.5 text-[11px] font-medium text-slate-500 group-hover:text-indigo-600">
                            {sample}
                          </span>
                          {p.usVariant && accent === 'US' && (
                            <span className="mt-0.5 rounded bg-indigo-100/70 px-1 text-[9px] font-mono text-indigo-700">
                              美 {p.usVariant}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          {/* 右侧：当前选中音标深度口型精讲 + 示范词 + 跟读自测 */}
          <aside className="lg:col-span-5">
            <div className="sticky top-4 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              {/* 音标头部 + 独立纯音标发音按钮组 */}
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-3xl font-black text-indigo-700">
                        {selectedPhoneme.symbol}
                      </span>
                      {selectedPhoneme.usVariant && (
                        <span className="rounded-lg bg-indigo-50 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                          美式常用 {selectedPhoneme.usVariant}
                        </span>
                      )}
                      {selectedPhoneme.difficulty === 3 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          ★ 易错重难点
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-800">
                      {selectedPhoneme.nameZh}
                    </div>
                  </div>

                  <button
                    onClick={() => toggleMastered(selectedPhoneme.id)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      masteredIds.includes(selectedPhoneme.id)
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {masteredIds.includes(selectedPhoneme.id) ? '已掌握' : '标记已掌握'}
                  </button>
                </div>

                {/* 纯音标独立真人发音控制栏（离线内置语音学者录音） */}
                <div className="flex flex-wrap items-center gap-2">
                  {selectedPhoneme.usAudioFile ? (
                    <>
                      <button
                        onClick={() => playPurePhoneme(selectedPhoneme, 'US')}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white shadow-xs transition ${
                          playingPureId === selectedPhoneme.id && accent === 'US'
                            ? 'bg-indigo-700 ring-2 ring-indigo-300'
                            : 'bg-indigo-600 hover:bg-indigo-700'
                        }`}
                      >
                        <Volume2 className="h-4 w-4" />
                        纯音标发音 · 美 ({selectedPhoneme.usVariant || selectedPhoneme.symbol})
                      </button>
                      <button
                        onClick={() => playPurePhoneme(selectedPhoneme, 'UK')}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white shadow-xs transition ${
                          playingPureId === selectedPhoneme.id && accent === 'UK'
                            ? 'bg-teal-700 ring-2 ring-teal-300'
                            : 'bg-teal-600 hover:bg-teal-700'
                        }`}
                      >
                        <Volume2 className="h-4 w-4" />
                        纯音标发音 · 英 ({selectedPhoneme.symbol})
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => playPurePhoneme(selectedPhoneme)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition ${
                        playingPureId === selectedPhoneme.id
                          ? 'bg-indigo-700 ring-2 ring-indigo-300'
                          : 'bg-indigo-600 hover:bg-indigo-700'
                      }`}
                    >
                      <Volume2 className="h-4 w-4" />
                      纯音标独立发音 {selectedPhoneme.symbol}
                    </button>
                  )}

                  <button
                    onClick={() => playPhonemeThenExample(selectedPhoneme)}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                    title="先播放纯音标独立发音，再播放第一个示范词"
                  >
                    <Play className="h-3.5 w-3.5" />
                    音标 → 例词连读
                  </button>
                </div>

                {/* 自定义 / 名师音标录音替换栏 */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px]">
                  <div className="text-slate-600">
                    {selectedCustomRecord ? (
                      <span className="font-semibold text-indigo-700">
                        已上传自定义录音（{selectedCustomRecord.accent} ·{' '}
                        {Math.max(1, Math.round(selectedCustomRecord.size_bytes / 1024))} KB）
                      </span>
                    ) : (
                      <span>支持上传教研/外教标准单音录音覆盖本音标（.mp3 / .wav / .ogg）</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-50 ${
                        uploadingCustom ? 'pointer-events-none opacity-60' : ''
                      }`}
                    >
                      <Upload className="h-3 w-3" />
                      {uploadingCustom ? '上传中...' : `上传本音标录音 (${accent})`}
                      <input
                        type="file"
                        accept=".mp3,.wav,.ogg,.m4a,audio/*"
                        onChange={handleUploadCustomIpa}
                        className="hidden"
                      />
                    </label>
                    {selectedCustomRecord && (
                      <button
                        onClick={() => handleDeleteCustomIpa(selectedCustomRecord)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 font-semibold text-rose-600 hover:bg-rose-50"
                        title="删除自定义录音并恢复默认内置纯单音"
                      >
                        <Trash2 className="h-3 w-3" />
                        恢复默认
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 交互式口腔舌位与声带示意 SVG */}
              <MouthArticulationDiagram
                visual={selectedPhoneme.mouthVisual}
                symbol={selectedPhoneme.symbol}
              />

              {/* 发音要领 + 常见误区 */}
              <div className="space-y-2 text-xs leading-relaxed">
                <div className="rounded-xl bg-slate-50 p-3 text-slate-700">
                  <div className="mb-0.5 font-bold text-slate-900">发音要领（口型 / 舌位）：</div>
                  {selectedPhoneme.mouthGuideZh}
                </div>
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-amber-950">
                  <div className="mb-0.5 font-bold text-amber-800">中国学习者高频避坑：</div>
                  {selectedPhoneme.commonMistakeZh}
                </div>
              </div>

              {/* 自然拼读字母组合规律 */}
              <div>
                <div className="mb-1.5 text-xs font-bold text-slate-700">
                  自然拼读常见字母组合（见词能读）：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedPhoneme.spellingPatterns.map((pat, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-2.5 py-1 text-[11px] font-semibold text-indigo-800"
                    >
                      {pat}
                    </span>
                  ))}
                </div>
              </div>

              {/* 易混音素快速跳转 */}
              {confusableTarget && (
                <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs">
                  <span className="text-teal-900">
                    最易混淆音标：<strong className="font-mono">{confusableTarget.symbol}</strong>（{confusableTarget.nameZh}）
                  </span>
                  <button
                    onClick={() => handleSelectPhoneme(confusableTarget, true)}
                    className="rounded-lg bg-white px-2.5 py-1 font-semibold text-teal-700 shadow-2xs hover:bg-teal-100"
                  >
                    切换对比 →
                  </button>
                </div>
              )}

              {/* 4 个典型示范词 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">精选示范词（标蓝为发声字母）：</span>
                  <button
                    onClick={() => playAllExamplesSequentially(selectedPhoneme)}
                    className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    顺序连读全部 4 词
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {selectedPhoneme.examples.map((ex) => (
                    <div
                      key={ex.word}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 transition hover:border-indigo-300 hover:bg-white"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900">
                          <HighlightedWord word={ex.word} highlight={ex.highlight} />
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {accent === 'UK' ? ex.ipaUk : ex.ipaUs} · {ex.zh}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          onClick={() => speakPhoneticsWord(ex.word, 'US')}
                          className="rounded-lg bg-indigo-50 px-1.5 py-1 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                          title="标准美音"
                        >
                          美
                        </button>
                        <button
                          onClick={() => speakPhoneticsWord(ex.word, 'UK')}
                          className="rounded-lg bg-teal-50 px-1.5 py-1 text-[10px] font-bold text-teal-700 hover:bg-teal-100"
                          title="标准英音"
                        >
                          英
                        </button>
                        <button
                          onClick={() =>
                            handleSaveExampleWord(ex.word, ex.ipaUs, ex.ipaUk, ex.zh)
                          }
                          className="rounded-lg p-1 text-slate-400 hover:bg-teal-50 hover:text-teal-700"
                          title="加入默认单词本"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 音标强化例句 + 即时跟读打分 */}
              <div className="space-y-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-950">音标强化绕口例句跟读</span>
                  <button
                    onClick={() =>
                      PlatformBridge.speakEnglish(
                        selectedPhoneme.practiceSentence,
                        speakRate,
                        accent,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 shadow-2xs hover:bg-indigo-100"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    听示范 ({accent})
                  </button>
                </div>
                <p className="text-xs font-medium leading-relaxed text-slate-800">
                  {selectedPhoneme.practiceSentence}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleToggleMiniRecord}
                    disabled={assessing}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white transition ${
                      isRecording
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    {isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    {assessing
                      ? '正在评分...'
                      : isRecording
                        ? '停止录音并打分'
                        : '按此录音跟读打分'}
                  </button>

                  {recordedUrl && (
                    <button
                      onClick={() => {
                        const a = new Audio(recordedUrl);
                        a.play();
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      回放我的声音
                    </button>
                  )}

                  <button
                    onClick={() => jumpToShadowing(selectedPhoneme.practiceSentence)}
                    className="ml-auto text-[11px] font-semibold text-indigo-700 hover:underline"
                  >
                    送去「口语实战」精练 →
                  </button>
                </div>

                {assessResult && (
                  <div className="rounded-xl bg-white p-3 text-xs space-y-1.5 border border-indigo-100">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">
                        综合得分：
                        <span
                          className={
                            assessResult.overall_score >= 85
                              ? 'text-emerald-600'
                              : assessResult.overall_score >= 70
                                ? 'text-amber-600'
                                : 'text-rose-600'
                          }
                        >
                          {assessResult.overall_score} 分
                        </span>
                      </span>
                      <span className="text-[11px] text-slate-500">
                        准确度 {assessResult.accuracy_score} · 流利度 {assessResult.fluency_score}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">{assessResult.feedback_zh}</p>
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== 子页签 2：常见单词逐音标拆解拼读实验室 ==================== */}
      {subTab === 'words' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 左侧：60 个高频常见词 + 任意单词在线拆解检索 */}
          <div className="space-y-3 lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
              {/* 搜索框 + 任意词在线拆解按钮 */}
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={wordSearch}
                    onChange={(e) => setWordSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleLookupCustomBreakdownWord();
                    }}
                    placeholder="搜词或输入任意英文单词拆解音标..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs outline-none focus:border-indigo-500 focus:bg-white"
                  />
                </div>
                <button
                  onClick={handleLookupCustomBreakdownWord}
                  disabled={lookingUpCustomWord || !wordSearch.trim()}
                  className="shrink-0 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  title="在线查询该单词的国际音标并拆成可点击的单音胶囊"
                >
                  {lookingUpCustomWord ? '拆解中...' : '在线拆解'}
                </button>
              </div>

              {/* 分类筛选 */}
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <button
                  onClick={() => setWordCategory('all')}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    wordCategory === 'all'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                  }`}
                >
                  全部 ({allBreakdownWords.length})
                </button>
                {(
                  Object.keys(WORD_BREAKDOWN_CATEGORY_META) as WordBreakdownCategory[]
                ).map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setWordCategory(cat)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      wordCategory === cat
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                    }`}
                  >
                    {WORD_BREAKDOWN_CATEGORY_META[cat].label}
                  </button>
                ))}
              </div>

              {/* 单词列表 */}
              <div className="max-h-[540px] space-y-1.5 overflow-y-auto pr-1">
                {filteredBreakdownWords.map((item) => {
                  const isActive = item.word.toLowerCase() === activeWordItem.word.toLowerCase();
                  const shownIpa = accent === 'UK' ? item.ipaUk : item.ipaUs;
                  return (
                    <button
                      key={item.word}
                      onClick={() => handleSelectBreakdownWord(item)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                        isActive
                          ? 'border-indigo-500 bg-indigo-50/80 ring-2 ring-indigo-100'
                          : 'border-slate-200/80 bg-slate-50/40 hover:border-indigo-300 hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-sm font-bold ${
                              isActive ? 'text-indigo-800' : 'text-slate-900'
                            }`}
                          >
                            {item.word}
                          </span>
                          <span className="truncate font-mono text-xs text-slate-500">
                            {shownIpa}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">{item.zh}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.isCustomLookup ? (
                          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                            在线拆解
                          </span>
                        ) : item.level === '易错精讲' ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            易错
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
                {filteredBreakdownWords.length === 0 && (
                  <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                    内置 60 词中未匹配到「{wordSearch}」，点击上方
                    <strong className="mx-1 text-indigo-700">在线拆解</strong>
                    即可立即查询并拆解该词的音标发音！
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 右侧：单词逐音标拆解拼读台 */}
          <div className="lg:col-span-7">
            <div className="sticky top-4 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              {/* 单词头信息 + 整词美/英发音 + 收藏 */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-3xl font-black tracking-tight text-slate-900">
                      {activeWordItem.word}
                    </h2>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                      {activeWordItem.zh}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      {activeWordSyllables.length} 个音节 ·{' '}
                      {activeWordSyllables.reduce((sum, s) => sum + s.tokens.length, 0)} 个音素
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <button
                      onClick={() => {
                        stopWordBlending();
                        speakPhoneticsWord(activeWordItem.word, 'US');
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono font-semibold transition ${
                        accent === 'US'
                          ? 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-300'
                          : 'bg-slate-100 text-slate-600 hover:bg-indigo-50'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      美 {activeWordItem.ipaUs}
                    </button>
                    <button
                      onClick={() => {
                        stopWordBlending();
                        speakPhoneticsWord(activeWordItem.word, 'UK');
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono font-semibold transition ${
                        accent === 'UK'
                          ? 'bg-teal-100 text-teal-800 ring-1 ring-teal-300'
                          : 'bg-slate-100 text-slate-600 hover:bg-teal-50'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      英 {activeWordItem.ipaUk}
                    </button>
                  </div>
                </div>

                <button
                  onClick={() =>
                    handleSaveExampleWord(
                      activeWordItem.word,
                      activeWordItem.ipaUs,
                      activeWordItem.ipaUk,
                      activeWordItem.zh,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <BookmarkPlus className="h-4 w-4" />
                  收入单词本
                </button>
              </div>

              {/* 一键逐音标拼读控制栏 */}
              <div className="flex flex-wrap items-center gap-2">
                {blendingPhase ? (
                  <button
                    onClick={stopWordBlending}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    停止拼读
                  </button>
                ) : (
                  <button
                    onClick={() => startWordBlending(activeWordItem, 'blend')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    逐音标拼读 → 整词连读 ({accent})
                  </button>
                )}

                <button
                  onClick={() => startWordBlending(activeWordItem, 'phonemes_only')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <Volume2 className="h-4 w-4" />
                  仅逐个音标慢读
                </button>

                <button
                  onClick={() => {
                    stopWordBlending();
                    speakPhoneticsWord(activeWordItem.word, accent);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Volume2 className="h-4 w-4" />
                  直接听整词
                </button>

                {blendingPhase?.activeTokenIndex === 'whole' && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 animate-pulse">
                    <Sparkles className="h-3.5 w-3.5" />
                    正在拼合整词：{activeWordItem.word}
                  </span>
                )}
              </div>

              {/* 核心互动区：按音节分组的逐个可点击音标胶囊 */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800">
                    点击任意音标胶囊即可单听该音素发音（当前纯音标源：{formatIpaProviderLabel(ipaProvider)}）：
                  </span>
                </div>

                <div className="flex flex-wrap items-stretch gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  {(() => {
                    let runningFlatIdx = 0;
                    return activeWordSyllables.map((sylItem, sIdx) => (
                      <div key={sIdx} className="flex items-center gap-2.5">
                        <div
                          className={`rounded-2xl border p-3 transition ${
                            sylItem.stress === 'primary'
                              ? 'border-indigo-300 bg-white shadow-xs'
                              : 'border-slate-200/90 bg-white/80'
                          }`}
                        >
                          {/* 音节拼写与重音标记 */}
                          <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold tracking-wide text-slate-800">
                              {sylItem.stress === 'primary' && (
                                <span className="mr-0.5 font-mono text-indigo-600">ˈ</span>
                              )}
                              {sylItem.stress === 'secondary' && (
                                <span className="mr-0.5 font-mono text-teal-600">ˌ</span>
                              )}
                              {sylItem.letters}
                            </span>
                            {sylItem.stress === 'primary' ? (
                              <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700">
                                重读
                              </span>
                            ) : sylItem.stress === 'secondary' ? (
                              <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[9px] font-bold text-teal-700">
                                次重读
                              </span>
                            ) : (
                              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-500">
                                轻读
                              </span>
                            )}
                          </div>

                          {/* 音节内的逐个音标胶囊 */}
                          <div className="flex flex-wrap items-center gap-2">
                            {sylItem.tokens.map((tok, tIdx) => {
                              const myFlatIdx = runningFlatIdx++;
                              const ph = IPA_BY_ID[tok.phonemeId];
                              const catStyle = ph
                                ? TOKEN_CATEGORY_STYLE[ph.category]
                                : TOKEN_CATEGORY_STYLE.short_vowel;
                              const isSounding = blendingPhase?.activeTokenIndex === myFlatIdx;
                              const isInspected = inspectedTokenPhonemeId === tok.phonemeId;

                              return (
                                <button
                                  key={`${sIdx}-${tIdx}`}
                                  onClick={() =>
                                    handlePlaySingleBreakdownToken(tok.phonemeId, myFlatIdx)
                                  }
                                  className={`group flex min-w-[58px] flex-col items-center rounded-xl border px-3 py-2 transition ${
                                    isSounding
                                      ? 'scale-105 border-indigo-600 bg-indigo-600 text-white shadow-md ring-4 ring-indigo-200'
                                      : isInspected
                                        ? `${catStyle.idle} ring-2 ring-indigo-300`
                                        : catStyle.idle
                                  }`}
                                  title={
                                    ph
                                      ? `点击播放纯音标 /${tok.display}/（${ph.nameZh}）`
                                      : `点击播放 /${tok.display}/`
                                  }
                                >
                                  {tok.letters && (
                                    <span
                                      className={`text-[10px] font-bold ${
                                        isSounding ? 'text-indigo-100' : 'text-slate-500'
                                      }`}
                                    >
                                      {tok.letters}
                                    </span>
                                  )}
                                  <span className="font-mono text-xl font-black leading-tight">
                                    /{tok.display}/
                                  </span>
                                  <span
                                    className={`mt-0.5 text-[9px] font-semibold ${
                                      isSounding ? 'text-indigo-100' : 'opacity-75'
                                    }`}
                                  >
                                    {catStyle.tag}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {sIdx < activeWordSyllables.length - 1 && (
                          <span className="font-mono text-lg font-black text-slate-300">·</span>
                        )}
                      </div>
                    ));
                  })()}
                </div>
              </div>

              {/* 单词专属发音避坑提示 */}
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 text-xs leading-relaxed text-amber-950">
                <div className="mb-1 font-bold text-amber-800">单词拼读要点与避坑提示：</div>
                {activeWordItem.tipZh}
              </div>

              {/* 当前点击音标的即时口型速览 + 一键直达完整口腔动画 */}
              {inspectedPhonemeObj && (
                <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-indigo-600 px-2.5 py-0.5 font-mono text-base font-black text-white">
                        {inspectedPhonemeObj.symbol}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        {inspectedPhonemeObj.nameZh}
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-100">
                        {PLACE_LABEL[inspectedPhonemeObj.mouthVisual.place]} ·{' '}
                        {inspectedPhonemeObj.mouthVisual.voiced ? '声带振动' : '声带不振'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => playPurePhoneme(inspectedPhonemeObj, accent)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 shadow-2xs hover:bg-indigo-100"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        再听纯单音
                      </button>
                      <button
                        onClick={() => {
                          stopWordBlending();
                          setSubTab('chart');
                          handleSelectPhoneme(inspectedPhonemeObj, true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        看完整口腔图
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-700">
                    <strong>口型要领：</strong>
                    {inspectedPhonemeObj.mouthGuideZh}
                  </p>
                  <p className="text-[11px] leading-relaxed text-amber-800">
                    <strong>易错提醒：</strong>
                    {inspectedPhonemeObj.commonMistakeZh}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 子页签 3：易混音标对比训练 (Minimal Pairs) ==================== */}
      {subTab === 'pairs' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            <div className="text-xs font-bold text-slate-500 px-1">
              中国学习者最易混淆的 12 组最小对立音素：
            </div>
            <div className="space-y-2">
              {MINIMAL_PAIR_GROUPS.map((g) => {
                const active = g.id === activePairGroup.id;
                return (
                  <button
                    key={g.id}
                    onClick={() => setActivePairGroupId(g.id)}
                    className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold">{g.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {g.pairs[0][0].word} / {g.pairs[0][1].word} · {g.pairs[1][0].word} /{' '}
                        {g.pairs[1][1].word}
                      </div>
                    </div>
                    <span className="rounded-lg bg-white px-2 py-1 font-mono text-[11px] font-bold text-indigo-700 shadow-2xs">
                      {g.leftSymbol} vs {g.rightSymbol}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-4 lg:col-span-8">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">{activePairGroup.title}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {activePairGroup.tipZh}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() =>
                      playPurePairContrast(activePairGroup.leftId, activePairGroup.rightId)
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    对比纯音标 {activePairGroup.leftSymbol} → {activePairGroup.rightSymbol}
                  </button>
                  {[
                    { id: activePairGroup.leftId, sym: activePairGroup.leftSymbol },
                    { id: activePairGroup.rightId, sym: activePairGroup.rightSymbol },
                  ].map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        const target = IPA_PHONEMES.find((p) => p.id === item.id);
                        if (target) {
                          setSubTab('chart');
                          handleSelectPhoneme(target, true);
                        }
                      }}
                      className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-mono text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                    >
                      查看 {item.sym} 口型
                    </button>
                  ))}
                </div>
              </div>

              {/* 4 组词对 A/B 实时连播 */}
              <div className="space-y-2.5">
                {activePairGroup.pairs.map(([left, right], idx) => {
                  const key = `${activePairGroup.id}-${idx}`;
                  const leftActive = playingPairBadge === `${key}:A`;
                  const rightActive = playingPairBadge === `${key}:B`;
                  return (
                    <div
                      key={key}
                      className="grid grid-cols-1 items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-11"
                    >
                      <button
                        onClick={() => speakPhoneticsWord(left.word, accent)}
                        className={`sm:col-span-4 flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                          leftActive
                            ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                            : 'border-slate-200 bg-white text-slate-900 hover:border-indigo-400'
                        }`}
                      >
                        <div>
                          <div className="text-base font-extrabold">{left.word}</div>
                          <div
                            className={`font-mono text-xs ${
                              leftActive ? 'text-indigo-100' : 'text-slate-500'
                            }`}
                          >
                            {accent === 'UK' ? left.ipaUk : left.ipaUs} · {left.zh}
                          </div>
                        </div>
                        <Volume2 className="h-4 w-4 shrink-0" />
                      </button>

                      <div className="sm:col-span-3 flex justify-center">
                        <button
                          onClick={() => playPairAB(left.word, right.word, key)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-600 transition"
                        >
                          <GitCompareArrows className="h-3.5 w-3.5" />
                          A → B 连播对比
                        </button>
                      </div>

                      <button
                        onClick={() => speakPhoneticsWord(right.word, accent)}
                        className={`sm:col-span-4 flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                          rightActive
                            ? 'border-teal-500 bg-teal-600 text-white shadow-sm'
                            : 'border-slate-200 bg-white text-slate-900 hover:border-teal-400'
                        }`}
                      >
                        <div>
                          <div className="text-base font-extrabold">{right.word}</div>
                          <div
                            className={`font-mono text-xs ${
                              rightActive ? 'text-teal-100' : 'text-slate-500'
                            }`}
                          >
                            {accent === 'UK' ? right.ipaUk : right.ipaUs} · {right.zh}
                          </div>
                        </div>
                        <Volume2 className="h-4 w-4 shrink-0" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* 整组综合绕口句 */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-4">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-teal-900">综合对比绕口句：</div>
                  <div className="text-sm font-semibold text-slate-800">
                    {activePairGroup.drillSentence}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      PlatformBridge.speakEnglish(activePairGroup.drillSentence, speakRate, accent)
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-teal-800 shadow-2xs hover:bg-teal-100"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    听对比句
                  </button>
                  <button
                    onClick={() => jumpToShadowing(activePairGroup.drillSentence)}
                    className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    送去口语跟读打分
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 子页签 3：听音辨音标实战测验 ==================== */}
      {subTab === 'quiz' && (
        <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Ear className="h-5 w-5 text-indigo-600" />
                盲听辨音标实战（磨耳朵专用）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                只听声音不看拼写，在两个极易混淆的音标单词中选出刚才听到的那一个。
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 font-bold text-amber-800">
                <Award className="h-3.5 w-3.5" />
                连对 {quizStats.streak}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-600">
                正确率{' '}
                {quizStats.total > 0
                  ? `${Math.round((quizStats.correct / quizStats.total) * 100)}%`
                  : '—'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2 text-xs">
            <span className="font-semibold text-slate-600">专项出题范围：</span>
            <select
              value={quizGroupFilter}
              onChange={(e) => {
                setQuizGroupFilter(e.target.value);
                handleNextQuiz(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-800"
            >
              <option value="all">随机抽取全部 12 组易混音标</option>
              {MINIMAL_PAIR_GROUPS.map((g) => (
                <option key={g.id} value={g.id}>
                  专项练习：{g.title}
                </option>
              ))}
            </select>
          </div>

          <div className="py-4 text-center space-y-4">
            <div className="text-xs font-bold text-indigo-700">
              本题聚焦：{quizQ.group.title}
            </div>
            <button
              onClick={() => playQuizAudio(quizQ)}
              className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-8 py-4 text-base font-bold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <Volume2 className="h-5 w-5" />
              点击播放题目读音 ({accent === 'UK' ? '英音' : '美音'})
            </button>

            <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
              {([0, 1] as const).map((side) => {
                const candidate = quizQ.group.pairs[quizQ.pairIndex][side];
                const sym = side === 0 ? quizQ.group.leftSymbol : quizQ.group.rightSymbol;
                const answered = quizSelected !== null;
                const isAnswer = side === quizQ.answerSide;
                const isPicked = side === quizSelected;

                let cls =
                  'border-slate-200 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/50';
                if (answered && isAnswer) {
                  cls = 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200';
                } else if (answered && isPicked && !isAnswer) {
                  cls = 'border-rose-400 bg-rose-50 ring-2 ring-rose-200';
                }

                return (
                  <button
                    key={side}
                    onClick={() => handleAnswerQuiz(side)}
                    className={`rounded-2xl border p-5 text-center transition ${cls}`}
                  >
                    <div className="font-mono text-2xl font-black text-indigo-700">{sym}</div>
                    <div className="mt-1.5 text-lg font-extrabold text-slate-900">
                      {candidate.word}
                    </div>
                    <div className="mt-0.5 font-mono text-xs text-slate-500">
                      {accent === 'UK' ? candidate.ipaUk : candidate.ipaUs} · {candidate.zh}
                    </div>
                  </button>
                );
              })}
            </div>

            {quizSelected !== null && (
              <div className="space-y-3 rounded-2xl bg-slate-50 p-4 text-left text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`font-bold ${
                      quizSelected === quizQ.answerSide ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {quizSelected === quizQ.answerSide
                      ? '回答正确！耳朵已经精准捕捉到音素差别！'
                      : `差一点！正确答案是 "${quizQ.group.pairs[quizQ.pairIndex][quizQ.answerSide].word}"（${
                          quizQ.answerSide === 0
                            ? quizQ.group.leftSymbol
                            : quizQ.group.rightSymbol
                        }）`}
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() =>
                        playPairAB(
                          quizQ.group.pairs[quizQ.pairIndex][0].word,
                          quizQ.group.pairs[quizQ.pairIndex][1].word,
                          'quiz-replay',
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-indigo-50"
                    >
                      <GitCompareArrows className="h-3.5 w-3.5" />
                      A/B 对比重听
                    </button>
                    <button
                      onClick={() => handleNextQuiz()}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-1 font-semibold text-white hover:bg-indigo-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      下一题
                    </button>
                  </div>
                </div>
                <p className="text-slate-600">{quizQ.group.tipZh}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 子页签：26 字母 A–Z 与 32 组常见字母组合发音规律 ==================== */}
      {subTab === 'phonics' && (
        <div className="space-y-4">
          {/* 顶部模式切换 + 智能直达检索栏 */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* 两大核心规律模式 */}
              <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold">
                <button
                  onClick={() => {
                    stopWordBlending();
                    setPlayingRuleVariantIdx(null);
                    setRulesMode('combos');
                  }}
                  className={`rounded-lg px-3.5 py-1.5 transition ${
                    rulesMode === 'combos'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  常见字母组合发音 ({filteredComboRules.length})
                </button>
                <button
                  onClick={() => {
                    stopWordBlending();
                    setPlayingRuleVariantIdx(null);
                    setRulesMode('az');
                  }}
                  className={`rounded-lg px-3.5 py-1.5 transition ${
                    rulesMode === 'az'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  26 个字母 A–Z 发音 ({filteredAzRules.length})
                </button>
              </div>

              {/* 搜索字母、组合或例词（如输入 oo、book、ea、th、c） */}
              <div className="relative min-w-[260px] flex-1 max-w-md">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={phonicsQuery}
                  onChange={(e) => handlePhonicsSearchChange(e.target.value)}
                  placeholder="搜字母/组合/例词（如 oo、book、a、c、ea、th、-ed）..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                {phonicsQuery && (
                  <button
                    onClick={() => setPhonicsQuery('')}
                    className="absolute top-2 right-2.5 text-[11px] font-bold text-slate-400 hover:text-slate-700"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* 热门常见提问一键直达 */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-slate-500">高频速查：</span>
              {(
                [
                  { label: 'oo (book / food)', mode: 'combos', id: 'oo' },
                  { label: 'ea (tea / bread)', mode: 'combos', id: 'ea' },
                  { label: 'ou (house / country)', mode: 'combos', id: 'ou' },
                  { label: 'ow (cow / window)', mode: 'combos', id: 'ow' },
                  { label: 'th (清/浊)', mode: 'combos', id: 'th' },
                  { label: 'ch (3种音)', mode: 'combos', id: 'ch' },
                  { label: 'gh (静音/f)', mode: 'combos', id: 'gh' },
                  { label: '-ed (t/d/ɪd)', mode: 'combos', id: 'suffix_ed' },
                  { label: '-ough (5种音)', mode: 'combos', id: 'ough' },
                  { label: '字母 A', mode: 'az', id: 'A' },
                  { label: '字母 C (硬/软)', mode: 'az', id: 'C' },
                  { label: '字母 G (硬/软)', mode: 'az', id: 'G' },
                  { label: '字母 S (4种音)', mode: 'az', id: 'S' },
                  { label: '字母 X (ks/ɡz)', mode: 'az', id: 'X' },
                ] as const
              ).map((chip) => {
                const isActive =
                  rulesMode === chip.mode &&
                  (chip.mode === 'combos'
                    ? selectedComboId === chip.id
                    : selectedAzLetter === chip.id);
                return (
                  <button
                    key={`${chip.mode}-${chip.id}`}
                    onClick={() => {
                      stopWordBlending();
                      setPlayingRuleVariantIdx(null);
                      setPhonicsQuery('');
                      setRulesMode(chip.mode);
                      if (chip.mode === 'combos') {
                        setComboCategoryFilter('all');
                        setSelectedComboId(chip.id);
                      } else {
                        setSelectedAzLetter(chip.id);
                      }
                    }}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : 'bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* 左侧选择器：26 字母键盘矩阵 OR 32 组常见字母组合卡片 */}
            <div className="space-y-3 lg:col-span-5">
              {rulesMode === 'az' ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-slate-800">点击任意字母查看在单词里的全部发音</span>
                    <div className="flex items-center gap-2 font-semibold">
                      <span className="inline-flex items-center gap-1 text-rose-600">
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                        元音 (5)
                      </span>
                      <span className="inline-flex items-center gap-1 text-violet-600">
                        <span className="h-2 w-2 rounded-full bg-violet-500" />
                        半元音 (Y)
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <span className="h-2 w-2 rounded-full bg-slate-400" />
                        辅音 (20)
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                    {filteredAzRules.map((rule) => {
                      const active = rule.letter === activeAzRule.letter;
                      const kindCls =
                        rule.kind === 'vowel'
                          ? active
                            ? 'border-rose-500 bg-rose-50 ring-2 ring-rose-200'
                            : 'border-rose-200/90 bg-rose-50/40 hover:border-rose-400'
                          : rule.kind === 'semi_vowel'
                            ? active
                              ? 'border-violet-500 bg-violet-50 ring-2 ring-violet-200'
                              : 'border-violet-200/90 bg-violet-50/40 hover:border-violet-400'
                            : active
                              ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-200'
                              : 'border-slate-200 bg-slate-50/50 hover:border-indigo-300 hover:bg-white';
                      return (
                        <button
                          key={rule.letter}
                          onClick={() => {
                            stopWordBlending();
                            setPlayingRuleVariantIdx(null);
                            setSelectedAzLetter(rule.letter);
                          }}
                          className={`relative flex flex-col items-center rounded-xl border px-1.5 py-2.5 text-center transition ${kindCls}`}
                        >
                          {rule.variants.length >= 3 && (
                            <span
                              className="absolute top-1 right-1 rounded bg-white/90 px-1 text-[9px] font-bold text-indigo-700"
                              title={`在单词中有 ${rule.variants.length} 种常见读法`}
                            >
                              {rule.variants.length}音
                            </span>
                          )}
                          <span className="text-lg font-black leading-none text-slate-900">
                            {rule.letter}
                            <span className="ml-0.5 text-xs font-semibold text-slate-400">
                              {rule.lower}
                            </span>
                          </span>
                          <span className="mt-1 truncate w-full font-mono text-[10px] font-semibold text-indigo-700">
                            {rule.quickIpas.slice(0, 2).join(' ')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
                  {/* 字母组合分类筛选 */}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <button
                      onClick={() => setComboCategoryFilter('all')}
                      className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                        comboCategoryFilter === 'all'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                      }`}
                    >
                      全部 ({COMBO_PRONUNCIATION_RULES.length})
                    </button>
                    {(Object.keys(COMBO_CATEGORY_META) as ComboCategory[]).map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setComboCategoryFilter(cat)}
                        className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                          comboCategoryFilter === cat
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                        }`}
                      >
                        {COMBO_CATEGORY_META[cat].label}
                      </button>
                    ))}
                  </div>

                  {/* 字母组合矩阵 */}
                  <div className="grid max-h-[540px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                    {filteredComboRules.map((rule) => {
                      const active = rule.id === activeComboRule.id;
                      return (
                        <button
                          key={rule.id}
                          onClick={() => {
                            stopWordBlending();
                            setPlayingRuleVariantIdx(null);
                            setSelectedComboId(rule.id);
                          }}
                          className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50/80 ring-2 ring-indigo-200'
                              : 'border-slate-200 bg-slate-50/50 hover:border-indigo-300 hover:bg-white'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span
                              className={`font-mono text-base font-black ${
                                active ? 'text-indigo-800' : 'text-slate-900'
                              }`}
                            >
                              {rule.pattern}
                            </span>
                            <span className="rounded-full bg-white px-1.5 py-0.5 text-[9px] font-bold text-slate-600 ring-1 ring-slate-200">
                              {rule.variants.length}种音
                            </span>
                          </div>
                          <div className="mt-1 truncate w-full font-mono text-[11px] font-semibold text-indigo-700">
                            {rule.quickIpas.join(' · ')}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 右侧：当前字母 / 组合的全部发音规律精讲与有声对比台 */}
            <div className="lg:col-span-7">
              {(() => {
                const isAz = rulesMode === 'az';
                const variants = isAz ? activeAzRule.variants : activeComboRule.variants;
                const titleMain = isAz
                  ? `${activeAzRule.letter} ${activeAzRule.lower}`
                  : activeComboRule.pattern;
                const summary = isAz ? activeAzRule.summaryZh : activeComboRule.summaryZh;

                return (
                  <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                    {/* 顶部概要 + 对比连播 */}
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-xl bg-indigo-600 px-3.5 py-1 font-mono text-2xl font-black text-white">
                            {titleMain}
                          </span>
                          {isAz ? (
                            <>
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                  activeAzRule.kind === 'vowel'
                                    ? 'bg-rose-100 text-rose-800'
                                    : activeAzRule.kind === 'semi_vowel'
                                      ? 'bg-violet-100 text-violet-800'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {activeAzRule.kind === 'vowel'
                                  ? '元音字母'
                                  : activeAzRule.kind === 'semi_vowel'
                                    ? '半元音字母'
                                    : '辅音字母'}
                              </span>
                              <button
                                onClick={() => speakPhoneticsWord(activeAzRule.letter, accent)}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                                title="听字母本身的名称发音"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                                字母名 {activeAzRule.letterNameIpa}
                              </button>
                            </>
                          ) : (
                            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-800">
                              {COMBO_CATEGORY_META[activeComboRule.category].label}
                            </span>
                          )}
                          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                            共 {variants.length} 种常见读法
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-600">{summary}</p>
                      </div>

                      {variants.length > 1 && (
                        <button
                          onClick={() => playAllRuleVariantsContrast(variants)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                          title="按顺序朗读每种发音的第一个代表词，直接听出区别"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          全部读法对比连听
                        </button>
                      )}
                    </div>

                    {/* 逐种发音详细卡片 */}
                    <div className="space-y-3">
                      {variants.map((variant, vIdx) => {
                        const isPlaying = playingRuleVariantIdx === vIdx;
                        const firstPh = variant.phonemeIds[0]
                          ? IPA_BY_ID[variant.phonemeIds[0]]
                          : null;

                        return (
                          <div
                            key={vIdx}
                            className={`rounded-2xl border p-4 transition space-y-2.5 ${
                              isPlaying
                                ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-200'
                                : 'border-slate-200 bg-slate-50/50 hover:border-indigo-200'
                            }`}
                          >
                            {/* 音标发声按钮 + 频率标签 + 口型跳转 */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                                  {vIdx + 1}
                                </span>
                                {variant.phonemeIds.length > 0 ? (
                                  <button
                                    onClick={() => playRuleVariantPhonemes(variant, vIdx)}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 font-mono text-sm font-black text-white shadow-xs hover:bg-indigo-700"
                                    title="点击播放该发音对应的纯音标单音"
                                  >
                                    <Volume2 className="h-4 w-4" />
                                    {variant.ipaDisplay}
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-xl bg-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700">
                                    {variant.ipaDisplay}
                                  </span>
                                )}
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${FREQ_BADGE_STYLE[variant.frequency]}`}
                                >
                                  {variant.frequency}
                                </span>
                              </div>

                              {firstPh && (
                                <button
                                  onClick={() => {
                                    stopWordBlending();
                                    setPlayingRuleVariantIdx(null);
                                    setSubTab('chart');
                                    handleSelectPhoneme(firstPh, true);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50"
                                >
                                  看 {firstPh.symbol} 口型
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            {/* 触发条件规律 */}
                            <p className="text-xs leading-relaxed text-slate-700">
                              <strong className="text-slate-900">什么时候发这个音：</strong>
                              {variant.conditionZh}
                            </p>

                            {/* 可选速记口诀 */}
                            {variant.mnemonicZh && (
                              <div className="rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                                💡 {variant.mnemonicZh}
                              </div>
                            )}

                            {/* 高亮示范词列表（点击听美/英发声） */}
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                              {variant.examples.map((item) => (
                                <div
                                  key={item.word}
                                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 transition hover:border-indigo-300"
                                >
                                  <button
                                    onClick={() => speakPhoneticsWord(item.word, accent)}
                                    className="min-w-0 flex-1 text-left"
                                    title={`点击听 ${item.word}（${accent}）发音`}
                                  >
                                    <div className="text-sm font-bold text-slate-900">
                                      <HighlightedWord
                                        word={item.word}
                                        highlight={item.highlight}
                                      />
                                    </div>
                                    <div className="truncate font-mono text-[11px] text-slate-500">
                                      {accent === 'UK' && item.ipaUk ? item.ipaUk : item.ipaUs} ·{' '}
                                      {item.zh}
                                    </div>
                                  </button>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      onClick={() => speakPhoneticsWord(item.word, 'US')}
                                      className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                                      title="美音"
                                    >
                                      美
                                    </button>
                                    <button
                                      onClick={() => speakPhoneticsWord(item.word, 'UK')}
                                      className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 hover:bg-teal-100"
                                      title="英音"
                                    >
                                      英
                                    </button>
                                    <button
                                      onClick={() =>
                                        handleSaveExampleWord(
                                          item.word,
                                          item.ipaUs,
                                          item.ipaUk || item.ipaUs,
                                          item.zh,
                                        )
                                      }
                                      className="rounded p-1 text-slate-400 hover:bg-teal-50 hover:text-teal-700"
                                      title="收藏到默认单词本"
                                    >
                                      <BookmarkPlus className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
