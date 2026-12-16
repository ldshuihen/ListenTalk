import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ClipboardPaste,
  Eye,
  FileText,
  MessageSquareQuote,
  Mic,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ContextLookupResponse,
  DocumentItem,
  SpeechAnalysisResponse,
  WordMasteryEntry,
} from '@listentalk/shared-types';
import {
  PlatformBridge,
  formatTtsProviderLabel,
  type TtsConfigView,
  type TtsPlaybackMeta,
  type TtsProviderId,
} from '../../platform/bridge';
import {
  parseDocumentIntoParagraphs,
  parseImportedDocument,
  tokenizeSentenceForClick,
} from '../../platform/documentParser';
import { useAppStore } from '../../store/useAppStore';

// 高频基础停用词不计入“陌生新词”干扰视觉
const BASIC_STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from',
  'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'would', 'can', 'could', 'should', 'may', 'might', 'it', 'its', 'this', 'that',
  'these', 'those', 'i', 'you', 'he', 'she', 'we', 'they', 'my', 'your', 'his', 'her', 'our',
  'their', 'not', 'no', 'so', 'if', 'when', 'while', 'than', 'then', 'into', 'out', 'up', 'about',
  'one', 'two', 'more', 'most', 'just', 'also', 'all', 'any', 'each', 'how', 'what', 'who', 'over',
]);

export function DocumentReaderView() {
  const {
    jumpToShadowing,
    jumpToRetell,
    readerFocusDocId,
    clearReaderFocus,
    showToast,
    refreshGlobalData,
  } = useAppStore();

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [importing, setImporting] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // FSRS 词库掌握度自动染色（LingQ 风格）
  const [masteryMap, setMasteryMap] = useState<Record<string, WordMasteryEntry>>({});
  const [highlightMastery, setHighlightMastery] = useState<boolean>(true);

  // 当前句 AI 翻译与连读/长难句拆解
  const [sentenceAnalysis, setSentenceAnalysis] = useState<SpeechAnalysisResponse | null>(null);
  const [analyzingSentence, setAnalyzingSentence] = useState<boolean>(false);

  // 粘贴文本新建文档弹窗
  const [pasteOpen, setPasteOpen] = useState<boolean>(false);
  const [pasteTitle, setPasteTitle] = useState<string>('');
  const [pasteContent, setPasteContent] = useState<string>('');

  // 全文朗读播控状态
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(0);
  const [isPlayingDoc, setIsPlayingDoc] = useState<boolean>(false);
  const [loopSentence, setLoopSentence] = useState<boolean>(false);
  const [rate, setRate] = useState<number>(1.0);
  const [accent, setAccent] = useState<'US' | 'UK'>('US');
  const [spokenCharIdx, setSpokenCharIdx] = useState<number>(-1);

  // 点击单词发音 + Qwen 语境查词状态
  const [clickedWordKey, setClickedWordKey] = useState<string | null>(null);
  const [clickedSentenceText, setClickedSentenceText] = useState<string>('');
  const [pendingWordLabel, setPendingWordLabel] = useState<string>('');
  const [lookupLoading, setLookupLoading] = useState<boolean>(false);
  const [lookupResult, setLookupResult] = useState<ContextLookupResponse | null>(null);
  const [voiceCaps, setVoiceCaps] = useState(() => PlatformBridge.getVoiceCapabilities());
  const [ttsConfigView, setTtsConfigView] = useState<TtsConfigView | null>(null);
  const [activeTtsProvider, setActiveTtsProvider] = useState<TtsProviderId>(() =>
    PlatformBridge.getActiveTtsProvider(),
  );
  const [lastPlaybackMeta, setLastPlaybackMeta] = useState<TtsPlaybackMeta | null>(null);
  const [switchingTts, setSwitchingTts] = useState<boolean>(false);

  const sentenceRefs = useRef<Record<number, HTMLSpanElement | null>>({});
  const playSessionRef = useRef<number>(0);
  const lookupSeqRef = useRef<number>(0);
  const loopRef = useRef(loopSentence);
  const rateRef = useRef(rate);
  const accentRef = useRef(accent);
  loopRef.current = loopSentence;
  rateRef.current = rate;
  accentRef.current = accent;

  const loadMastery = async () => {
    try {
      const entries = await PlatformBridge.listMasteryEntries();
      const map: Record<string, WordMasteryEntry> = {};
      for (const e of entries) {
        map[e.lemma.toLowerCase()] = e;
      }
      setMasteryMap(map);
    } catch {
      // 静默兜底
    }
  };

  const loadDocuments = async (preferSelectId?: string) => {
    const list = await PlatformBridge.listDocuments();
    setDocuments(list);
    if (preferSelectId && list.some((d) => d.id === preferSelectId)) {
      setSelectedId(preferSelectId);
    } else if (!selectedId && list.length > 0) {
      setSelectedId(list[0].id);
    } else if (list.length > 0 && !list.some((d) => d.id === selectedId)) {
      setSelectedId(list[0].id);
    }
  };

  useEffect(() => {
    loadDocuments(readerFocusDocId ?? undefined);
    loadMastery();
    PlatformBridge.getTtsConfig()
      .then((view) => {
        setTtsConfigView(view);
        setActiveTtsProvider(view.config.active_provider);
      })
      .catch(() => {
        setActiveTtsProvider(PlatformBridge.getActiveTtsProvider());
      });
    setVoiceCaps(PlatformBridge.getVoiceCapabilities());
    const timer = window.setTimeout(() => {
      setVoiceCaps(PlatformBridge.getVoiceCapabilities());
    }, 600);
    if (readerFocusDocId) {
      clearReaderFocus();
    }
    return () => {
      window.clearTimeout(timer);
      playSessionRef.current++;
      PlatformBridge.stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readerFocusDocId]);

  const currentDoc = useMemo(
    () => documents.find((d) => d.id === selectedId) ?? documents[0] ?? null,
    [documents, selectedId],
  );

  const { paragraphs, flatSentences } = useMemo(
    () => parseDocumentIntoParagraphs(currentDoc?.content ?? ''),
    [currentDoc?.content],
  );

  // 计算本篇文档的 FSRS 词库掌握统计（已掌握 / 学习中 / 顽固错词 / 未收录新词）
  const docReadability = useMemo(() => {
    const uniqueWords = new Set<string>();
    for (const s of flatSentences) {
      for (const tok of tokenizeSentenceForClick(s.text)) {
        if (tok.isWord && tok.cleanWord.length >= 3) {
          const lower = tok.cleanWord.toLowerCase();
          if (!BASIC_STOP_WORDS.has(lower)) uniqueWords.add(lower);
        }
      }
    }
    let mastered = 0;
    let learning = 0;
    let leech = 0;
    let unknown = 0;

    uniqueWords.forEach((w) => {
      const m = masteryMap[w];
      if (!m) {
        unknown++;
      } else if (m.lapses >= 2) {
        leech++;
      } else if (m.state === 2 && m.stability >= 7) {
        mastered++;
      } else {
        learning++;
      }
    });

    const total = uniqueWords.size || 1;
    const knownPct = Math.round(((mastered + learning) / total) * 100);
    return { total: uniqueWords.size, mastered, learning, leech, unknown, knownPct };
  }, [flatSentences, masteryMap]);

  const stopPlayback = () => {
    playSessionRef.current++;
    PlatformBridge.stopSpeaking();
    setIsPlayingDoc(false);
    setSpokenCharIdx(-1);
  };

  const playFromSentence = (startIdx: number) => {
    if (flatSentences.length === 0) return;
    const bounded = Math.max(0, Math.min(flatSentences.length - 1, startIdx));
    const sessionId = ++playSessionRef.current;

    const speakNext = (idx: number) => {
      if (playSessionRef.current !== sessionId) return;
      const sentence = flatSentences[idx];
      if (!sentence) {
        setIsPlayingDoc(false);
        setSpokenCharIdx(-1);
        return;
      }

      setActiveSentenceIdx(idx);
      setIsPlayingDoc(true);
      setSpokenCharIdx(0);
      sentenceRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });

      // 预加载下一句音频到前端缓存，避免在线 TTS 切句停顿
      const nextSent = flatSentences[idx + 1];
      if (nextSent && !loopRef.current) {
        PlatformBridge.prefetchEnglish(nextSent.text, accentRef.current, rateRef.current);
      }

      PlatformBridge.speakEnglish(
        sentence.text,
        rateRef.current,
        accentRef.current,
        () => {
          if (playSessionRef.current !== sessionId) return;
          setSpokenCharIdx(-1);
          if (loopRef.current) {
            speakNext(idx);
          } else if (idx + 1 < flatSentences.length) {
            speakNext(idx + 1);
          } else {
            setIsPlayingDoc(false);
          }
        },
        (charIdx) => {
          if (playSessionRef.current !== sessionId) return;
          setSpokenCharIdx(charIdx);
        },
        (meta) => {
          if (playSessionRef.current !== sessionId) return;
          setLastPlaybackMeta(meta);
        },
      );
    };

    speakNext(bounded);
  };

  const togglePlayDocument = () => {
    if (isPlayingDoc) {
      stopPlayback();
    } else {
      playFromSentence(activeSentenceIdx);
    }
  };

  const handleAnalyzeActiveSentence = async () => {
    const activeSent = flatSentences[activeSentenceIdx];
    if (!activeSent) return;
    setAnalyzingSentence(true);
    try {
      const res = await PlatformBridge.analyzeSpeech(activeSent.text);
      setSentenceAnalysis(res);
      await refreshGlobalData();
    } catch (err) {
      showToast(`拆解失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
    } finally {
      setAnalyzingSentence(false);
    }
  };

  const handleWordClick = async (
    word: string,
    sentenceText: string,
    sentenceIdx: number,
    tokenKey: string,
  ) => {
    if (isPlayingDoc) {
      stopPlayback();
    }
    const seq = ++lookupSeqRef.current;
    setActiveSentenceIdx(sentenceIdx);
    setClickedWordKey(tokenKey);
    setClickedSentenceText(sentenceText);
    setPendingWordLabel(word);
    setLookupResult(null);
    setLookupLoading(true);

    try {
      const res = await PlatformBridge.contextLookup(word, sentenceText);
      if (seq !== lookupSeqRef.current) return;
      setLookupResult(res);
      const activeAcc = accentRef.current;
      const targetAudio = activeAcc === 'UK' ? res.audio_uk_url : res.audio_us_url;
      PlatformBridge.speakWord(res.word, activeAcc, targetAudio, Math.min(1.0, rateRef.current), (meta) => {
        setLastPlaybackMeta(meta);
      });
    } catch {
      if (seq !== lookupSeqRef.current) return;
      PlatformBridge.speakEnglish(word, Math.min(1.0, rateRef.current), accentRef.current);
      const localKnown = masteryMap[word.toLowerCase()];
      setLookupResult({
        model_used: localKnown ? 'local-fsrs-vocab' : 'local-pronunciation',
        word,
        phonetic_us: localKnown?.phonetic_us || '/.../',
        phonetic_uk: localKnown?.phonetic_us || '/.../',
        audio_us_url: null,
        audio_uk_url: null,
        contextual_meaning_zh:
          localKnown?.meaning_zh ||
          '已播放单词读音；启动后端服务后可同步展示 Qwen-Turbo 语境精讲与真人口音音频。',
        grammar_role: localKnown ? `词书《${localKnown.wordbook}》在学词` : '文档选中词汇',
        memory_tip: '可点击上方「美音 / 英音」反复跟读发音，或一键加入生词本复习。',
        collocations: [],
        cached: false,
      });
    } finally {
      if (seq === lookupSeqRef.current) {
        setLookupLoading(false);
      }
    }
  };

  const handleAccentSwitch = (nextAccent: 'US' | 'UK', replayWord = false) => {
    setAccent(nextAccent);
    accentRef.current = nextAccent;
    if (isPlayingDoc) {
      playFromSentence(activeSentenceIdx);
      return;
    }
    if (replayWord && lookupResult) {
      const targetAudio =
        nextAccent === 'UK' ? lookupResult.audio_uk_url : lookupResult.audio_us_url;
      PlatformBridge.speakWord(lookupResult.word, nextAccent, targetAudio, 0.92, (meta) => {
        setLastPlaybackMeta(meta);
      });
    }
  };

  const handleQuickSwitchTtsProvider = async (nextId: TtsProviderId) => {
    setSwitchingTts(true);
    try {
      const baseCfg = ttsConfigView?.config ?? {
        active_provider: activeTtsProvider,
        fallback_provider: 'browser_local' as TtsProviderId,
        us_voice: 'baidu-en (美音)',
        uk_voice: 'baidu-uk (英音)',
        cache_enabled: true,
      };
      const meta = ttsConfigView?.providers.find((p) => p.id === nextId);
      const nextFallback =
        baseCfg.fallback_provider === nextId
          ? nextId === 'baidu_tts'
            ? 'browser_local'
            : 'baidu_tts'
          : baseCfg.fallback_provider;
      const updated = await PlatformBridge.updateTtsConfig({
        ...baseCfg,
        active_provider: nextId,
        fallback_provider: nextFallback,
        us_voice: meta?.us_voices[0] || baseCfg.us_voice,
        uk_voice: meta?.uk_voices[0] || baseCfg.uk_voice,
      });
      setTtsConfigView(updated);
      setActiveTtsProvider(updated.config.active_provider);
      setLastPlaybackMeta(null);
      showToast(`已实时切换文档音源：${formatTtsProviderLabel(updated.config.active_provider)}`);
      if (isPlayingDoc) {
        playFromSentence(activeSentenceIdx);
      }
    } catch (err) {
      showToast(`切换音源失败：${err instanceof Error ? err.message : '请确认后端服务已重启'}`);
    } finally {
      setSwitchingTts(false);
    }
  };

  const handleSaveLookupWord = async () => {
    if (!lookupResult || !currentDoc) return;
    try {
      await PlatformBridge.saveWordFromSegment({
        lemma: lookupResult.word,
        meaning_zh: lookupResult.contextual_meaning_zh,
        phonetic_us: lookupResult.phonetic_us,
        segment_id: `${currentDoc.id}-s${activeSentenceIdx}`,
        source_sentence: clickedSentenceText,
      });
      await Promise.all([loadMastery(), refreshGlobalData()]);
      showToast(`已将 "${lookupResult.word}" 连同文档原句加入 FSRS 生词本`);
    } catch (err) {
      showToast(`收藏失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const importFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setImporting(true);
    try {
      const parsed = await parseImportedDocument(file);
      const saved = await PlatformBridge.saveDocument({
        title: parsed.title,
        file_type: parsed.fileType,
        content: parsed.content,
      });
      stopPlayback();
      setActiveSentenceIdx(0);
      setLookupResult(null);
      setSentenceAnalysis(null);
      await loadDocuments(saved.id);
      showToast(`已导入文档《${saved.title}》（约 ${saved.word_count} 词），点击「播放全文」或点击任意单词即可朗读`);
    } catch (err) {
      showToast(`导入失败：${err instanceof Error ? err.message : '不支持的文档格式'}`);
    } finally {
      setImporting(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    await importFiles(files);
  };

  const handleCreatePastedDoc = async () => {
    if (!pasteContent.trim()) return;
    try {
      const saved = await PlatformBridge.saveDocument({
        title: pasteTitle.trim() || '粘贴英文文章',
        file_type: 'paste',
        content: pasteContent,
      });
      setPasteOpen(false);
      setPasteTitle('');
      setPasteContent('');
      stopPlayback();
      setActiveSentenceIdx(0);
      setLookupResult(null);
      setSentenceAnalysis(null);
      await loadDocuments(saved.id);
      showToast(`已创建文档《${saved.title}》`);
    } catch (err) {
      showToast(`保存失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleDeleteDoc = async (doc: DocumentItem) => {
    stopPlayback();
    await PlatformBridge.deleteDocument(doc.id);
    await loadDocuments();
    showToast(`已移除文档《${doc.title}》`);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pasteOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayDocument();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        playFromSentence(activeSentenceIdx + 1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        playFromSentence(activeSentenceIdx - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div
      className="mx-auto grid max-w-7xl grid-cols-1 gap-5 lg:grid-cols-12"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length > 0) importFiles(files);
      }}
    >
      {/* 左侧文档列表与导入入口 */}
      <aside className="space-y-3 lg:col-span-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">我的英文文档</h2>
          <span className="text-[11px] text-slate-400">{documents.length} 篇</span>
        </div>

        <div
          className={`rounded-2xl border-2 border-dashed p-3.5 text-center transition ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50'
              : 'border-slate-200 bg-white hover:border-indigo-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-600">拖拽文件到此处，或点击导入</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            支持 .txt / .md / .docx (Word) / .pdf
          </p>
          <div className="mt-3 flex gap-2">
            <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700">
              <Upload className="h-3.5 w-3.5" />
              {importing ? '解析中...' : '导入文档'}
              <input
                type="file"
                accept=".txt,.md,.docx,.pdf"
                disabled={importing}
                onChange={handleFileInputChange}
                className="hidden"
              />
            </label>
            <button
              onClick={() => setPasteOpen(true)}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              title="直接粘贴英文文本"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              粘贴
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {documents.map((doc) => {
            const active = doc.id === currentDoc?.id;
            return (
              <div
                key={doc.id}
                onClick={() => {
                  stopPlayback();
                  setSelectedId(doc.id);
                  setActiveSentenceIdx(0);
                  setClickedWordKey(null);
                  setLookupResult(null);
                  setSentenceAnalysis(null);
                }}
                className={`group cursor-pointer rounded-xl border p-3.5 transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/70 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                        {doc.file_type}
                      </span>
                      <span className="text-[11px] text-slate-400">{doc.word_count} 词</span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-sm font-semibold text-slate-900">
                      {doc.title}
                    </div>
                  </div>
                  <button
                    onClick={(ev) => {
                      ev.stopPropagation();
                      handleDeleteDoc(doc);
                    }}
                    className="rounded-lg p-1 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                    title="删除文档"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* 中间文档朗读播放器 + LingQ 风格 FSRS 染色正文 */}
      <section className="space-y-4 lg:col-span-6">
        {currentDoc ? (
          <>
            <div className="sticky top-0 z-10 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-xs backdrop-blur">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600">
                    <FileText className="h-4 w-4" />
                    <span>
                      第 {Math.min(activeSentenceIdx + 1, flatSentences.length)} /{' '}
                      {flatSentences.length} 句 · 词库覆盖率 {docReadability.knownPct}%
                    </span>
                  </div>
                  <h2 className="mt-0.5 truncate text-lg font-bold text-slate-900">
                    {currentDoc.title}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setHighlightMastery((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      highlightMastery
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    FSRS 染色
                  </button>
                  <button
                    onClick={() => jumpToRetell(currentDoc.title, currentDoc.content)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <MessageSquareQuote className="h-3.5 w-3.5" />
                    读后复述
                  </button>
                </div>
              </div>

              {/* FSRS 文档可读性与生词染色图例 */}
              <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
                <span>
                  在学词：<strong className="text-amber-700">{docReadability.learning}</strong>
                </span>
                <span>
                  顽固错词：<strong className="text-rose-700">{docReadability.leech}</strong>
                </span>
                <span>
                  未收录新词：<strong className="text-sky-700">{docReadability.unknown}</strong>
                </span>
                <span className="ml-auto hidden sm:inline text-slate-400">
                  黄线=学习中 · 红线=易忘词 · 蓝虚线=陌生词
                </span>
              </div>

              {/* 播放进度条 */}
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-500 transition-all duration-300"
                  style={{
                    width: `${
                      flatSentences.length > 0
                        ? ((activeSentenceIdx + 1) / flatSentences.length) * 100
                        : 0
                    }%`,
                  }}
                />
              </div>

              {/* 控制按钮组 */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={togglePlayDocument}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                  >
                    {isPlayingDoc ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    {isPlayingDoc ? '暂停朗读' : '播放全文'}
                  </button>
                  <button
                    onClick={() => {
                      stopPlayback();
                      setActiveSentenceIdx(0);
                    }}
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                    title="停止并回到开头"
                  >
                    <Square className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => playFromSentence(activeSentenceIdx - 1)}
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                    title="上一句 (←)"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => playFromSentence(activeSentenceIdx + 1)}
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                    title="下一句 (→)"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setLoopSentence((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      loopSentence
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    单句循环
                  </button>
                  <button
                    onClick={handleAnalyzeActiveSentence}
                    disabled={analyzingSentence}
                    className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {analyzingSentence ? '拆解中...' : '译句/长难句'}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex overflow-hidden rounded-lg border border-slate-200 text-xs font-semibold">
                    {(['US', 'UK'] as const).map((a) => (
                      <button
                        key={a}
                        onClick={() => handleAccentSwitch(a, Boolean(lookupResult && !isPlayingDoc))}
                        className={`px-2.5 py-1.5 transition ${
                          accent === a
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {a === 'US' ? '美音' : '英音'}
                      </button>
                    ))}
                  </div>

                  <select
                    value={rate}
                    onChange={(e) => setRate(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    {[0.6, 0.75, 0.9, 1.0, 1.15, 1.3, 1.5, 1.8].map((r) => (
                      <option key={r} value={r}>
                        {r}x
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 实时音源快捷切换 + 实际命中状态反馈条 */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                    <Volume2 className="h-3.5 w-3.5 text-indigo-600" />
                    当前音源：
                  </span>
                  <select
                    value={activeTtsProvider}
                    disabled={switchingTts}
                    onChange={(e) => handleQuickSwitchTtsProvider(e.target.value as TtsProviderId)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800"
                  >
                    {(
                      ttsConfigView?.providers ?? [
                        { id: 'baidu_tts' as TtsProviderId, name: '百度双口音语音（免 Key 整句推荐）', configured: true, supports_sentences: true },
                        { id: 'aliyun_tts' as TtsProviderId, name: '阿里云百炼 Qwen-TTS', configured: false, supports_sentences: true },
                        { id: 'azure_tts' as TtsProviderId, name: '微软 Azure Neural TTS', configured: false, supports_sentences: true },
                        { id: 'youdao_dict' as TtsProviderId, name: '有道词典双口音（仅单词）', configured: true, supports_sentences: false },
                        { id: 'wiktionary' as TtsProviderId, name: 'Wiktionary 真人录音（仅单词）', configured: true, supports_sentences: false },
                        { id: 'browser_local' as TtsProviderId, name: '本机系统语音（离线）', configured: true, supports_sentences: true },
                      ]
                    ).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {!p.configured ? ' [未配Key]' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {lastPlaybackMeta ? (
                    lastPlaybackMeta.fallback_from ? (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800">
                        实际发声：{formatTtsProviderLabel(lastPlaybackMeta.provider_used)}（由{' '}
                        {formatTtsProviderLabel(lastPlaybackMeta.fallback_from)} 自动回退
                        {lastPlaybackMeta.fallback_reason
                          ? `：${lastPlaybackMeta.fallback_reason}`
                          : ''}
                        ）
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">
                        实际发声：{formatTtsProviderLabel(lastPlaybackMeta.provider_used)} ·{' '}
                        {accent === 'UK' ? '英音' : '美音'} · {lastPlaybackMeta.cache_status}
                      </span>
                    )
                  ) : (
                    <span className="text-slate-500">
                      点击「播放全文」或任意单词，此处将实时显示真实发声引擎
                    </span>
                  )}
                </div>
              </div>

              {accent === 'UK' &&
                !voiceCaps.hasUKVoice &&
                activeTtsProvider === 'browser_local' && (
                  <div className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
                    当前音源为「本机系统语音」，本机未装 Windows 英音包。请在上方下拉框直接切换为<strong>「百度双口音语音（免 Key 整句推荐）」</strong>、Azure Neural 或阿里云百炼语音，立即听纯正全文英音！
                  </div>
                )}
            </div>

            {/* 当前句 AI 中文翻译 + 连读/长难句语法主干面板 */}
            {sentenceAnalysis && (
              <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-teal-900">
                    第 {activeSentenceIdx + 1} 句 · AI 连读与长难句语法拆解
                  </span>
                  <button
                    onClick={() => setSentenceAnalysis(null)}
                    className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="rounded-xl bg-white p-3 font-mono text-[13px] font-semibold text-indigo-900">
                  {sentenceAnalysis.linking_marked}
                </div>
                <div className="text-slate-800">
                  <strong>中文精译：</strong>
                  {sentenceAnalysis.translation_zh}
                </div>
                <div className="text-slate-700">
                  <strong>句子主干：</strong>
                  {sentenceAnalysis.sentence_structure.core_clause}
                </div>
                <div className="flex flex-wrap gap-2">
                  {sentenceAnalysis.phonetic_tips.map((t, i) => (
                    <span
                      key={i}
                      className="rounded-lg bg-white px-2.5 py-1 text-[11px] text-slate-700 shadow-2xs"
                    >
                      <strong className="text-teal-700">{t.rule}</strong> · {t.pattern}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* 文档正文阅读区 */}
            <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 text-xs text-slate-400">
                <span>提示：点击任意英文单词立即发音并查词；点击句首 ▶ 从该句开始连播。</span>
                <span className="hidden sm:inline">
                  <span className="kbd-chip">Space</span> 播/停
                </span>
              </div>

              {paragraphs.map((para) => (
                <p
                  key={para.paragraphIndex}
                  className="text-[16.5px] leading-[1.95] text-slate-800"
                >
                  {para.sentences.map((sent) => {
                    const isSentenceActive = sent.index === activeSentenceIdx;
                    const tokens = tokenizeSentenceForClick(sent.text);

                    return (
                      <span
                        key={sent.index}
                        ref={(el) => {
                          sentenceRefs.current[sent.index] = el;
                        }}
                        className={`mr-1.5 inline rounded-lg px-1 py-0.5 transition-colors ${
                          isSentenceActive
                            ? isPlayingDoc
                              ? 'bg-indigo-50 ring-1 ring-indigo-200'
                              : 'bg-slate-100/80'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => playFromSentence(sent.index)}
                          title={`从第 ${sent.index + 1} 句开始朗读`}
                          className={`mr-1 inline-flex h-5 w-5 -translate-y-0.5 items-center justify-center rounded-full align-middle transition ${
                            isSentenceActive && isPlayingDoc
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-400 hover:bg-indigo-100 hover:text-indigo-700'
                          }`}
                        >
                          <Play className="h-2.5 w-2.5 fill-current" />
                        </button>

                        {tokens.map((tok, tIdx) => {
                          if (!tok.isWord) {
                            return <span key={tIdx}>{tok.text}</span>;
                          }
                          const tokenKey = `${sent.index}-${tIdx}`;
                          const isClicked = clickedWordKey === tokenKey;
                          const isLiveSpoken =
                            isSentenceActive &&
                            isPlayingDoc &&
                            spokenCharIdx >= 0 &&
                            spokenCharIdx >= tok.startChar &&
                            spokenCharIdx < tok.endChar;

                          // FSRS 掌握度分级染色
                          let masteryCls = '';
                          if (highlightMastery && tok.cleanWord.length >= 3) {
                            const lower = tok.cleanWord.toLowerCase();
                            if (!BASIC_STOP_WORDS.has(lower)) {
                              const entry = masteryMap[lower];
                              if (!entry) {
                                masteryCls = 'underline decoration-sky-300/80 decoration-dotted underline-offset-4';
                              } else if (entry.lapses >= 2) {
                                masteryCls = 'bg-rose-50/80 underline decoration-rose-400 decoration-2 underline-offset-4';
                              } else if (!(entry.state === 2 && entry.stability >= 7)) {
                                masteryCls = 'bg-amber-50/80 underline decoration-amber-400 decoration-2 underline-offset-4';
                              }
                            }
                          }

                          return (
                            <button
                              key={tIdx}
                              type="button"
                              onClick={() =>
                                handleWordClick(tok.cleanWord, sent.text, sent.index, tokenKey)
                              }
                              title={`点击发音：${tok.cleanWord}`}
                              className={`cursor-pointer rounded px-0.5 font-normal transition ${
                                isLiveSpoken
                                  ? 'bg-indigo-600 font-semibold text-white'
                                  : isClicked
                                    ? 'bg-teal-100 font-semibold text-teal-900 ring-1 ring-teal-400'
                                    : `${masteryCls} hover:bg-indigo-100 hover:text-indigo-800`
                              }`}
                            >
                              {tok.text}
                            </button>
                          );
                        })}
                      </span>
                    );
                  })}
                </p>
              ))}
            </article>
          </>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            请从左侧导入一份英文文档（.txt / .md / .docx / .pdf）或粘贴文本开始朗读学习。
          </div>
        )}
      </section>

      {/* 右侧点击单词发音与语境精讲侧栏 */}
      <aside className="lg:col-span-3">
        <div className="sticky top-4 space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Volume2 className="h-4 w-4 text-teal-600" />
                <span>点词发音与精讲</span>
              </div>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                Qwen-Turbo
              </span>
            </div>

            {!lookupResult && !lookupLoading && (
              <div className="rounded-xl bg-slate-50 p-5 text-center text-xs leading-relaxed text-slate-500">
                在文档正文中<strong>点击任意一个英文单词</strong>，软件会立即朗读它的标准发音，并结合当前句子解析释义，一键收入 FSRS 生词本。
              </div>
            )}

            {lookupLoading && (
              <div className="rounded-xl bg-slate-50 p-5 text-center text-xs text-indigo-600">
                正在获取 <strong>{pendingWordLabel}</strong> 的美/英双音标与真人口音音频...
              </div>
            )}

            {lookupResult && !lookupLoading && (
              <div className="space-y-3">
                <div>
                  <div className="text-xl font-extrabold text-slate-900">{lookupResult.word}</div>
                  {/* 美音 / 英音 实时双音标对照与真人口音一键对比 */}
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => handleAccentSwitch('US', true)}
                      className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition ${
                        accent === 'US'
                          ? 'border-indigo-400 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-200'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                        <Volume2 className="h-3.5 w-3.5 text-indigo-600" />
                        美音 {activeTtsProvider === 'wiktionary' && lookupResult.audio_us_url ? '· 真人' : ''}
                      </span>
                      <span className="mt-0.5 font-mono text-[11px] opacity-90">
                        {lookupResult.phonetic_us}
                      </span>
                    </button>
                    <button
                      onClick={() => handleAccentSwitch('UK', true)}
                      className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition ${
                        accent === 'UK'
                          ? 'border-teal-400 bg-teal-50 text-teal-900 ring-1 ring-teal-200'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-300'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                        <Volume2 className="h-3.5 w-3.5 text-teal-600" />
                        英音 {activeTtsProvider === 'wiktionary' && lookupResult.audio_uk_url ? '· 真人' : ''}
                      </span>
                      <span className="mt-0.5 font-mono text-[11px] opacity-90">
                        {lookupResult.phonetic_uk || lookupResult.phonetic_us}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-indigo-50/70 p-3 text-xs leading-relaxed text-slate-800">
                  <div className="mb-1 flex items-center gap-1 font-semibold text-indigo-800">
                    <Sparkles className="h-3.5 w-3.5" />
                    当前文档语境释义
                  </div>
                  {lookupResult.contextual_meaning_zh}
                </div>

                {lookupResult.memory_tip && (
                  <div className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">助记：</span>
                    {lookupResult.memory_tip}
                  </div>
                )}

                {lookupResult.collocations.length > 0 && (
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
                )}

                <div className="space-y-2 pt-1">
                  <button
                    onClick={handleSaveLookupWord}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-700"
                  >
                    <BookmarkPlus className="h-4 w-4" />
                    加入 FSRS 生词本（绑定原句）
                  </button>
                  {clickedSentenceText && (
                    <button
                      onClick={() => jumpToShadowing(clickedSentenceText)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                    >
                      <Mic className="h-3.5 w-3.5" />
                      将本句送去口语跟读打分
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* 粘贴文本创建文档弹窗 */}
      {pasteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">粘贴英文文章创建文档</h3>
              <button
                onClick={() => setPasteOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="文档标题（例如：经济学人精读 01）"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
            <textarea
              rows={8}
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder="在此粘贴任意英文段落、新闻、论文或演讲稿..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-sm leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setPasteOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                onClick={handleCreatePastedDoc}
                disabled={!pasteContent.trim()}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                保存并开始朗读
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
