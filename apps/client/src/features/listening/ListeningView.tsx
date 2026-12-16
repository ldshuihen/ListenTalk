import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Eye,
  EyeOff,
  FileAudio,
  Lightbulb,
  MessageSquareQuote,
  Mic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import type {
  ContextLookupResponse,
  DictationCheckResult,
  ListeningMaterial,
  SpeechAnalysisResponse,
  TranscriptSegment,
} from '@listentalk/shared-types';
import { parseSrtContent, PlatformBridge } from '../../platform/bridge';
import { useAppStore } from '../../store/useAppStore';

type SubtitleMode = 'bilingual' | 'en_only' | 'blind';
type ListeningTab = 'intensive' | 'dictation' | 'cloze';

export function ListeningView() {
  const { jumpToShadowing, jumpToRetell, showToast, refreshGlobalData } = useAppStore();

  const [materials, setMaterials] = useState<ListeningMaterial[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [activeSeq, setActiveSeq] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loopSentence, setLoopSentence] = useState<boolean>(true);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>('bilingual');
  const [modeTab, setModeTab] = useState<ListeningTab>('intensive');
  const [fourStepStage, setFourStepStage] = useState<1 | 2 | 3 | 4>(3);

  // 连读/弱读与长难句语法拆解状态
  const [analysisMap, setAnalysisMap] = useState<Record<string, SpeechAnalysisResponse>>({});
  const [analyzingSegId, setAnalyzingSegId] = useState<string | null>(null);
  const [dictationHintText, setDictationHintText] = useState<string | null>(null);

  // 划词 Qwen-Turbo 语境查词状态
  const [lookupResult, setLookupResult] = useState<ContextLookupResponse | null>(null);
  const [lookupLoading, setLookupLoading] = useState<boolean>(false);
  const [lookupSentence, setLookupSentence] = useState<string>('');
  const [lookupSegmentId, setLookupSegmentId] = useState<string>('');

  // 听写模式状态
  const [dictationInput, setDictationInput] = useState<string>('');
  const [dictationResult, setDictationResult] = useState<DictationCheckResult | null>(null);

  // 挖空填空状态
  const [clozeAnswers, setClozeAnswers] = useState<Record<number, string>>({});
  const [clozeChecked, setClozeChecked] = useState<boolean>(false);

  // 本地导入音频播放元素
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loopRef = useRef(loopSentence);
  loopRef.current = loopSentence;

  useEffect(() => {
    PlatformBridge.listListeningMaterials().then((list) => {
      setMaterials(list);
      if (list.length > 0) {
        setSelectedId(list[0].id);
      }
    });
    return () => PlatformBridge.stopSpeaking();
  }, []);

  const currentMaterial = useMemo(
    () => materials.find((m) => m.id === selectedId) ?? materials[0],
    [materials, selectedId],
  );
  const currentSegment = currentMaterial?.segments[activeSeq];

  const playSegment = (seqIdx: number) => {
    if (!currentMaterial) return;
    const seg = currentMaterial.segments[seqIdx];
    if (!seg) return;
    setActiveSeq(seqIdx);
    setIsPlaying(true);

    if (currentMaterial.audio_url && audioRef.current) {
      audioRef.current.currentTime = seg.start_ms / 1000;
      audioRef.current.playbackRate = playbackRate;
      audioRef.current.play().catch(() => {});
      return;
    }

    PlatformBridge.speakEnglish(
      seg.en_text,
      playbackRate,
      currentMaterial.accent === 'UK' ? 'UK' : 'US',
      () => {
        if (loopRef.current) {
          setIsPlaying(false);
        } else if (seqIdx + 1 < currentMaterial.segments.length) {
          playSegment(seqIdx + 1);
        } else {
          setIsPlaying(false);
        }
      },
    );
  };

  const togglePlay = () => {
    if (isPlaying) {
      PlatformBridge.stopSpeaking();
      audioRef.current?.pause();
      setIsPlaying(false);
    } else {
      playSegment(activeSeq);
    }
  };

  // 桌面端全键盘精听快捷键流
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight' && currentMaterial) {
        e.preventDefault();
        const next = Math.min(currentMaterial.segments.length - 1, activeSeq + 1);
        playSegment(next);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        const prev = Math.max(0, activeSeq - 1);
        playSegment(prev);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        playSegment(activeSeq);
      } else if (e.code === 'Tab') {
        e.preventDefault();
        setSubtitleMode((m) =>
          m === 'bilingual' ? 'en_only' : m === 'en_only' ? 'blind' : 'bilingual',
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleWordClick = async (rawWord: string, sentence: string, segmentId: string) => {
    const cleaned = rawWord.replace(/[^a-zA-Z'-]/g, '');
    if (!cleaned) return;
    setLookupLoading(true);
    setLookupResult(null);
    setLookupSentence(sentence);
    setLookupSegmentId(segmentId);
    const defaultAccent: 'US' | 'UK' = currentMaterial?.accent === 'UK' ? 'UK' : 'US';
    try {
      const res = await PlatformBridge.contextLookup(cleaned, sentence);
      setLookupResult(res);
      PlatformBridge.speakWord(
        res.word,
        defaultAccent,
        defaultAccent === 'UK' ? res.audio_uk_url : res.audio_us_url,
        0.92,
      );
    } catch {
      PlatformBridge.speakEnglish(cleaned, 0.95, defaultAccent);
      setLookupResult({
        model_used: 'offline-cache',
        word: cleaned,
        phonetic_us: '/.../',
        phonetic_uk: '/.../',
        audio_us_url: null,
        audio_uk_url: null,
        contextual_meaning_zh: '离线状态下可先收藏，联网后自动由 Qwen-Turbo 补全语境释义',
        grammar_role: '当前句关键词',
        memory_tip: '结合原句跟读加深记忆',
        collocations: [],
        cached: false,
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSaveWord = async () => {
    if (!lookupResult) return;
    try {
      await PlatformBridge.saveWordFromSegment({
        lemma: lookupResult.word,
        meaning_zh: lookupResult.contextual_meaning_zh,
        phonetic_us: lookupResult.phonetic_us,
        segment_id: lookupSegmentId,
        source_sentence: lookupSentence,
      });
      await refreshGlobalData();
      showToast(`已将 "${lookupResult.word}" 连同原句语境加入 FSRS 生词本`);
    } catch (err) {
      showToast(`收藏失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleCheckDictation = async () => {
    if (!currentSegment) return;
    const res = await PlatformBridge.checkDictation(currentSegment.en_text, dictationInput);
    setDictationResult(res);
  };

  const handleAnalyzeSegment = async (seg: TranscriptSegment) => {
    if (analysisMap[seg.id]) {
      setAnalysisMap((prev) => {
        const next = { ...prev };
        delete next[seg.id];
        return next;
      });
      return;
    }
    setAnalyzingSegId(seg.id);
    try {
      const res = await PlatformBridge.analyzeSpeech(seg.en_text);
      setAnalysisMap((prev) => ({ ...prev, [seg.id]: res }));
      await refreshGlobalData();
    } catch (err) {
      showToast(`拆解失败：${err instanceof Error ? err.message : '请确认后端已启动'}`);
    } finally {
      setAnalyzingSegId(null);
    }
  };

  const handleHintNextDictationWord = () => {
    if (!currentSegment) return;
    const expectedWords = currentSegment.en_text.trim().split(/\s+/);
    const typedCount = dictationInput.trim() ? dictationInput.trim().split(/\s+/).length : 0;
    const targetWord = expectedWords[Math.min(typedCount, expectedWords.length - 1)] || '';
    const clean = targetWord.replace(/[^a-zA-Z'-]/g, '');
    if (!clean) return;
    const masked =
      clean.length <= 2
        ? `${clean[0]}_`
        : `${clean[0]}${'_'.repeat(clean.length - 2)}${clean[clean.length - 1]}`;
    setDictationHintText(`第 ${Math.min(typedCount + 1, expectedWords.length)} 词提示：${masked}（共 ${clean.length} 字母）`);
    PlatformBridge.speakEnglish(clean, 0.78);
  };

  const applyFourStepStage = (step: 1 | 2 | 3 | 4) => {
    setFourStepStage(step);
    if (step === 1) {
      setModeTab('intensive');
      setSubtitleMode('blind');
      setPlaybackRate(1.0);
    } else if (step === 2) {
      setModeTab('dictation');
      setPlaybackRate(0.85);
    } else if (step === 3) {
      setModeTab('intensive');
      setSubtitleMode('bilingual');
      setPlaybackRate(0.9);
    } else {
      setModeTab('intensive');
      setSubtitleMode('blind');
      setPlaybackRate(1.0);
      setLoopSentence(false);
    }
  };

  const handleImportLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const audioFile = files.find((f) => /\.(mp3|wav|m4a|ogg|opus|mp4)$/i.test(f.name));
    const srtFile = files.find((f) => /\.(srt|txt)$/i.test(f.name));
    const mediaId = `local-${Date.now()}`;

    let segments: TranscriptSegment[] = [
      {
        id: `${mediaId}-seg-0`,
        media_id: mediaId,
        seq_index: 0,
        start_ms: 0,
        end_ms: 15000,
        en_text: 'Local audio imported. Upload a matching .srt subtitle file for sentence-by-sentence sync.',
        zh_text: '已导入本地音频；同时选择同名 .srt 字幕文件即可开启逐句精听与听写。',
        key_words: [],
      },
    ];

    if (srtFile) {
      const srtText = await srtFile.text();
      const parsed = parseSrtContent(srtText, mediaId);
      if (parsed.length > 0) segments = parsed;
    }

    const newMaterial: ListeningMaterial = {
      id: mediaId,
      title: (audioFile?.name || srtFile?.name || '本地精听素材').replace(/\.[^.]+$/, ''),
      subtitle: srtFile ? `本地导入 · 已解析 ${segments.length} 句 SRT 字幕` : '本地音频素材',
      category: '个人导入 · 精听',
      level: '自定义',
      accent: 'US',
      duration_sec: Math.max(15, Math.round((segments[segments.length - 1]?.end_ms || 15000) / 1000)),
      audio_url: audioFile ? URL.createObjectURL(audioFile) : null,
      is_official: false,
      segments,
    };

    setMaterials((prev) => [newMaterial, ...prev]);
    setSelectedId(mediaId);
    setActiveSeq(0);
    showToast(`成功导入本地素材《${newMaterial.title}》`);
  };

  // 为挖空模式自动挖掉长度 >= 6 的核心实词
  const clozeWords = useMemo(() => {
    if (!currentSegment) return [];
    return currentSegment.en_text.split(' ').map((token, idx) => {
      const clean = token.replace(/[^a-zA-Z]/g, '');
      const isBlank =
        clean.length >= 6 &&
        (currentSegment.key_words.some((k) => k.toLowerCase() === clean.toLowerCase()) ||
          idx % 4 === 2);
      return { token, clean, isBlank, idx };
    });
  }, [currentSegment]);

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5 lg:grid-cols-12">
      {/* 左侧素材库 + 本地导入 */}
      <aside className="space-y-3 lg:col-span-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">精听素材库</h2>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100">
            <Upload className="h-3.5 w-3.5" />
            导入音频/SRT
            <input
              type="file"
              multiple
              accept=".mp3,.wav,.m4a,.ogg,.srt,.txt"
              onChange={handleImportLocal}
              className="hidden"
            />
          </label>
        </div>

        <div className="space-y-2">
          {materials.map((m) => {
            const active = m.id === currentMaterial?.id;
            return (
              <button
                key={m.id}
                onClick={() => {
                  PlatformBridge.stopSpeaking();
                  setSelectedId(m.id);
                  setActiveSeq(0);
                  setIsPlaying(false);
                  setDictationInput('');
                  setDictationResult(null);
                  setClozeAnswers({});
                  setClozeChecked(false);
                }}
                className={`w-full rounded-xl border p-3.5 text-left transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/70 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                  <span>{m.category}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                    {m.accent} · {m.level}
                  </span>
                </div>
                <div className="mt-1 line-clamp-1 text-sm font-semibold text-slate-900">
                  {m.title}
                </div>
                <div className="mt-0.5 line-clamp-1 text-xs text-slate-500">{m.subtitle}</div>
              </button>
            );
          })}
        </div>

        {/* 桌面快捷键提示 */}
        <div className="hidden rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600 lg:block">
          <div className="mb-2 font-semibold text-slate-800">桌面精听快捷键</div>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span>播放 / 暂停</span>
              <span className="kbd-chip">Space</span>
            </div>
            <div className="flex justify-between">
              <span>上 / 下一句</span>
              <span>
                <span className="kbd-chip">←</span> <span className="kbd-chip">→</span>
              </span>
            </div>
            <div className="flex justify-between">
              <span>重播当前句</span>
              <span className="kbd-chip">R</span>
            </div>
            <div className="flex justify-between">
              <span>切换盲听/字幕</span>
              <span className="kbd-chip">Tab</span>
            </div>
          </div>
        </div>
      </aside>

      {/* 中间精听 / 听写 / 挖空主控区 */}
      <section className="space-y-4 lg:col-span-6">
        {currentMaterial && (
          <>
            {currentMaterial.audio_url && (
              <audio
                ref={audioRef}
                src={currentMaterial.audio_url}
                onTimeUpdate={(e) => {
                  if (!currentSegment) return;
                  const ms = e.currentTarget.currentTime * 1000;
                  if (ms >= currentSegment.end_ms) {
                    if (loopSentence) {
                      e.currentTarget.currentTime = currentSegment.start_ms / 1000;
                    } else if (activeSeq + 1 < currentMaterial.segments.length) {
                      setActiveSeq(activeSeq + 1);
                    } else {
                      e.currentTarget.pause();
                      setIsPlaying(false);
                    }
                  }
                }}
              />
            )}

            {/* 顶部播放控制台 */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              {/* 科学四步精听法引导条 */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-2">
                <div className="flex flex-wrap items-center gap-1 text-[11px] font-semibold">
                  {(
                    [
                      [1, '① 盲听抓大意'],
                      [2, '② 逐句听写'],
                      [3, '③ 连读拆解/收词'],
                      [4, '④ 脱稿原速复听'],
                    ] as const
                  ).map(([step, label]) => (
                    <button
                      key={step}
                      onClick={() => applyFourStepStage(step)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        fourStepStage === step
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() =>
                    jumpToRetell(
                      currentMaterial.title,
                      currentMaterial.segments.map((s) => s.en_text).join(' '),
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <MessageSquareQuote className="h-3.5 w-3.5" />
                  听后 30 秒口语复述
                </button>
              </div>

              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-indigo-600 font-semibold">
                    <FileAudio className="h-4 w-4" />
                    <span>{currentMaterial.category}</span>
                  </div>
                  <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                    {currentMaterial.title}
                  </h2>
                </div>
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs font-medium">
                  {(
                    [
                      ['intensive', '逐句精听'],
                      ['dictation', '盲听听写'],
                      ['cloze', '挖空填空'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setModeTab(id)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        modeTab === id
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 模拟音频波形条 */}
              <div className="mt-4 flex h-10 items-end gap-1 rounded-xl bg-slate-50 px-3 py-2">
                {Array.from({ length: 42 }).map((_, i) => {
                  const pct = currentMaterial.segments.length
                    ? ((activeSeq + 1) / currentMaterial.segments.length) * 42
                    : 10;
                  const h = 24 + ((i * 37) % 68);
                  const activeBar = i <= pct;
                  return (
                    <div
                      key={i}
                      style={{ height: `${h}%` }}
                      className={`flex-1 rounded-full transition-all ${
                        activeBar
                          ? isPlaying
                            ? 'bg-indigo-600 animate-pulse'
                            : 'bg-indigo-500'
                          : 'bg-slate-200'
                      }`}
                    />
                  );
                })}
              </div>

              {/* 播控工具栏 */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={togglePlay}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    {isPlaying ? '暂停' : '播放当前句'}
                  </button>
                  <button
                    onClick={() => playSegment(activeSeq)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    复读
                  </button>
                  <button
                    onClick={() => setLoopSentence((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                      loopSentence
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    单句循环
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={playbackRate}
                    onChange={(e) => setPlaybackRate(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    {[0.6, 0.8, 1.0, 1.25, 1.5, 1.8].map((r) => (
                      <option key={r} value={r}>
                        {r}x 语速
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() =>
                      setSubtitleMode((m) =>
                        m === 'bilingual' ? 'en_only' : m === 'en_only' ? 'blind' : 'bilingual',
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {subtitleMode === 'blind' ? (
                      <EyeOff className="h-3.5 w-3.5 text-amber-600" />
                    ) : (
                      <Eye className="h-3.5 w-3.5 text-indigo-600" />
                    )}
                    {subtitleMode === 'bilingual'
                      ? '中英双语'
                      : subtitleMode === 'en_only'
                        ? '仅英文'
                        : '盲听模式'}
                  </button>
                </div>
              </div>
            </div>

            {/* 模式 1：逐句精听（支持点击任意单词触发 Qwen 查词 & 一键跳转口语跟读） */}
            {modeTab === 'intensive' && (
              <div className="space-y-2.5">
                {currentMaterial.segments.map((seg, idx) => {
                  const isActive = idx === activeSeq;
                  return (
                    <div
                      key={seg.id}
                      onClick={() => setActiveSeq(idx)}
                      className={`cursor-pointer rounded-2xl border p-4 transition ${
                        isActive
                          ? 'border-indigo-400 bg-white shadow-sm ring-2 ring-indigo-100'
                          : 'border-slate-200 bg-white/80 hover:border-slate-300'
                      }`}
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          第 {idx + 1} 句
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={(ev) => {
                              ev.stopPropagation();
                              playSegment(idx);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            朗读
                          </button>
                          <button
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleAnalyzeSegment(seg);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-1 text-xs font-medium text-teal-700 hover:bg-teal-100"
                          >
                            <Wand2 className="h-3.5 w-3.5" />
                            {analyzingSegId === seg.id
                              ? '拆解中...'
                              : analysisMap[seg.id]
                                ? '收起拆解'
                                : '连读/语法'}
                          </button>
                          <button
                            onClick={(ev) => {
                              ev.stopPropagation();
                              jumpToShadowing(seg.en_text);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100"
                          >
                            <Mic className="h-3.5 w-3.5" />
                            跟读打分
                          </button>
                        </div>
                      </div>

                      {subtitleMode === 'blind' ? (
                        <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-400">
                          盲听中 —— 按 <span className="kbd-chip">Tab</span> 显示字幕，或切换到「盲听听写」检验准确度
                        </div>
                      ) : (
                        <>
                          <p className="text-[15px] leading-relaxed font-medium text-slate-900">
                            {seg.en_text.split(' ').map((token, wIdx) => {
                              const clean = token.replace(/[^a-zA-Z'-]/g, '').toLowerCase();
                              const isKey = seg.key_words.some((k) => k.toLowerCase() === clean);
                              return (
                                <span key={wIdx}>
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      handleWordClick(token, seg.en_text, seg.id);
                                    }}
                                    className={`rounded px-0.5 transition hover:bg-indigo-100 hover:text-indigo-800 ${
                                      isKey ? 'underline decoration-teal-400 decoration-2 underline-offset-4' : ''
                                    }`}
                                  >
                                    {token}
                                  </button>{' '}
                                </span>
                              );
                            })}
                          </p>
                          {subtitleMode === 'bilingual' && (
                            <p className="mt-1.5 text-sm text-slate-500">{seg.zh_text}</p>
                          )}

                          {/* AI 连读弱读与句干语法拆解卡片 */}
                          {analysisMap[seg.id] && (
                            <div
                              onClick={(ev) => ev.stopPropagation()}
                              className="mt-3 space-y-2.5 rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-teal-900">
                                  连读与意群节奏（‿ 连读 / | 停顿）
                                </span>
                                <button
                                  onClick={() => PlatformBridge.speakEnglish(seg.en_text, 0.75)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-teal-700 shadow-2xs hover:bg-teal-100"
                                >
                                  <Volume2 className="h-3 w-3" />
                                  0.75x 慢速对比听
                                </button>
                              </div>
                              <div className="rounded-lg bg-white px-3 py-2 font-mono text-[13px] font-semibold text-indigo-900">
                                {analysisMap[seg.id].linking_marked}
                              </div>
                              <div className="space-y-1">
                                {analysisMap[seg.id].phonetic_tips.map((tip, tIdx) => (
                                  <div key={tIdx} className="text-slate-700">
                                    <span className="mr-1.5 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                                      {tip.rule}
                                    </span>
                                    <strong className="text-slate-900">{tip.pattern}</strong>：{tip.tip_zh}
                                  </div>
                                ))}
                              </div>
                              <div className="border-t border-teal-200/70 pt-2 text-slate-700">
                                <div>
                                  <strong className="text-slate-900">核心主干：</strong>
                                  {analysisMap[seg.id].sentence_structure.core_clause}
                                </div>
                                <div className="mt-0.5 text-slate-600">
                                  {analysisMap[seg.id].sentence_structure.grammar_note_zh}
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 模式 2：逐句盲听听写 + Rust LCS Diff 比对 */}
            {modeTab === 'dictation' && currentSegment && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      第 {activeSeq + 1} 句 · 逐句听写训练
                    </h3>
                    <p className="text-xs text-slate-500">
                      点击上方“播放当前句”听音后输入完整英文，Rust 核心引擎将逐词标出拼写错误与漏词。
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => {
                        setActiveSeq(Math.max(0, activeSeq - 1));
                        setDictationInput('');
                        setDictationResult(null);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600"
                    >
                      上一句
                    </button>
                    <button
                      onClick={() => {
                        setActiveSeq(Math.min(currentMaterial.segments.length - 1, activeSeq + 1));
                        setDictationInput('');
                        setDictationResult(null);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600"
                    >
                      下一句
                    </button>
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={dictationInput}
                  onChange={(e) => setDictationInput(e.target.value)}
                  placeholder="听完音频后在此键入你听到的英文句子..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">中文提示：{currentSegment.zh_text}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleHintNextDictationWord}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Lightbulb className="h-3.5 w-3.5" />
                      提示下一词首字母
                    </button>
                    <button
                      onClick={handleCheckDictation}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      核对听写结果
                    </button>
                  </div>
                </div>

                {dictationHintText && (
                  <div className="rounded-xl bg-amber-50/80 px-3.5 py-2 text-xs font-semibold text-amber-900">
                    {dictationHintText}
                  </div>
                )}

                {dictationResult && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        听写准确率：
                        <strong className="ml-1 text-base text-indigo-700">
                          {dictationResult.accuracy_percent}%
                        </strong>
                        （{dictationResult.correct_count}/{dictationResult.total_expected} 词）
                      </span>
                      <div className="flex gap-2 text-[11px]">
                        <span className="text-emerald-700">● 正确</span>
                        <span className="text-amber-700">● 拼写有误</span>
                        <span className="text-rose-700">● 漏词</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-sm">
                      {dictationResult.tokens.map((t, i) => {
                        if (t.status === 'correct') {
                          return (
                            <span key={i} className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-900">
                              {t.expected}
                            </span>
                          );
                        }
                        if (t.status === 'typo') {
                          return (
                            <span key={i} className="rounded-md bg-amber-100 px-2 py-0.5 text-amber-900">
                              <s className="opacity-60">{t.actual}</s> → <strong>{t.expected}</strong>
                            </span>
                          );
                        }
                        if (t.status === 'missing') {
                          return (
                            <span key={i} className="rounded-md bg-rose-100 px-2 py-0.5 text-rose-800">
                              [漏: {t.expected}]
                            </span>
                          );
                        }
                        return (
                          <span key={i} className="rounded-md bg-slate-200 px-2 py-0.5 text-slate-600 line-through">
                            {t.actual}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 模式 3：核心词挖空填空 */}
            {modeTab === 'cloze' && currentSegment && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    第 {activeSeq + 1} 句 · 高频实词挖空精听
                  </h3>
                  <button
                    onClick={() => {
                      setClozeAnswers({});
                      setClozeChecked(false);
                    }}
                    className="text-xs font-medium text-indigo-600 hover:underline"
                  >
                    重置本题
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-y-2.5 text-[15px] leading-loose text-slate-900">
                  {clozeWords.map((item) => {
                    if (!item.isBlank) {
                      return (
                        <span key={item.idx} className="mr-1.5">
                          {item.token}
                        </span>
                      );
                    }
                    const userVal = (clozeAnswers[item.idx] || '').trim();
                    const isRight = userVal.toLowerCase() === item.clean.toLowerCase();
                    return (
                      <span key={item.idx} className="mr-1.5 inline-flex items-center gap-1">
                        <input
                          type="text"
                          value={clozeAnswers[item.idx] || ''}
                          onChange={(e) =>
                            setClozeAnswers((prev) => ({ ...prev, [item.idx]: e.target.value }))
                          }
                          placeholder={`${item.clean[0]}___`}
                          className={`w-28 rounded-lg border px-2 py-0.5 text-sm font-semibold outline-none ${
                            !clozeChecked
                              ? 'border-indigo-300 bg-indigo-50/40 focus:border-indigo-600'
                              : isRight
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                                : 'border-rose-400 bg-rose-50 text-rose-800'
                          }`}
                        />
                        {clozeChecked && !isRight && (
                          <span className="text-xs font-bold text-emerald-700">({item.clean})</span>
                        )}
                      </span>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs text-slate-500">{currentSegment.zh_text}</span>
                  <button
                    onClick={() => setClozeChecked(true)}
                    className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    检查填空
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* 右侧 Qwen-Turbo 语境查词与一键生词本面板 */}
      <aside className="lg:col-span-3">
        <div className="sticky top-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              <span>语境智能词典</span>
            </div>
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
              Qwen-Turbo
            </span>
          </div>

          {!lookupResult && !lookupLoading && (
            <div className="rounded-xl bg-slate-50 p-5 text-center text-xs leading-relaxed text-slate-500">
              在左侧字幕中<strong>点击任意英文单词</strong>，立即结合当前句子生成精准语境释义，并支持一键收藏到 FSRS 生词本。
            </div>
          )}

          {lookupLoading && (
            <div className="rounded-xl bg-slate-50 p-5 text-center text-xs text-indigo-600">
              正在通过 Qwen-Turbo 结合原句解析词义...
            </div>
          )}

          {lookupResult && !lookupLoading && (
            <div className="space-y-3">
              <div>
                <div className="text-lg font-bold text-slate-900">{lookupResult.word}</div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() =>
                      PlatformBridge.speakWord(lookupResult.word, 'US', lookupResult.audio_us_url, 0.92)
                    }
                    className="flex flex-col items-start rounded-xl border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-left text-indigo-900 hover:bg-indigo-100"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                      <Volume2 className="h-3 w-3 text-indigo-600" />
                      美音 {lookupResult.audio_us_url ? '· 真人' : ''}
                    </span>
                    <span className="font-mono text-[11px]">{lookupResult.phonetic_us}</span>
                  </button>
                  <button
                    onClick={() =>
                      PlatformBridge.speakWord(lookupResult.word, 'UK', lookupResult.audio_uk_url, 0.92)
                    }
                    className="flex flex-col items-start rounded-xl border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-left text-teal-900 hover:bg-teal-100"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                      <Volume2 className="h-3 w-3 text-teal-600" />
                      英音 {lookupResult.audio_uk_url ? '· 真人' : ''}
                    </span>
                    <span className="font-mono text-[11px]">
                      {lookupResult.phonetic_uk || lookupResult.phonetic_us}
                    </span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-indigo-50/60 p-3 text-xs leading-relaxed text-slate-800">
                <div className="mb-1 font-semibold text-indigo-800">当前语境释义</div>
                {lookupResult.contextual_meaning_zh}
              </div>

              {lookupResult.memory_tip && (
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">助记技巧：</span>
                  {lookupResult.memory_tip}
                </div>
              )}

              {lookupResult.collocations.length > 0 && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-slate-800">地道搭配</div>
                  <div className="flex flex-wrap gap-1.5">
                    {lookupResult.collocations.map((c, idx) => (
                      <span
                        key={idx}
                        className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>引擎：{lookupResult.model_used}</span>
                {lookupResult.cached && <span className="text-emerald-600 font-medium">缓存命中 · 0 算力</span>}
              </div>

              <button
                onClick={handleSaveWord}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-700"
              >
                <BookmarkPlus className="h-4 w-4" />
                加入 FSRS 生词本（绑定原句）
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
