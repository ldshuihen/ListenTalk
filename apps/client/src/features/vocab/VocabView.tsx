import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  BookText,
  CheckCircle2,
  Ear,
  FileUp,
  FolderPlus,
  Keyboard,
  Layers,
  PenTool,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  DueWordCard,
  PracticeMode,
  ReviewRating,
  SentenceGradingResponse,
  WordbookSummary,
  WordItem,
} from '@listentalk/shared-types';
import { PlatformBridge } from '../../platform/bridge';
import { useAppStore } from '../../store/useAppStore';
import { VocabImportModal } from './VocabImportModal';

type VocabTab = 'decks' | PracticeMode | 'audio_quiz' | 'wordbook';

const FALLBACK_DISTRACTORS = [
  '暂时搁置的；可替代的',
  '显而易见的；直截了当的',
  '逐步演变的；潜移默化的',
  '互相协作的；兼容并蓄的',
];

const ALL_BOOKS = '全部词书';
const DEFAULT_WORDBOOK = '默认单词本';
const BOOK_CATEGORIES = ['自定义', '考试冲刺', '职场商务', '外刊阅读', '生活口语'];

export function VocabView() {
  const { showToast, refreshGlobalData, openDocumentInReader } = useAppStore();

  const [tab, setTab] = useState<VocabTab>('decks');
  const [activeWordbook, setActiveWordbook] = useState<string>(ALL_BOOKS);
  const [practiceAllMode, setPracticeAllMode] = useState<boolean>(false);

  // 听音辨义（耳听选词）状态
  const [audioAccent, setAudioAccent] = useState<'US' | 'UK'>('US');
  const [selectedQuizChoice, setSelectedQuizChoice] = useState<string | null>(null);

  // AI 生成生词故事 & 批量补全词条状态
  const [storyLoading, setStoryLoading] = useState<boolean>(false);
  const [enrichLoading, setEnrichLoading] = useState<boolean>(false);

  const [wordbooks, setWordbooks] = useState<WordbookSummary[]>([]);
  const [dueCards, setDueCards] = useState<DueWordCard[]>([]);
  const [allWords, setAllWords] = useState<WordItem[]>([]);
  const [revealed, setRevealed] = useState<boolean>(false);
  const [startTs, setStartTs] = useState<number>(Date.now());
  const [lastOutcomeMsg, setLastOutcomeMsg] = useState<string | null>(null);

  // 弹窗状态：导入文档 / 新建单词本 / 手工添词
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false);
  const [importTargetBook, setImportTargetBook] = useState<string>(ALL_BOOKS);

  const [createBookOpen, setCreateBookOpen] = useState<boolean>(false);
  const [newBookName, setNewBookName] = useState<string>('');
  const [newBookCategory, setNewBookCategory] = useState<string>('自定义');
  const [newBookDesc, setNewBookDesc] = useState<string>('');

  const [addWordOpen, setAddWordOpen] = useState<boolean>(false);
  const [manualLemma, setManualLemma] = useState<string>('');
  const [manualPhonetic, setManualPhonetic] = useState<string>('');
  const [manualPhoneticUk, setManualPhoneticUk] = useState<string>('');
  const [manualPos, setManualPos] = useState<string>('n.');
  const [manualMeaning, setManualMeaning] = useState<string>('');
  const [manualMeaningEn, setManualMeaningEn] = useState<string>('');
  const [manualExample, setManualExample] = useState<string>('');
  const [manualExampleZh, setManualExampleZh] = useState<string>('');
  const [manualAudioUrl, setManualAudioUrl] = useState<string | null>(null);
  const [manualBook, setManualBook] = useState<string>('');
  const [manualEnriching, setManualEnriching] = useState<boolean>(false);

  // 听音拼写状态
  const [spellInput, setSpellInput] = useState<string>('');
  const [spellChecked, setSpellChecked] = useState<boolean>(false);

  // DeepSeek-V3 造句批改状态
  const [sentenceInput, setSentenceInput] = useState<string>('');
  const [gradingLoading, setGradingLoading] = useState<boolean>(false);
  const [gradingResult, setGradingResult] = useState<SentenceGradingResponse | null>(null);

  const loadData = useCallback(
    async (bookOverride?: string, includeFutureOverride?: boolean) => {
      const targetBook = bookOverride ?? activeWordbook;
      const includeFuture = includeFutureOverride ?? practiceAllMode;
      const [books, due, words] = await Promise.all([
        PlatformBridge.listWordbooks(),
        PlatformBridge.getDueCards(40, targetBook, includeFuture),
        PlatformBridge.listWords(),
      ]);
      setWordbooks(books);
      setDueCards(due);
      setAllWords(words);
      setRevealed(false);
      setSelectedQuizChoice(null);
      setSpellInput('');
      setSpellChecked(false);
      setSentenceInput('');
      setGradingResult(null);
      setStartTs(Date.now());
    },
    [activeWordbook, practiceAllMode],
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const current = dueCards[0];

  // 为「听音辨义」生成 4 个稳定打乱顺序的中文释义选项
  const audioQuizOptions = useMemo(() => {
    if (!current) return [];
    const correctMeaning = current.word.meaning_zh || '核心词汇';
    const pool = allWords
      .filter((w) => w.id !== current.word.id && w.meaning_zh && w.meaning_zh !== correctMeaning)
      .map((w) => w.meaning_zh);
    const distractors: string[] = [];
    for (const m of [...pool, ...FALLBACK_DISTRACTORS]) {
      if (!distractors.includes(m) && m !== correctMeaning) {
        distractors.push(m);
      }
      if (distractors.length >= 3) break;
    }
    const combined = [correctMeaning, ...distractors];
    // 根据 word.id 稳定排序避免每次重渲染跳动
    const seed = current.word.id
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return combined
      .map((label, idx) => ({ label, rank: (idx * 31 + seed) % 17 }))
      .sort((a, b) => a.rank - b.rank)
      .map((x) => x.label);
  }, [current, allWords]);

  useEffect(() => {
    if (tab === 'audio_quiz' && current) {
      setSelectedQuizChoice(null);
      PlatformBridge.speakEnglish(current.word.lemma, 0.9, audioAccent);
    }
  }, [tab, current?.word.id, audioAccent]);

  const handleGenerateVocabStory = async () => {
    const sourcePool = dueCards.length > 0 ? dueCards.map((d) => d.word.lemma) : filteredWords.map((w) => w.lemma);
    const targetWords = Array.from(new Set(sourcePool)).slice(0, 10);
    if (targetWords.length === 0) {
      showToast('当前单词本暂无词汇，请先导入或添加几个单词');
      return;
    }
    setStoryLoading(true);
    try {
      const story = await PlatformBridge.generateVocabStory(
        targetWords,
        activeWordbook === ALL_BOOKS ? '职场与日常微故事' : `${activeWordbook} 语境故事`,
      );
      const savedDoc = await PlatformBridge.saveDocument({
        title: `【生词故事】${story.title}`,
        file_type: 'md',
        content: `${story.story_en}\n\n${story.summary_zh ? `[Story Summary] ${story.summary_zh}` : ''}`.trim(),
      });
      await refreshGlobalData();
      showToast(`已串联 ${targetWords.length} 个生词生成短文并存入「文档朗读」，正在打开！`);
      openDocumentInReader(savedDoc.id);
    } catch (err) {
      showToast(`生成生词故事失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
    } finally {
      setStoryLoading(false);
    }
  };

  const handleEnrichCurrentWordbook = async () => {
    if (filteredWords.length === 0) return;
    const needEnrich = filteredWords.filter(
      (w) =>
        !w.phonetic_us ||
        w.phonetic_us === '/.../' ||
        !w.phonetic_uk ||
        !w.audio_us_url ||
        !w.example_en ||
        w.meaning_zh.includes('待补充') ||
        w.meaning_zh.startsWith('核心词汇 '),
    );
    const targets = (needEnrich.length > 0 ? needEnrich : filteredWords).slice(0, 40);
    setEnrichLoading(true);
    try {
      const res = await PlatformBridge.enrichWords(
        targets.map((w) => w.lemma),
        true,
      );
      const targetBook =
        activeWordbook === ALL_BOOKS ? targets[0].wordbook || DEFAULT_WORDBOOK : activeWordbook;
      await PlatformBridge.batchImportWords(
        res.items.map((it) => ({
          lemma: it.lemma,
          phonetic_us: it.phonetic_us,
          phonetic_uk: it.phonetic_uk,
          pos: it.pos,
          meaning_zh: it.meaning_zh,
          meaning_en: it.meaning_en,
          example_en: it.example_en,
          example_zh: it.example_zh,
          audio_us_url: it.audio_us_url ?? null,
          wordbook:
            activeWordbook === ALL_BOOKS
              ? filteredWords.find((fw) => fw.lemma.toLowerCase() === it.lemma.toLowerCase())
                  ?.wordbook || targetBook
              : targetBook,
        })),
        targetBook,
      );
      await Promise.all([loadData(), refreshGlobalData()]);
      showToast(`已更新 ${res.items.length} 个词条的美/英音标、发音音频、中文释义与例句（${res.model_used}）`);
    } catch (err) {
      showToast(`自动补全失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
    } finally {
      setEnrichLoading(false);
    }
  };

  const activeBookInfo = useMemo(
    () => wordbooks.find((b) => b.name === activeWordbook) ?? null,
    [wordbooks, activeWordbook],
  );

  const filteredWords = useMemo(
    () =>
      activeWordbook === ALL_BOOKS
        ? allWords
        : allWords.filter((w) => (w.wordbook || '未分类') === activeWordbook),
    [allWords, activeWordbook],
  );

  const existingBookNames = useMemo(() => wordbooks.map((b) => b.name), [wordbooks]);

  const handleSelectWordbook = (bookName: string, jumpToStudy = false) => {
    setActiveWordbook(bookName);
    setPracticeAllMode(false);
    setLastOutcomeMsg(null);
    if (jumpToStudy) {
      setTab('read');
    }
  };

  const handleCreateWordbook = async () => {
    if (!newBookName.trim()) return;
    try {
      const created = await PlatformBridge.createWordbook({
        name: newBookName.trim(),
        category: newBookCategory,
        description: newBookDesc.trim(),
      });
      setCreateBookOpen(false);
      setNewBookName('');
      setNewBookDesc('');
      setActiveWordbook(created.name);
      await loadData(created.name, false);
      showToast(`已新建单词本《${created.name}》，可直接导入词表文档或手工添词`);
    } catch (err) {
      showToast(`创建失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleDeleteWordbook = async (book: WordbookSummary) => {
    const ok = window.confirm(
      `确认删除单词本《${book.name}》吗？该单词本下的 ${book.total_words} 个词条与对应复习进度也将一并移除。`,
    );
    if (!ok) return;
    try {
      await PlatformBridge.deleteWordbook(book.name);
      const nextBook = activeWordbook === book.name ? ALL_BOOKS : activeWordbook;
      setActiveWordbook(nextBook);
      await Promise.all([loadData(nextBook, false), refreshGlobalData()]);
      showToast(`已删除单词本《${book.name}》`);
    } catch (err) {
      showToast(`删除失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleOpenAddWord = (bookName?: string) => {
    const defaultTarget =
      bookName && bookName !== ALL_BOOKS
        ? bookName
        : activeWordbook !== ALL_BOOKS
          ? activeWordbook
          : DEFAULT_WORDBOOK;
    setManualBook(defaultTarget);
    setAddWordOpen(true);
  };

  const handleAutoFillManualWord = async () => {
    const clean = manualLemma.trim();
    if (!clean) return;
    setManualEnriching(true);
    try {
      const res = await PlatformBridge.enrichWords([clean], true);
      const hit = res.items[0];
      if (hit) {
        setManualPhonetic(hit.phonetic_us);
        setManualPhoneticUk(hit.phonetic_uk);
        setManualPos(hit.pos || '词汇');
        setManualMeaning(hit.meaning_zh);
        setManualMeaningEn(hit.meaning_en || '');
        setManualExample(hit.example_en);
        setManualExampleZh(hit.example_zh);
        setManualAudioUrl(hit.audio_us_url ?? null);
        PlatformBridge.speakWord(hit.lemma, 'US', hit.audio_us_url, 0.92);
      }
    } catch (err) {
      showToast(`查词补全失败：${err instanceof Error ? err.message : '请先启动后端服务'}`);
    } finally {
      setManualEnriching(false);
    }
  };

  const handleAddManualWord = async () => {
    const clean = manualLemma.trim();
    if (!clean) return;
    const target = manualBook.trim() || DEFAULT_WORDBOOK;
    setManualEnriching(true);
    try {
      let phoneticUs = manualPhonetic.trim();
      let phoneticUk = manualPhoneticUk.trim();
      let pos = manualPos.trim();
      let meaningZh = manualMeaning.trim();
      let meaningEn = manualMeaningEn.trim();
      let exampleEn = manualExample.trim();
      let exampleZh = manualExampleZh.trim();
      let audioUsUrl = manualAudioUrl;

      // 若音标、中文释义或发音链接未填写，保存时自动联网补全
      if (!phoneticUs || !meaningZh || !audioUsUrl) {
        try {
          const res = await PlatformBridge.enrichWords([clean], true);
          const hit = res.items[0];
          if (hit) {
            phoneticUs = phoneticUs || hit.phonetic_us;
            phoneticUk = phoneticUk || hit.phonetic_uk;
            pos = pos && pos !== 'n.' ? pos : hit.pos || pos;
            meaningZh = meaningZh || hit.meaning_zh;
            meaningEn = meaningEn || hit.meaning_en;
            exampleEn = exampleEn || hit.example_en;
            exampleZh = exampleZh || hit.example_zh;
            audioUsUrl = audioUsUrl || hit.audio_us_url || null;
          }
        } catch {
          // 离线模式保留用户已填写字段
        }
      }

      await PlatformBridge.batchImportWords(
        [
          {
            lemma: clean,
            phonetic_us: phoneticUs,
            phonetic_uk: phoneticUk,
            pos,
            meaning_zh: meaningZh,
            meaning_en: meaningEn,
            example_en: exampleEn,
            example_zh: exampleZh,
            audio_us_url: audioUsUrl,
            wordbook: target,
          },
        ],
        target,
      );
      setManualLemma('');
      setManualPhonetic('');
      setManualPhoneticUk('');
      setManualMeaning('');
      setManualMeaningEn('');
      setManualExample('');
      setManualExampleZh('');
      setManualAudioUrl(null);
      setAddWordOpen(false);
      await Promise.all([loadData(activeWordbook, practiceAllMode), refreshGlobalData()]);
      showToast(`已将 "${clean}"（含音标、发音与中文释义）添加到《${target}》`);
    } catch (err) {
      showToast(`添加失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setManualEnriching(false);
    }
  };

  const handleRate = async (rating: ReviewRating) => {
    if (!current) return;
    const duration = Math.max(500, Date.now() - startTs);
    const activeMode: PracticeMode =
      tab === 'decks' || tab === 'wordbook' || tab === 'audio_quiz' ? 'read' : tab;
    try {
      const outcome = await PlatformBridge.submitReview(
        current.word.id,
        rating,
        activeMode,
        duration,
      );
      setLastOutcomeMsg(
        `《${current.word.wordbook}》·「${current.word.lemma}」已调度：稳定性 S=${outcome.card.stability}，下次复习间隔 ${
          outcome.next_interval_days === 0 ? '今日短期巩固' : `${outcome.next_interval_days} 天后`
        }`,
      );
      await Promise.all([loadData(), refreshGlobalData()]);
    } catch (err) {
      showToast(`提交复习失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  // 支持数字键 1-4 快速 FSRS 评分
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (importModalOpen || createBookOpen || addWordOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (!current || tab === 'decks' || tab === 'wordbook') return;
      if (e.code === 'Space' && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        handleRate(Number(e.key) as ReviewRating);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleGradeSentence = async () => {
    if (!current || !sentenceInput.trim()) return;
    setGradingLoading(true);
    try {
      const res = await PlatformBridge.gradeSentence(current.word.lemma, sentenceInput.trim());
      setGradingResult(res);
      setRevealed(true);
      await refreshGlobalData();
    } catch (err) {
      showToast(`批改失败：${err instanceof Error ? err.message : '请启动后端服务'}`);
    } finally {
      setGradingLoading(false);
    }
  };

  const spellCorrect =
    current && spellInput.trim().toLowerCase() === current.word.lemma.toLowerCase();

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {/* 第一行：当前学习单词本上下文切换条 + 建本/添词/导文档快捷栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 via-white to-teal-50/70 p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
            <BookMarked className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-indigo-700">当前学习单词本</span>
              {practiceAllMode && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  强化巩固模式
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <select
                value={activeWordbook}
                onChange={(e) => handleSelectWordbook(e.target.value, false)}
                className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none"
              >
                <option value={ALL_BOOKS}>
                  全部单词本（共 {allWords.length} 词）
                </option>
                {wordbooks.map((b) => (
                  <option key={b.id} value={b.name}>
                    《{b.name}》· 待复习 {b.due_words} / 共 {b.total_words} 词
                  </option>
                ))}
              </select>
              <span className="text-xs text-slate-500">
                当前队列：<strong className="text-indigo-700">{dueCards.length}</strong> 词可练
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleGenerateVocabStory}
            disabled={storyLoading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
          >
            <BookText className="h-3.5 w-3.5" />
            {storyLoading ? '生成故事中...' : 'AI 生词串联故事'}
          </button>
          <button
            onClick={() => setCreateBookOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            新建单词本
          </button>
          <button
            onClick={() => handleOpenAddWord()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            手工添词
          </button>
          <button
            onClick={() => {
              setImportTargetBook(activeWordbook);
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700"
          >
            <FileUp className="h-3.5 w-3.5" />
            导入单词文档
          </button>
        </div>
      </div>

      {/* 第二行：模块标签导航 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['decks', `我的单词本 (${wordbooks.length})`, Layers],
              ['read', '看词识义（读）', BookOpen],
              ['audio_quiz', '听音辨义（听）', Ear],
              ['spell', '听音拼写（写）', Keyboard],
              ['cloze', '原句语境', RefreshCw],
              ['sentence', 'AI 造句精批', PenTool],
              ['wordbook', `本词书词表 (${filteredWords.length})`, Sparkles],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => {
                setTab(id);
                setRevealed(false);
                setSpellChecked(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {practiceAllMode && (
          <button
            onClick={() => setPracticeAllMode(false)}
            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200"
          >
            切回今日待复习模式
          </button>
        )}
      </div>

      {lastOutcomeMsg && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-800">
          {lastOutcomeMsg}
        </div>
      )}

      {/* 视图 1：我的单词本书架 */}
      {tab === 'decks' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {wordbooks.map((book) => {
            const isSelected = activeWordbook === book.name;
            const masteryPct =
              book.total_words > 0
                ? Math.round((book.mastered_words / book.total_words) * 100)
                : 0;
            return (
              <div
                key={book.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs transition ${
                  isSelected
                    ? 'border-indigo-500 ring-2 ring-indigo-100'
                    : 'border-slate-200 hover:border-indigo-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                      {book.category}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {book.due_words > 0 ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                          待复习 {book.due_words}
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          今日已清
                        </span>
                      )}
                      {book.name !== DEFAULT_WORDBOOK && (
                        <button
                          onClick={() => handleDeleteWordbook(book)}
                          className="rounded-lg p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                          title="删除单词本"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="mt-2.5 flex items-center gap-1.5 text-base font-bold text-slate-900">
                    <span>{book.name}</span>
                    {book.name === DEFAULT_WORDBOOK && (
                      <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">
                        系统默认
                      </span>
                    )}
                  </h3>
                  <p className="mt-1 line-clamp-2 min-h-[32px] text-xs leading-relaxed text-slate-500">
                    {book.description || '自定义英语专项单词本，支持 FSRS 记忆调度与文档导入。'}
                  </p>

                  {/* 掌握进度条 */}
                  <div className="mt-4 space-y-1.5">
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>总词数：{book.total_words}</span>
                      <span>
                        已掌握 <strong className="text-slate-800">{book.mastered_words}</strong> ({masteryPct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-teal-500 transition-all"
                        style={{ width: `${masteryPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setActiveWordbook(book.name);
                      setPracticeAllMode(book.due_words === 0 && book.total_words > 0);
                      setTab('read');
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {book.due_words > 0
                      ? '开始学习本词书'
                      : book.total_words > 0
                        ? '强化复习本词书'
                        : '进入本词书'}
                  </button>
                  <button
                    onClick={() => {
                      setImportTargetBook(book.name);
                      setImportModalOpen(true);
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="导入文档到本词书"
                  >
                    导入
                  </button>
                  <button
                    onClick={() => {
                      setActiveWordbook(book.name);
                      setTab('wordbook');
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    词表
                  </button>
                </div>
              </div>
            );
          })}

          {/* 新建单词本占位卡片 */}
          <button
            onClick={() => setCreateBookOpen(true)}
            className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-6 text-center transition hover:border-indigo-400 hover:bg-indigo-50/40"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-indigo-600 shadow-xs">
              <FolderPlus className="h-5 w-5" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-800">新建专属单词本</div>
            <p className="mt-1 text-xs text-slate-500">
              按考试、外刊、工作项目分类管理并专项背诵
            </p>
          </button>
        </div>
      )}

      {/* 视图 2：指定单词本词条明细 */}
      {tab === 'wordbook' && (
        <div className="space-y-3">
          {filteredWords.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-xs">
              <BookOpen className="mx-auto h-10 w-10 text-slate-300" />
              <h3 className="mt-3 text-base font-bold text-slate-900">
                《{activeWordbook}》目前还没有单词
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                你可以直接批量导入一份词表文档（CSV/Word/PDF/TXT），或手工添加单词。
              </p>
              <div className="mt-4 flex justify-center gap-2.5">
                <button
                  onClick={() => {
                    setImportTargetBook(activeWordbook);
                    setImportModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  导入文档到本词书
                </button>
                <button
                  onClick={() => handleOpenAddWord(activeWordbook)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  手工添加单词
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
                <span className="text-slate-600">
                  共 <strong className="text-slate-900">{filteredWords.length}</strong> 个词条（纯英文导入词表可一键补全音标、释义与例句）
                </span>
                <button
                  onClick={handleEnrichCurrentWordbook}
                  disabled={enrichLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {enrichLoading ? 'Qwen 正在批量补全...' : 'AI 一键补全缺失音标/释义/例句'}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredWords.map((w) => (
                <div
                  key={w.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-indigo-200"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-bold text-slate-900">{w.lemma}</span>
                        {w.phonetic_us && (
                          <span className="font-mono text-xs text-slate-500">美 {w.phonetic_us}</span>
                        )}
                        {w.phonetic_uk && w.phonetic_uk !== w.phonetic_us && (
                          <span className="font-mono text-xs text-teal-700">英 {w.phonetic_uk}</span>
                        )}
                        {w.pos && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                            {w.pos}
                          </span>
                        )}
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {w.wordbook}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-slate-700">{w.meaning_zh}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => PlatformBridge.speakWord(w.lemma, 'US', w.audio_us_url, 0.92)}
                        className="inline-flex items-center gap-0.5 rounded-lg bg-indigo-50 px-2 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        title="美音朗读"
                      >
                        <Volume2 className="h-3.5 w-3.5" />美
                      </button>
                      <button
                        onClick={() => PlatformBridge.speakEnglish(w.lemma, 0.92, 'UK')}
                        className="inline-flex items-center gap-0.5 rounded-lg bg-teal-50 px-2 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-100"
                        title="英音朗读"
                      >
                        <Volume2 className="h-3.5 w-3.5" />英
                      </button>
                    </div>
                  </div>
                  {w.source_sentence ? (
                    <div className="mt-2.5 rounded-xl bg-indigo-50/70 px-3 py-2 text-xs text-indigo-900">
                      <span className="font-semibold">来自精听原句：</span>
                      {w.source_sentence}
                    </div>
                  ) : (
                    w.example_en && (
                      <div className="mt-2 space-y-0.5 text-xs text-slate-500">
                        <div>{w.example_en}</div>
                        {w.example_zh && <div className="text-slate-400">{w.example_zh}</div>}
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
            </div>
          )}
        </div>
      )}

      {/* 视图 3：四大专项学习模式（仅针对当前选定单词本） */}
      {tab !== 'decks' && tab !== 'wordbook' && (
        <>
          {!current ? (
            <div className="rounded-2xl border border-emerald-200 bg-white p-10 text-center shadow-xs space-y-3">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
              <h3 className="text-lg font-bold text-slate-900">
                {filteredWords.length === 0
                  ? `《${activeWordbook}》还没有录入任何单词`
                  : `《${activeWordbook}》今日到期复习已全部完成！`}
              </h3>
              <p className="text-sm text-slate-500">
                {filteredWords.length === 0
                  ? '先为这本单词本导入词表文档或手工添词，即可立即开启 FSRS 科学学习。'
                  : '你可以开启“提前强化巩固”继续刷本词书的听音拼写与 AI 造句，或切换到其他单词本。'}
              </p>
              <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                {filteredWords.length > 0 ? (
                  <>
                    <button
                      onClick={() => setPracticeAllMode(true)}
                      className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      提前强化练习《{activeWordbook}》全部 {filteredWords.length} 词
                    </button>
                    <button
                      onClick={() => setTab('decks')}
                      className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      切换其他单词本
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => {
                        setImportTargetBook(activeWordbook);
                        setImportModalOpen(true);
                      }}
                      className="rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      导入单词文档到本词书
                    </button>
                    <button
                      onClick={() => handleOpenAddWord(activeWordbook)}
                      className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      手工添词
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
              {/* 卡片头部信息 */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
                    《{current.word.wordbook}》
                  </span>
                  {activeBookInfo && (
                    <span>
                      本词书共 {activeBookInfo.total_words} 词 · 待复习 {activeBookInfo.due_words}
                    </span>
                  )}
                </div>
                <span>
                  FSRS 状态：reps={current.card.reps} · S={current.card.stability.toFixed(1)} · D=
                  {current.card.difficulty.toFixed(1)}
                </span>
              </div>

              {/* 顽固错词（Leech）专项干预提醒 */}
              {current.card.lapses >= 2 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 text-rose-600" />
                    <span>
                      高频遗忘顽固词（已遗忘 {current.card.lapses} 次）— 建议用该词亲手造一句彻底攻克！
                    </span>
                  </div>
                  {tab !== 'sentence' && (
                    <button
                      onClick={() => setTab('sentence')}
                      className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
                    >
                      去 AI 造句攻克
                    </button>
                  )}
                </div>
              )}

              {/* 1. 看词识义 */}
              {tab === 'read' && (
                <div className="py-4 text-center space-y-3">
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <h2 className="text-4xl font-extrabold tracking-tight text-slate-900">
                      {current.word.lemma}
                    </h2>
                    <button
                      onClick={() =>
                        PlatformBridge.speakWord(current.word.lemma, 'US', current.word.audio_us_url, 0.92)
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Volume2 className="h-4 w-4" />
                      美音
                    </button>
                    <button
                      onClick={() => PlatformBridge.speakEnglish(current.word.lemma, 0.92, 'UK')}
                      className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                    >
                      <Volume2 className="h-4 w-4" />
                      英音
                    </button>
                  </div>
                  <div className="text-sm text-slate-500">
                    {current.word.phonetic_us && `美 ${current.word.phonetic_us} · `}
                    {current.word.phonetic_uk && `英 ${current.word.phonetic_uk} · `}
                    {current.word.pos}
                  </div>

                  {!revealed ? (
                    <button
                      onClick={() => setRevealed(true)}
                      className="mt-6 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      显示释义与语境例句 <span className="ml-1 opacity-60">(Space)</span>
                    </button>
                  ) : (
                    <div className="mx-auto mt-6 max-w-2xl space-y-3 rounded-2xl bg-slate-50 p-5 text-left">
                      <div className="text-lg font-bold text-slate-900">
                        {current.word.meaning_zh}
                      </div>
                      {current.word.meaning_en && (
                        <div className="text-sm text-slate-600">{current.word.meaning_en}</div>
                      )}
                      {(current.word.source_sentence || current.word.example_en) && (
                        <div className="rounded-xl border border-indigo-100 bg-white p-3.5 text-sm">
                          <div className="font-medium text-slate-900">
                            {current.word.source_sentence || current.word.example_en}
                          </div>
                          {current.word.example_zh && (
                            <div className="mt-1 text-xs text-slate-500">
                              {current.word.example_zh}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 1.5 听音辨义（耳听选词：打通单词 → 听力） */}
              {tab === 'audio_quiz' && (
                <div className="mx-auto max-w-xl py-2 text-center space-y-4">
                  <div className="text-xs font-semibold text-indigo-600">
                    听音辨义训练（隐藏拼写，把视觉词汇转化为耳朵条件反射）
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      onClick={() =>
                        PlatformBridge.speakEnglish(current.word.lemma, 0.9, audioAccent)
                      }
                      className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white shadow-xs hover:bg-indigo-700"
                    >
                      <Volume2 className="h-5 w-5" />
                      点击重听单词发音（{audioAccent === 'US' ? '美音' : '英音'}）
                    </button>
                    <button
                      onClick={() => {
                        const nextAcc = audioAccent === 'US' ? 'UK' : 'US';
                        setAudioAccent(nextAcc);
                        PlatformBridge.speakEnglish(current.word.lemma, 0.9, nextAcc);
                      }}
                      className="rounded-xl border border-slate-200 px-3 py-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      切换{audioAccent === 'US' ? '英音' : '美音'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-2">
                    {audioQuizOptions.map((opt, idx) => {
                      const isCorrectOpt = opt === (current.word.meaning_zh || '核心词汇');
                      const isPicked = selectedQuizChoice === opt;
                      let btnCls =
                        'border-slate-200 bg-slate-50 text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/60';
                      if (selectedQuizChoice) {
                        if (isCorrectOpt) {
                          btnCls = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-bold';
                        } else if (isPicked) {
                          btnCls = 'border-rose-400 bg-rose-50 text-rose-800';
                        } else {
                          btnCls = 'border-slate-100 bg-slate-50/50 text-slate-400';
                        }
                      }
                      return (
                        <button
                          key={idx}
                          disabled={!!selectedQuizChoice}
                          onClick={() => {
                            setSelectedQuizChoice(opt);
                            setRevealed(true);
                          }}
                          className={`rounded-xl border p-3.5 text-left text-xs transition ${btnCls}`}
                        >
                          <span className="mr-1.5 font-mono opacity-60">
                            {String.fromCharCode(65 + idx)}.
                          </span>
                          {opt}
                        </button>
                      );
                    })}
                  </div>

                  {selectedQuizChoice && (
                    <div className="rounded-2xl bg-slate-50 p-4 text-left space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xl font-extrabold text-slate-900">
                          {current.word.lemma}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            {current.word.phonetic_us} · {current.word.pos}
                          </span>
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            selectedQuizChoice === (current.word.meaning_zh || '核心词汇')
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {selectedQuizChoice === (current.word.meaning_zh || '核心词汇')
                            ? '听辨正确！'
                            : '听辨有误，建议下方点 1.重来'}
                        </span>
                      </div>
                      {(current.word.source_sentence || current.word.example_en) && (
                        <div className="text-xs text-slate-600">
                          {current.word.source_sentence || current.word.example_en}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 2. 听音拼写 */}
              {tab === 'spell' && (
                <div className="mx-auto max-w-xl py-2 text-center space-y-4">
                  <div className="text-base font-bold text-slate-900">{current.word.meaning_zh}</div>
                  <div className="text-xs text-slate-500">
                    {current.word.pos} {current.word.phonetic_us && `· ${current.word.phonetic_us}`}
                  </div>
                  <button
                    onClick={() => PlatformBridge.speakEnglish(current.word.lemma, 0.88)}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Volume2 className="h-4 w-4" />
                    点击听读音拼写
                  </button>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={spellInput}
                      onChange={(e) => setSpellInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setSpellChecked(true);
                          setRevealed(true);
                        }
                      }}
                      placeholder="在此拼写英文单词，按 Enter 检查..."
                      className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-center text-lg font-bold tracking-wide focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      onClick={() => {
                        setSpellChecked(true);
                        setRevealed(true);
                      }}
                      className="rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700"
                    >
                      检查
                    </button>
                  </div>

                  {spellChecked && (
                    <div
                      className={`rounded-xl p-3 text-sm font-semibold ${
                        spellCorrect
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {spellCorrect
                        ? `拼写完全正确！${current.word.lemma}`
                        : `正确拼写为：${current.word.lemma}（你的输入：${spellInput || '空'}）`}
                    </div>
                  )}
                </div>
              )}

              {/* 3. 原句语境复习 */}
              {tab === 'cloze' && (
                <div className="mx-auto max-w-2xl py-2 space-y-4">
                  <div className="text-xs font-semibold text-indigo-600">
                    语境回溯（结合原句强化主动提取）
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-5 text-lg font-medium leading-relaxed text-slate-900">
                    {(
                      current.word.source_sentence ||
                      current.word.example_en ||
                      `Try using "${current.word.lemma}" in a real sentence.`
                    ).replace(
                      new RegExp(current.word.lemma, 'ig'),
                      revealed ? `【${current.word.lemma}】` : '__________',
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>提示释义：{current.word.meaning_zh}</span>
                    <button
                      onClick={() => {
                        setRevealed(true);
                        PlatformBridge.speakEnglish(current.word.lemma, 0.92);
                      }}
                      className="rounded-lg bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700"
                    >
                      显示答案与读音
                    </button>
                  </div>
                </div>
              )}

              {/* 4. DeepSeek-V3 AI 造句精批 */}
              {tab === 'sentence' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/60 p-4">
                    <div>
                      <div className="text-xs font-semibold text-indigo-700">目标写作词汇</div>
                      <div className="mt-0.5 text-xl font-bold text-slate-900">
                        {current.word.lemma}{' '}
                        <span className="text-sm font-normal text-slate-600">
                          — {current.word.meaning_zh}
                        </span>
                      </div>
                    </div>
                    <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 shadow-xs">
                      路由引擎：DeepSeek-V3
                    </span>
                  </div>

                  <textarea
                    rows={3}
                    value={sentenceInput}
                    onChange={(e) => setSentenceInput(e.target.value)}
                    placeholder={`请尝试用 "${current.word.lemma}" 造一个完整的英文句子，AI 将从语法、语境和地道搭配维度打分批改...`}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />

                  <div className="flex justify-end">
                    <button
                      onClick={handleGradeSentence}
                      disabled={gradingLoading || !sentenceInput.trim()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Sparkles className="h-4 w-4" />
                      {gradingLoading ? 'DeepSeek 批改中...' : '提交 DeepSeek-V3 精批'}
                    </button>
                  </div>

                  {gradingResult && (
                    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl font-extrabold text-indigo-700">
                            {gradingResult.score} 分
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            {gradingResult.model_used}
                          </span>
                        </div>
                        <span className="text-xs text-slate-500">
                          消耗 {gradingResult.credits_cost} 算力点
                        </span>
                      </div>

                      {gradingResult.grammar_issues.length > 0 && (
                        <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                          <div className="mb-1 font-semibold">语法与用法建议：</div>
                          <ul className="list-disc space-y-0.5 pl-4">
                            {gradingResult.grammar_issues.map((issue, idx) => (
                              <li key={idx}>{issue}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
                        <div className="mb-1 font-semibold">更地道的母语表达：</div>
                        <div className="text-sm font-semibold">
                          {gradingResult.improved_sentence}
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-600">
                        {gradingResult.explanation_zh}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* 底部 FSRS 四档评分按钮 */}
              <div className="border-t border-slate-100 pt-5">
                <div className="mb-2.5 text-center text-xs text-slate-500">
                  根据掌握程度评分，FSRS v5 将自动计算下一次最佳复习间隔（快捷键 1 / 2 / 3 / 4）
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(
                    [
                      [1, '重来 (Again)', '1 分钟后', 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'],
                      [2, '困难 (Hard)', '短期强化', 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'],
                      [3, '良好 (Good)', '按曲线推进', 'border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100'],
                      [4, '简单 (Easy)', '长间隔跃迁', 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'],
                    ] as const
                  ).map(([rating, title, sub, cls]) => (
                    <button
                      key={rating}
                      onClick={() => handleRate(rating)}
                      className={`rounded-xl border px-3 py-2.5 text-center transition ${cls}`}
                    >
                      <div className="text-xs font-bold">
                        {rating}. {title}
                      </div>
                      <div className="mt-0.5 text-[11px] opacity-80">{sub}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* 弹窗 1：新建单词本 */}
      {createBookOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <FolderPlus className="h-5 w-5 text-indigo-600" />
                新建专属单词本
              </h3>
              <button
                onClick={() => setCreateBookOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  单词本名称 *
                </label>
                <input
                  type="text"
                  value={newBookName}
                  onChange={(e) => setNewBookName(e.target.value)}
                  placeholder="例如：考研英语高频词 / 外刊精读生词"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">分类标签</label>
                <div className="flex flex-wrap gap-1.5">
                  {BOOK_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setNewBookCategory(cat)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        newBookCategory === cat
                          ? 'bg-indigo-600 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  简介（可选）
                </label>
                <textarea
                  rows={2}
                  value={newBookDesc}
                  onChange={(e) => setNewBookDesc(e.target.value)}
                  placeholder="记录这本词书的学习目标或来源..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setCreateBookOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                onClick={handleCreateWordbook}
                disabled={!newBookName.trim()}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                创建单词本
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 2：手工添加单个单词到指定单词本 */}
      {addWordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Plus className="h-5 w-5 text-indigo-600" />
                手工添加单词
              </h3>
              <button
                onClick={() => setAddWordOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">归属单词本</label>
              <select
                value={manualBook}
                onChange={(e) => setManualBook(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                {existingBookNames.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                {manualBook && !existingBookNames.includes(manualBook) && (
                  <option value={manualBook}>{manualBook}</option>
                )}
              </select>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={manualLemma}
                onChange={(e) => setManualLemma(e.target.value)}
                placeholder="英文单词 *（如 schedule，可留空下面字段自动补全）"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!manualLemma.trim() || manualEnriching}
                onClick={handleAutoFillManualWord}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {manualEnriching ? '查询中...' : '自动补全'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={manualPhonetic}
                onChange={(e) => setManualPhonetic(e.target.value)}
                placeholder="美式音标（留空保存时自动填）"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                value={manualPhoneticUk}
                onChange={(e) => setManualPhoneticUk(e.target.value)}
                placeholder="英式音标（留空保存时自动填）"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="text"
                value={manualPos}
                onChange={(e) => setManualPos(e.target.value)}
                placeholder="词性 (adj.)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                value={manualMeaning}
                onChange={(e) => setManualMeaning(e.target.value)}
                placeholder="中文释义（留空保存时自动填）"
                className="col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <input
              type="text"
              value={manualExample}
              onChange={(e) => setManualExample(e.target.value)}
              placeholder="英文例句（留空保存时自动填）"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setAddWordOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                onClick={handleAddManualWord}
                disabled={!manualLemma.trim() || manualEnriching}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {manualEnriching ? '正在补全并保存...' : '保存到单词本'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 3：批量导入单词文档到指定单词本 */}
      <VocabImportModal
        open={importModalOpen}
        defaultWordbook={importTargetBook}
        existingWordbooks={existingBookNames}
        onClose={() => setImportModalOpen(false)}
        onImported={async (res) => {
          setActiveWordbook(res.wordbook);
          setPracticeAllMode(false);
          await Promise.all([loadData(res.wordbook, false), refreshGlobalData()]);
          setTab('read');
          showToast(
            `已录入《${res.wordbook}》：新增 ${res.imported_count} 词，更新 ${res.updated_count} 词（音标、发音与中文释义已同步更新）`,
          );
        }}
      />
    </div>
  );
}
