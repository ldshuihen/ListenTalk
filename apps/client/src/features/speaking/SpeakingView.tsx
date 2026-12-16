import { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  CheckCircle2,
  GitCompareArrows,
  Languages,
  MessageSquare,
  MessageSquareQuote,
  Mic,
  MicOff,
  Play,
  Radio,
  Send,
  Sparkles,
  Square,
  Target,
  Volume2,
} from 'lucide-react';
import type {
  PronunciationAssessmentResult,
  RetellGradeResponse,
  RoleplayMessage,
  RoleplayResponse,
} from '@listentalk/shared-types';
import { PlatformBridge, type OmniSessionTicket } from '../../platform/bridge';
import { useAppStore } from '../../store/useAppStore';

const SHADOWING_PRESETS = [
  "Great engineers don't just write code; they articulate trade-offs clearly.",
  "Once you build momentum, showing up every morning feels effortless.",
  "Real fluency means sensing the nuance behind a speaker's intonation.",
  "Please keep your travel itinerary handy before approaching customs.",
];

const ROLEPLAY_SCENARIOS = [
  {
    id: 'tech-interview',
    title: '外企技术方案评审与面试',
    opening:
      "Hi! Thanks for joining today's architecture review. Could you briefly walk me through how you keep your system resilient?",
    openingZh: '你好！感谢参加今天的架构评审。能简单介绍一下你是如何保持系统高韧性的吗？',
    targetWords: ['articulate', 'resilient', 'concise', 'feasible'],
  },
  {
    id: 'airport-customs',
    title: '伦敦机场入境海关问答',
    opening:
      'Good morning! Welcome to London. What is the purpose of your visit, and how long will you be staying?',
    openingZh: '早上好！欢迎来到伦敦。您此行的目的是什么？计划停留多久？',
    targetWords: ['itinerary', 'conference', 'momentum'],
  },
  {
    id: 'ielts-part3',
    title: '雅思口语 Part 3 深度思辨',
    opening:
      'Do you think daily short practice is more effective than intensive weekend study when learning a new language?',
    openingZh: '在学习一门新语言时，你认为每天短时练习比周末突击学习更有效吗？',
    targetWords: ['immerse', 'momentum', 'nuance'],
  },
];

const TRANSLATE_DRILLS = [
  {
    scene: '职场沟通',
    zh: '我们需要在产品质量和上线速度之间找到一个务实的平衡点。',
    hint: 'strike a pragmatic balance between...',
  },
  {
    scene: '英语面试',
    zh: '与其死记硬背单词表，我更倾向于把词汇放进真实对话里去用。',
    hint: 'rather than memorizing isolated lists...',
  },
  {
    scene: '项目评审',
    zh: '为了节省大家的时间，我用三句话简明扼要地总结一下核心权衡。',
    hint: 'concise summary / core trade-offs',
  },
  {
    scene: '日常社交',
    zh: '只要养成每天开口十分钟的势头，坚持下去其实毫不费力。',
    hint: 'build momentum / effortless',
  },
];

const MINIMAL_PAIRS: Record<string, { pair: string; drillSentence: string; tip: string }> = {
  θ: {
    pair: 'think / sink · thank / sank',
    drillSentence: 'I think three thousand thoughtful themes thrive through practice.',
    tip: '舌尖轻触上齿背送气，切勿发成 /s/。',
  },
  æ: {
    pair: 'bad / bed · pan / pen',
    drillSentence: 'A pragmatic manager packed an exact plan in that black bag.',
    tip: '嘴角向两侧拉开、下巴压低，发饱满梅花音 /æ/。',
  },
  ɪ: {
    pair: 'live / leave · ship / sheep',
    drillSentence: 'This simple daily rhythm builds quick, crisp English listening skills.',
    tip: '短促放松，不要拉长发成中文“衣”。',
  },
  r: {
    pair: 'right / light · read / lead',
    drillSentence: 'Real resilient leaders articulate clear priorities right away.',
    tip: '舌尖微卷悬空不碰上颚，双唇略微前突。',
  },
  v: {
    pair: 'very / wary · vine / wine',
    drillSentence: 'Every vivid voice review delivers valuable verbal improvement.',
    tip: '上齿轻咬下唇振动声带，切勿发成 /w/。',
  },
  ʃ: {
    pair: 'sheep / cheap · wash / watch',
    drillSentence: 'She should share a short, sharp summary of the session.',
    tip: '双唇微圆前突持续送气。',
  },
};

const WEAK_PHONEME_KEY = 'listentalk_weak_phonemes_v1';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function createSpeechRecognition(): BrowserSpeechRecognition | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  return new Ctor();
}

export function SpeakingView() {
  const { shadowingSeedSentence, retellSeed, showToast, refreshGlobalData } = useAppStore();

  const [subTab, setSubTab] = useState<'shadowing' | 'roleplay' | 'retell'>('shadowing');

  // ---------- 1. 影子跟读 + 讯飞/驰声音素级评测 + A/B 对比 + 薄弱音素档案 ----------
  const [referenceText, setReferenceText] = useState<string>(
    shadowingSeedSentence || SHADOWING_PRESETS[0],
  );
  const [provider, setProvider] = useState<'iflytek' | 'chivox'>('iflytek');
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordedBase64, setRecordedBase64] = useState<string | undefined>(undefined);
  const [recordDurationMs, setRecordDurationMs] = useState<number>(2600);
  const [abComparing, setAbComparing] = useState<boolean>(false);
  const [assessLoading, setAssessLoading] = useState<boolean>(false);
  const [assessResult, setAssessResult] = useState<PronunciationAssessmentResult | null>(null);
  const [weakPhonemes, setWeakPhonemes] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem(WEAK_PHONEME_KEY) || '{}');
    } catch {
      return { θ: 2, æ: 1 };
    }
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordStartRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);

  // ---------- 2. AI 情景口语陪练（支持麦克风语音直接说 + 自动发送） ----------
  const [scenarioIdx, setScenarioIdx] = useState<number>(0);
  const scenario = ROLEPLAY_SCENARIOS[scenarioIdx];
  const [messages, setMessages] = useState<
    (RoleplayMessage & { replyZh?: string; usedWords?: string[] })[]
  >([
    {
      role: 'assistant',
      content: scenario.opening,
      replyZh: scenario.openingZh,
    },
  ]);
  const [usedTargets, setUsedTargets] = useState<string[]>([]);
  const [suggestedReplies, setSuggestedReplies] = useState<string[]>([
    'Sure, let me articulate our resilient sync design in a concise way.',
    'We chose a feasible local-first architecture so users never lose progress.',
  ]);
  const [chatInput, setChatInput] = useState<string>('');
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [autoSendVoice, setAutoSendVoice] = useState<boolean>(true);
  const [listeningVoiceFor, setListeningVoiceFor] = useState<'chat' | 'retell' | null>(null);
  const [omniTicket, setOmniTicket] = useState<OmniSessionTicket | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  // ---------- 3. 听后 30 秒复述 & 中译英瞬时输出 ----------
  const [retellMode, setRetellMode] = useState<'retell' | 'translate'>('retell');
  const [retellRefTitle, setRetellRefTitle] = useState<string>(
    retellSeed?.title || 'The Science of Daily Language Momentum',
  );
  const [retellRefContent, setRetellRefContent] = useState<string>(
    retellSeed?.content ||
      "The fastest learners immerse themselves in real spoken context daily. Once you build momentum, showing up every morning feels effortless. Real fluency means sensing the nuance behind a speaker's intonation.",
  );
  const [translateIdx, setTranslateIdx] = useState<number>(0);
  const [retellInput, setRetellInput] = useState<string>('');
  const [retellLoading, setRetellLoading] = useState<boolean>(false);
  const [retellResult, setRetellResult] = useState<RetellGradeResponse | null>(null);

  useEffect(() => {
    if (shadowingSeedSentence) {
      setReferenceText(shadowingSeedSentence);
      setSubTab('shadowing');
      setAssessResult(null);
    }
  }, [shadowingSeedSentence]);

  useEffect(() => {
    if (retellSeed) {
      setRetellRefTitle(retellSeed.title);
      setRetellRefContent(retellSeed.content);
      setRetellMode('retell');
      setRetellInput('');
      setRetellResult(null);
      setSubTab('retell');
    }
  }, [retellSeed]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      PlatformBridge.stopSpeaking();
    };
  }, []);

  const startRecording = async () => {
    setAssessResult(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recordStartRef.current = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setRecordedAudioUrl(url);
        setRecordDurationMs(Math.max(800, Date.now() - recordStartRef.current));

        const reader = new FileReader();
        reader.onloadend = () => {
          const b64 = String(reader.result || '').split(',')[1];
          setRecordedBase64(b64);
        };
        reader.readAsDataURL(blob);
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      showToast('未检测到可用麦克风权限，可直接点击“提交评测”体验音素打分演示');
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
  };

  // 一键「原声 → 我的录音」A/B 对比连播
  const handleABCompare = () => {
    if (!recordedAudioUrl) return;
    setAbComparing(true);
    PlatformBridge.speakEnglish(referenceText, 0.94, 'US', () => {
      const userAudio = new Audio(recordedAudioUrl);
      userAudio.onended = () => setAbComparing(false);
      userAudio.onerror = () => setAbComparing(false);
      userAudio.play().catch(() => setAbComparing(false));
    });
  };

  const handleAssess = async () => {
    setAssessLoading(true);
    try {
      const res = await PlatformBridge.assessPronunciation({
        reference_text: referenceText,
        audio_base64: recordedBase64,
        duration_ms: recordDurationMs,
        preferred_provider: provider,
      });
      setAssessResult(res);

      // 将低于 75 分的薄弱音素沉淀入个人发音弱项档案
      const nextWeak = { ...weakPhonemes };
      for (const w of res.words) {
        for (const p of w.phonemes) {
          if (p.score < 75) {
            nextWeak[p.symbol] = (nextWeak[p.symbol] || 0) + 1;
          }
        }
      }
      setWeakPhonemes(nextWeak);
      localStorage.setItem(WEAK_PHONEME_KEY, JSON.stringify(nextWeak));
      await refreshGlobalData();
    } catch (err) {
      showToast(`评测失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
    } finally {
      setAssessLoading(false);
    }
  };

  const switchScenario = (idx: number) => {
    const next = ROLEPLAY_SCENARIOS[idx];
    setScenarioIdx(idx);
    setMessages([{ role: 'assistant', content: next.opening, replyZh: next.openingZh }]);
    setUsedTargets([]);
    setSuggestedReplies([]);
  };

  const handleSendChat = async (textOverride?: string) => {
    const text = (textOverride ?? chatInput).trim();
    if (!text) return;
    setChatInput('');

    const nextHistory = [...messages, { role: 'user' as const, content: text }];
    setMessages(nextHistory);
    setChatLoading(true);

    try {
      const res: RoleplayResponse = await PlatformBridge.roleplayTurn({
        scenario_id: scenario.id,
        scenario_title: scenario.title,
        target_words: scenario.targetWords,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
        user_message: text,
      });

      if (res.used_target_words.length > 0) {
        setUsedTargets((prev) => Array.from(new Set([...prev, ...res.used_target_words])));
      }
      setSuggestedReplies(res.suggested_replies);
      setMessages([
        ...nextHistory,
        {
          role: 'assistant',
          content: res.reply_en,
          replyZh: res.reply_zh,
          correction: res.grammar_correction,
          native_suggestion: res.native_expression,
          usedWords: res.used_target_words,
        },
      ]);
      PlatformBridge.speakEnglish(res.reply_en, 1.0);
      await refreshGlobalData();
    } catch (err) {
      showToast(`对话发送失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
    } finally {
      setChatLoading(false);
    }
  };

  // 免打字实时英文语音识别（用于 AI 情景对话 与 30 秒口述复述/中译英）
  const toggleVoiceSpeechInput = (target: 'chat' | 'retell') => {
    if (listeningVoiceFor) {
      recognitionRef.current?.stop();
      setListeningVoiceFor(null);
      return;
    }
    const rec = createSpeechRecognition();
    if (!rec) {
      showToast('当前 WebView 未开启浏览器语音识别接口，可直接键入文本或使用上方录音跟读评测');
      return;
    }
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = target === 'retell';
    let finalTranscript = '';

    rec.onresult = (ev) => {
      let combined = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const seg = res[0]?.transcript || '';
        combined += seg;
        if (res.isFinal) finalTranscript = combined;
      }
      if (target === 'chat') {
        setChatInput(combined.trim());
      } else {
        setRetellInput(combined.trim());
      }
    };

    rec.onerror = () => {
      setListeningVoiceFor(null);
    };

    rec.onend = () => {
      setListeningVoiceFor(null);
      if (target === 'chat' && autoSendVoice && finalTranscript.trim()) {
        handleSendChat(finalTranscript.trim());
      }
    };

    recognitionRef.current = rec;
    setListeningVoiceFor(target);
    PlatformBridge.stopSpeaking();
    rec.start();
  };

  const handleRequestOmni = async () => {
    try {
      const ticket = await PlatformBridge.requestOmniRealtimeTicket();
      setOmniTicket(ticket);
      showToast(`Qwen-Omni 实时外教通道状态：${ticket.mode}`);
    } catch (err) {
      showToast(`获取实时通道失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleSubmitRetell = async () => {
    if (!retellInput.trim()) return;
    setRetellLoading(true);
    try {
      const refText =
        retellMode === 'translate' ? TRANSLATE_DRILLS[translateIdx].zh : retellRefContent;
      const res = await PlatformBridge.gradeRetell(retellMode, refText, retellInput.trim());
      setRetellResult(res);
      await refreshGlobalData();
    } catch (err) {
      showToast(`点评失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
    } finally {
      setRetellLoading(false);
    }
  };

  const topWeakPhonemes = Object.entries(weakPhonemes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* 顶部模式切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSubTab('shadowing')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              subTab === 'shadowing'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <AudioWaveform className="h-4 w-4" />
            影子跟读 · 音素纠音
          </button>
          <button
            onClick={() => setSubTab('roleplay')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              subTab === 'roleplay'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            AI 语音情景陪练
          </button>
          <button
            onClick={() => setSubTab('retell')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              subTab === 'retell'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MessageSquareQuote className="h-4 w-4" />
            听后复述 & 中译英直出
          </button>
        </div>

        {subTab === 'shadowing' && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-500">评测引擎：</span>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'iflytek' | 'chivox')}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-800"
            >
              <option value="iflytek">科大讯飞 ISE（教育标准）</option>
              <option value="chivox">驰声 Chivox（中高考/雅思）</option>
            </select>
          </div>
        )}
      </div>

      {/* 子模块 1：影子跟读 + 原声/自录 A/B 对比 + 薄弱音素档案 */}
      {subTab === 'shadowing' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                  Shadowing 目标例句
                </span>
                <button
                  onClick={() => PlatformBridge.speakEnglish(referenceText, 0.92)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  <Volume2 className="h-4 w-4" />
                  听原声示范
                </button>
              </div>

              <textarea
                rows={3}
                value={referenceText}
                onChange={(e) => setReferenceText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-base font-semibold leading-relaxed text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />

              <div className="flex flex-wrap gap-1.5">
                {SHADOWING_PRESETS.map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      setReferenceText(s);
                      setAssessResult(null);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                  >
                    精听范句 #{idx + 1}
                  </button>
                ))}
              </div>

              {/* 录音、A/B 对比回放与提交 */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                {!isRecording ? (
                  <button
                    onClick={startRecording}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700"
                  >
                    <Mic className="h-4 w-4" />
                    开始跟读录音
                  </button>
                ) : (
                  <button
                    onClick={stopRecording}
                    className="inline-flex animate-pulse items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white"
                  >
                    <Square className="h-4 w-4" />
                    停止录音
                  </button>
                )}

                {recordedAudioUrl && (
                  <>
                    <button
                      onClick={() => new Audio(recordedAudioUrl).play()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Play className="h-3.5 w-3.5 text-teal-600" />
                      听我的录音
                    </button>
                    <button
                      onClick={handleABCompare}
                      disabled={abComparing}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      <GitCompareArrows className="h-3.5 w-3.5" />
                      {abComparing ? 'A→B 连播对比中...' : '原声→我录音 A/B 对比'}
                    </button>
                  </>
                )}

                <button
                  onClick={handleAssess}
                  disabled={assessLoading}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {assessLoading ? '音素分析中...' : '提交发音打分'}
                </button>
              </div>
            </div>

            {/* 个人薄弱音素档案 + 最小对立词专项纠音 */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Target className="h-4 w-4 text-rose-500" />
                  个人薄弱音素档案 · 最小对立词专项纠音
                </h3>
                <span className="text-[11px] text-slate-400">自动累计低分音素，点击加载专项句</span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {topWeakPhonemes.map(([sym, count]) => {
                  const guide = MINIMAL_PAIRS[sym] || {
                    pair: `/${sym}/ 高频辨音训练`,
                    drillSentence: SHADOWING_PRESETS[0],
                    tip: '放慢至 0.8x 反复跟读并对比原声口型与重音。',
                  };
                  return (
                    <div
                      key={sym}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-sm font-extrabold text-rose-700">
                          /{sym}/{' '}
                          <span className="font-sans text-[11px] font-medium text-slate-500">
                            （待强化 {count} 次）
                          </span>
                        </span>
                        <button
                          onClick={() => {
                            setReferenceText(guide.drillSentence);
                            setAssessResult(null);
                            PlatformBridge.speakEnglish(guide.drillSentence, 0.85);
                          }}
                          className="rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          加载纠音句
                        </button>
                      </div>
                      <div className="font-semibold text-slate-800">{guide.pair}</div>
                      <div className="text-[11px] text-slate-500">{guide.tip}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 音素级可视化评测报告 */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">音素级评测报告</h3>
                {assessResult && (
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-indigo-700">
                    {assessResult.provider}
                  </span>
                )}
              </div>

              {!assessResult ? (
                <div className="rounded-xl bg-slate-50 p-6 text-center text-xs leading-relaxed text-slate-500">
                  录制跟读并点击「提交发音打分」，查看<strong>总分 / 准确度 / 流利度 / 完整度</strong>以及逐词逐音素（IPA）绿黄红精准标色，薄弱音素会自动归档至左侧专项训练。
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      ['总分', assessResult.overall_score, 'text-indigo-700 bg-indigo-50'],
                      ['准确度', assessResult.accuracy_score, 'text-teal-700 bg-teal-50'],
                      ['流利度', assessResult.fluency_score, 'text-amber-700 bg-amber-50'],
                      ['完整度', assessResult.integrity_score, 'text-emerald-700 bg-emerald-50'],
                    ].map(([label, val, cls]) => (
                      <div key={String(label)} className={`rounded-xl p-2.5 ${cls}`}>
                        <div className="text-lg font-extrabold">{val}</div>
                        <div className="text-[11px] opacity-80">{label}</div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      逐词与音素诊断（点击单词慢读）
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {assessResult.words.map((w, idx) => {
                        const badgeCls =
                          w.score >= 85
                            ? 'border-emerald-200 bg-emerald-50/70'
                            : w.score >= 72
                              ? 'border-amber-200 bg-amber-50/70'
                              : 'border-rose-200 bg-rose-50/70';
                        return (
                          <button
                            key={idx}
                            onClick={() => PlatformBridge.speakEnglish(w.word, 0.78)}
                            className={`rounded-xl border px-2.5 py-1.5 text-left transition hover:shadow-xs ${badgeCls}`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                              <span>{w.word}</span>
                              <span className="text-[11px] opacity-75">{w.score}</span>
                            </div>
                            <div className="mt-1 flex gap-1 font-mono text-[10px]">
                              {w.phonemes.map((p, pIdx) => (
                                <span
                                  key={pIdx}
                                  className={`rounded px-1 ${
                                    p.status === 'good'
                                      ? 'bg-emerald-200/70 text-emerald-900'
                                      : p.status === 'fair'
                                        ? 'bg-amber-200/70 text-amber-900'
                                        : 'bg-rose-200/80 text-rose-900'
                                  }`}
                                >
                                  {p.symbol}
                                </span>
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                    {assessResult.feedback_zh}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 子模块 2：AI 情景口语陪练（支持麦克风免打字直接开口说！） */}
      {subTab === 'roleplay' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <aside className="space-y-3 lg:col-span-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2.5">
              <div className="text-xs font-bold text-slate-900">选择情景模式</div>
              {ROLEPLAY_SCENARIOS.map((sc, idx) => (
                <button
                  key={sc.id}
                  onClick={() => switchScenario(idx)}
                  className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                    idx === scenarioIdx
                      ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-900'
                      : 'border-slate-200 hover:border-slate-300 text-slate-700'
                  }`}
                >
                  {sc.title}
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2.5">
              <div className="text-xs font-bold text-slate-900">
                本场生词输出任务（说出即点亮）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {scenario.targetWords.map((w) => {
                  const done = usedTargets.includes(w);
                  return (
                    <span
                      key={w}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                        done ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {done && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {w}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-teal-50 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                <Radio className="h-4 w-4 text-indigo-600" />
                <span>Qwen-Omni-Realtime 实时语音外教</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                端到端超低延迟语音对话，支持随时打断，由后端安全代理并按秒精确结算会员口语时长。
              </p>
              <button
                onClick={handleRequestOmni}
                className="w-full rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                检测并申请实时语音会话票据
              </button>
              {omniTicket && (
                <div className="rounded-lg bg-white/90 p-2.5 text-[11px] text-slate-700 space-y-1">
                  <div>
                    模型：<strong>{omniTicket.model}</strong>（{omniTicket.mode}）
                  </div>
                  <div className="text-slate-500">{omniTicket.note}</div>
                </div>
              )}
            </div>
          </aside>

          <div className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-8">
            <div className="flex-1 space-y-4 overflow-y-auto p-5" style={{ maxHeight: 450 }}>
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-indigo-600 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span>{m.content}</span>
                      {m.role === 'assistant' && (
                        <button
                          onClick={() => PlatformBridge.speakEnglish(m.content, 1.0)}
                          className="shrink-0 rounded p-1 text-indigo-600 hover:bg-indigo-100"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {m.replyZh && (
                      <div className="mt-1.5 border-t border-slate-200/70 pt-1.5 text-xs text-slate-500">
                        {m.replyZh}
                      </div>
                    )}
                  </div>

                  {m.correction && (
                    <div className="mt-1.5 max-w-[85%] rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <strong>语法提示：</strong>
                      {m.correction}
                    </div>
                  )}
                  {m.native_suggestion && (
                    <div className="mt-1 max-w-[85%] rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                      <strong>地道升级表达：</strong>
                      {m.native_suggestion}
                    </div>
                  )}
                </div>
              ))}
              {chatLoading && (
                <div className="text-xs text-indigo-600">AI 外教正在组织回复与语法建议...</div>
              )}
            </div>

            {suggestedReplies.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5">
                <span className="text-[11px] font-semibold text-slate-500">表达提示：</span>
                {suggestedReplies.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => handleSendChat(s)}
                    className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] text-indigo-700 hover:bg-indigo-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {/* 免打字语音开口 + 文本双输入栏 */}
            <div className="space-y-2 border-t border-slate-200 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>点击右侧红色麦克风可直接说英文回复外教，无需打字</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={autoSendVoice}
                    onChange={(e) => setAutoSendVoice(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  说完自动发送
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => toggleVoiceSpeechInput('chat')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white transition ${
                    listeningVoiceFor === 'chat'
                      ? 'animate-pulse bg-slate-900'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {listeningVoiceFor === 'chat' ? (
                    <>
                      <MicOff className="h-4 w-4" />
                      聆听中...点击停止
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" />
                      开口说英文
                    </>
                  )}
                </button>
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendChat()}
                  placeholder="直接说英文或键入回复（尽量带入左侧目标词）..."
                  className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <button
                  onClick={() => handleSendChat()}
                  disabled={chatLoading || !chatInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  发送
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 子模块 3：听后 30 秒口述复述 & 中译英瞬时回译输出 */}
      {subTab === 'retell' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                  <button
                    onClick={() => {
                      setRetellMode('retell');
                      setRetellResult(null);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition ${
                      retellMode === 'retell'
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    <MessageSquareQuote className="h-3.5 w-3.5" />
                    听后/读后 30 秒复述
                  </button>
                  <button
                    onClick={() => {
                      setRetellMode('translate');
                      setRetellResult(null);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition ${
                      retellMode === 'translate'
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    <Languages className="h-3.5 w-3.5" />
                    中译英瞬时脱口而出
                  </button>
                </div>
              </div>

              {retellMode === 'retell' ? (
                <div className="rounded-xl bg-indigo-50/60 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-900">
                      参考素材：{retellRefTitle}
                    </span>
                    <button
                      onClick={() => PlatformBridge.speakEnglish(retellRefContent, 1.0)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 shadow-2xs"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      再听一遍原文
                    </button>
                  </div>
                  <p className="line-clamp-4 text-xs leading-relaxed text-slate-600">
                    {retellRefContent}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {TRANSLATE_DRILLS.map((d, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          setTranslateIdx(i);
                          setRetellInput('');
                          setRetellResult(null);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          i === translateIdx
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {d.scene} #{i + 1}
                      </button>
                    ))}
                  </div>
                  <div className="rounded-xl bg-amber-50/70 p-4 space-y-1">
                    <div className="text-[11px] font-semibold text-amber-800">
                      请尝试在 5 秒内用英文脱口而出：
                    </div>
                    <div className="text-base font-bold text-slate-900">
                      “{TRANSLATE_DRILLS[translateIdx].zh}”
                    </div>
                    <div className="text-xs text-slate-500">
                      表达提示：{TRANSLATE_DRILLS[translateIdx].hint}
                    </div>
                  </div>
                </div>
              )}

              <textarea
                rows={4}
                value={retellInput}
                onChange={(e) => setRetellInput(e.target.value)}
                placeholder={
                  retellMode === 'retell'
                    ? '点击下方“语音口述”或直接输入你用自己的话总结的英文大意...'
                    : '点击下方“语音口述”或直接输入对应的地道英文表达...'
                }
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-sm leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() => toggleVoiceSpeechInput('retell')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white transition ${
                    listeningVoiceFor === 'retell'
                      ? 'animate-pulse bg-slate-900'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  <Mic className="h-4 w-4" />
                  {listeningVoiceFor === 'retell' ? '正在语音口述...点击结束' : '点击语音口述'}
                </button>
                <button
                  onClick={handleSubmitRetell}
                  disabled={retellLoading || !retellInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {retellLoading ? 'DeepSeek 点评中...' : '提交 AI 精批与地道升级'}
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900">AI 表达力与母语范文报告</h3>
              {!retellResult ? (
                <div className="rounded-xl bg-slate-50 p-6 text-center text-xs leading-relaxed text-slate-500">
                  主动复述与回译是打破“哑巴英语”最快的训练方式。提交你的口述后，DeepSeek 将给出信息完整度、地道度评分与 85 分+母语口述范文。
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-indigo-50 p-2.5">
                      <div className="text-xl font-extrabold text-indigo-700">
                        {retellResult.overall_score}
                      </div>
                      <div className="text-[11px] text-slate-500">综合分</div>
                    </div>
                    <div className="rounded-xl bg-teal-50 p-2.5">
                      <div className="text-xl font-extrabold text-teal-700">
                        {retellResult.completeness_score}
                      </div>
                      <div className="text-[11px] text-slate-500">完整度</div>
                    </div>
                    <div className="rounded-xl bg-emerald-50 p-2.5">
                      <div className="text-xl font-extrabold text-emerald-700">
                        {retellResult.naturalness_score}
                      </div>
                      <div className="text-[11px] text-slate-500">地道度</div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-emerald-50 p-3.5 text-xs text-emerald-950 space-y-1.5">
                    <div className="flex items-center justify-between font-bold">
                      <span>母语级高分口述范文</span>
                      <button
                        onClick={() =>
                          PlatformBridge.speakEnglish(retellResult.improved_version_en, 0.94)
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] text-emerald-700 shadow-2xs"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        跟读范文
                      </button>
                    </div>
                    <p className="text-sm font-semibold leading-relaxed">
                      {retellResult.improved_version_en}
                    </p>
                  </div>

                  {retellResult.missing_points.length > 0 && (
                    <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                      <div className="mb-1 font-semibold">可补充与优化点：</div>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {retellResult.missing_points.map((p, idx) => (
                          <li key={idx}>{p}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-xs leading-relaxed text-slate-600">{retellResult.feedback_zh}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
