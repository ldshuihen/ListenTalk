import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  FolderPlus,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BatchImportWordsResult,
  EnrichedWordItem,
  ImportWordInput,
} from '@listentalk/shared-types';
import { PlatformBridge } from '../../platform/bridge';
import {
  parseFreeformVocabText,
  parseVocabFile,
  SAMPLE_VOCAB_CSV,
} from '../../platform/vocabParser';

const DEFAULT_WORDBOOK = '默认单词本';
const ENRICH_BATCH_SIZE = 30;

function isPlaceholderMeaning(m?: string): boolean {
  const s = (m || '').trim();
  return !s || s.startsWith('待补充') || s.startsWith('核心词汇 ');
}

function isPlaceholderPhonetic(p?: string): boolean {
  const s = (p || '').trim();
  return !s || s === '/.../' || s === '—';
}

function needsEnrichment(item: ImportWordInput, forceOverwrite: boolean): boolean {
  if (forceOverwrite) return true;
  return (
    isPlaceholderPhonetic(item.phonetic_us) ||
    isPlaceholderPhonetic(item.phonetic_uk) ||
    isPlaceholderMeaning(item.meaning_zh) ||
    !item.audio_us_url ||
    !item.example_en?.trim()
  );
}

function mergeEnrichedItem(
  base: ImportWordInput,
  enriched: EnrichedWordItem | undefined,
  forceOverwrite: boolean,
): ImportWordInput {
  if (!enriched) return base;
  const pickStr = (cur: string | undefined, next: string | undefined, placeholder = false) => {
    const cleanNext = (next || '').trim();
    const cleanCur = (cur || '').trim();
    if (!cleanNext) return cleanCur;
    if (forceOverwrite || !cleanCur || placeholder) return cleanNext;
    return cleanCur;
  };
  return {
    ...base,
    phonetic_us: pickStr(base.phonetic_us, enriched.phonetic_us, isPlaceholderPhonetic(base.phonetic_us)),
    phonetic_uk: pickStr(
      base.phonetic_uk,
      enriched.phonetic_uk || enriched.phonetic_us,
      isPlaceholderPhonetic(base.phonetic_uk),
    ),
    pos: pickStr(base.pos, enriched.pos, !base.pos || base.pos === '词汇'),
    meaning_zh: pickStr(base.meaning_zh, enriched.meaning_zh, isPlaceholderMeaning(base.meaning_zh)),
    meaning_en: pickStr(base.meaning_en, enriched.meaning_en),
    example_en: pickStr(base.example_en, enriched.example_en),
    example_zh: pickStr(base.example_zh, enriched.example_zh),
    audio_us_url: forceOverwrite
      ? enriched.audio_us_url || base.audio_us_url || null
      : base.audio_us_url || enriched.audio_us_url || null,
  };
}

interface Props {
  open: boolean;
  defaultWordbook?: string;
  existingWordbooks?: string[];
  onClose: () => void;
  onImported: (result: BatchImportWordsResult) => Promise<void> | void;
}

export function VocabImportModal({
  open,
  defaultWordbook,
  existingWordbooks = [],
  onClose,
  onImported,
}: Props) {
  const [sourceTab, setSourceTab] = useState<'file' | 'paste'>('file');
  const [destMode, setDestMode] = useState<'existing' | 'new'>('existing');
  const [selectedExistingBook, setSelectedExistingBook] = useState<string>(DEFAULT_WORDBOOK);
  const [newBookName, setNewBookName] = useState<string>('');
  const [importedFileName, setImportedFileName] = useState<string>('');

  const [pasteText, setPasteText] = useState<string>('');
  const [items, setItems] = useState<ImportWordInput[]>([]);
  const [ignoredLines, setIgnoredLines] = useState<number>(0);
  const [parsing, setParsing] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 导入时自动更新音标、发音音频、中文释义与双语例句
  const [autoEnrich, setAutoEnrich] = useState<boolean>(true);
  const [overwriteExistingFields, setOverwriteExistingFields] = useState<boolean>(false);
  const [enriching, setEnriching] = useState<boolean>(false);
  const [enrichProgress, setEnrichProgress] = useState<{ done: number; total: number; source: string }>({
    done: 0,
    total: 0,
    source: '',
  });
  const [enrichNotice, setEnrichNotice] = useState<string | null>(null);
  const enrichSeqRef = useRef<number>(0);

  const bookOptions = useMemo(() => {
    const set = new Set<string>([DEFAULT_WORDBOOK, ...existingWordbooks]);
    return Array.from(set);
  }, [existingWordbooks]);

  useEffect(() => {
    if (open) {
      const initial =
        defaultWordbook && defaultWordbook !== '全部词书' ? defaultWordbook : DEFAULT_WORDBOOK;
      setDestMode('existing');
      setSelectedExistingBook(initial);
      setNewBookName('');
      setImportedFileName('');
      setErrorMsg(null);
      setEnrichNotice(null);
      setEnrichProgress({ done: 0, total: 0, source: '' });
    } else {
      enrichSeqRef.current++;
      setEnriching(false);
    }
  }, [open, defaultWordbook]);

  if (!open) return null;

  const targetWordbook =
    destMode === 'new'
      ? newBookName.trim() || importedFileName || DEFAULT_WORDBOOK
      : selectedExistingBook || DEFAULT_WORDBOOK;

  /**
   * 并发分批调用后端词典与发音预热接口，为导入词条实时补全美/英双音标、发音链接、中文释义与双语例句
   */
  const runBatchEnrich = async (
    sourceItems: ImportWordInput[],
    forceOverwrite: boolean,
  ): Promise<ImportWordInput[]> => {
    const targetIndices: number[] = [];
    sourceItems.forEach((it, idx) => {
      if (needsEnrichment(it, forceOverwrite)) {
        targetIndices.push(idx);
      }
    });
    if (targetIndices.length === 0) {
      setEnrichNotice('全部词条的音标、发音与中文释义均已完整就绪。');
      return sourceItems;
    }

    const seq = ++enrichSeqRef.current;
    setEnriching(true);
    setEnrichNotice(null);
    setEnrichProgress({ done: 0, total: targetIndices.length, source: '' });

    let working = [...sourceItems];
    let doneCount = 0;
    let lastSource = '';
    let hadError = false;

    try {
      for (let offset = 0; offset < targetIndices.length; offset += ENRICH_BATCH_SIZE) {
        if (seq !== enrichSeqRef.current) return working;
        const batchIdx = targetIndices.slice(offset, offset + ENRICH_BATCH_SIZE);
        const batchLemmas = batchIdx.map((i) => working[i].lemma);
        try {
          const res = await PlatformBridge.enrichWords(batchLemmas, true);
          if (seq !== enrichSeqRef.current) return working;
          lastSource = res.model_used;
          const byLower = new Map<string, EnrichedWordItem>();
          for (const item of res.items) {
            byLower.set(item.lemma.trim().toLowerCase(), item);
          }
          working = working.map((row, idx) => {
            if (!batchIdx.includes(idx)) return row;
            return mergeEnrichedItem(row, byLower.get(row.lemma.trim().toLowerCase()), forceOverwrite);
          });
          setItems(working);
        } catch {
          hadError = true;
          break;
        }
        doneCount += batchIdx.length;
        setEnrichProgress({ done: doneCount, total: targetIndices.length, source: lastSource });
      }
    } finally {
      if (seq === enrichSeqRef.current) {
        setEnriching(false);
        if (hadError) {
          setEnrichNotice(
            '未能连接后端词典补全服务（请确认 start-dev.bat 后端已运行），已保留文档原始词条内容。',
          );
        } else {
          setEnrichNotice(
            `已自动更新 ${doneCount} 个单词的美/英双音标、发音音频、中文释义与双语例句（来源：${lastSource || '权威英汉词典'}）`,
          );
        }
      }
    }
    return working;
  };

  const handleFile = async (file: File) => {
    setParsing(true);
    setErrorMsg(null);
    setEnrichNotice(null);
    try {
      const res = await parseVocabFile(file);
      setImportedFileName(res.suggestedWordbook);
      setNewBookName(res.suggestedWordbook);
      setItems(res.items);
      setIgnoredLines(res.ignoredLines);
      if (res.items.length === 0) {
        setErrorMsg('未能从文档中识别出有效英文单词，请检查格式或点击右上角下载示例模板。');
      } else if (autoEnrich) {
        void runBatchEnrich(res.items, overwriteExistingFields);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '解析文件失败，请确认文件格式有效');
    } finally {
      setParsing(false);
    }
  };

  const handleParsePaste = () => {
    setErrorMsg(null);
    setEnrichNotice(null);
    const res = parseFreeformVocabText(pasteText, targetWordbook);
    setItems(res.items);
    setIgnoredLines(res.ignoredLines);
    if (res.items.length === 0) {
      setErrorMsg('未识别到有效英文单词，请确保每行包含英文词汇。');
    } else if (autoEnrich) {
      void runBatchEnrich(res.items, overwriteExistingFields);
    }
  };

  const handleDownloadSample = () => {
    const blob = new Blob(['\uFEFF' + SAMPLE_VOCAB_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ListenTalk-词表导入示例.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmImport = async () => {
    if (items.length === 0) return;
    if (destMode === 'new' && !newBookName.trim()) {
      setErrorMsg('请输入新建单词本的名称，或切换为“放入已有单词本（默认单词本）”。');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let finalItems = items;
      if (autoEnrich && items.some((it) => needsEnrichment(it, overwriteExistingFields))) {
        finalItems = await runBatchEnrich(items, overwriteExistingFields);
      }

      const finalBook = targetWordbook;
      if (destMode === 'new') {
        await PlatformBridge.createWordbook({
          name: finalBook,
          category: '自定义',
          description: `从文档导入创建的专属单词本（共 ${finalItems.length} 词）`,
        });
      }
      const normalized = finalItems.map((it) => ({ ...it, wordbook: finalBook }));
      const result = await PlatformBridge.batchImportWords(normalized, finalBook);
      enrichSeqRef.current++;
      setItems([]);
      setPasteText('');
      setIgnoredLines(0);
      setEnrichNotice(null);
      await onImported(result);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '批量录入失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* 弹窗头部 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <FileSpreadsheet className="h-5 w-5 text-teal-600" />
              单词文档批量录入（自动加入 FSRS 词库）
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              第一步：导入 .csv / .tsv / .txt / .md / .docx / .pdf / .json → 第二步：选择放入哪个单词本
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              下载示例 CSV
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 主体可滚动区 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 输入方式切换 */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                onClick={() => setSourceTab('file')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  sourceTab === 'file' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                上传词表文档
              </button>
              <button
                onClick={() => setSourceTab('paste')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  sourceTab === 'paste' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                直接粘贴文本
              </button>
            </div>

            <span className="text-xs text-slate-500">
              默认归属：<strong className="text-indigo-700">《{targetWordbook}》</strong>
            </span>
          </div>

          {sourceTab === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFile(f);
              }}
              className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
                isDragging
                  ? 'border-teal-500 bg-teal-50'
                  : 'border-slate-200 bg-slate-50/60 hover:border-indigo-300'
              }`}
            >
              <Upload className="mx-auto h-6 w-6 text-indigo-500" />
              <div className="mt-1.5 text-sm font-semibold text-slate-800">
                拖拽单词文档到这里，或点击选择文件
              </div>
              <p className="mt-1 text-xs text-slate-500">
                导入后将提示你选择放入「默认单词本」、其他已有单词本，或新建单词本
              </p>
              <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700">
                <Upload className="h-3.5 w-3.5" />
                {parsing ? '正在智能解析...' : items.length > 0 ? '重新选择词表文档' : '选择本地词表文档'}
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,.md,.docx,.pdf,.json"
                  disabled={parsing}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleFile(f);
                  }}
                  className="hidden"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-2.5">
              <textarea
                rows={5}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`每行一个词条，支持以下任意常见格式：\npragmatic /præɡˈmætɪk/ adj. 务实的；实用主义的\neloquent - 雄辩的；善于表达的\nubiquitous: 无处不在的\nmeticulous\t一丝不苟的\ncatalyst（仅英文单词也能录入）`}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs font-mono leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  onClick={handleParsePaste}
                  disabled={!pasteText.trim()}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  智能解析预览
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* 第二步：导入解析成功后，醒目提示选择「要放入哪个单词本」 */}
          {items.length > 0 && (
            <div className="rounded-2xl border-2 border-indigo-300 bg-indigo-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
                  <BookMarked className="h-4 w-4 text-indigo-600" />
                  <span>
                    已成功解析 {items.length} 个单词！请选择要放入哪个单词本：
                  </span>
                </div>
                {ignoredLines > 0 && (
                  <span className="text-[11px] text-slate-500">
                    （已忽略 {ignoredLines} 行非词条内容）
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* 选项 A：放入已有单词本（含「默认单词本」） */}
                <div
                  onClick={() => setDestMode('existing')}
                  className={`cursor-pointer rounded-xl border p-3 transition ${
                    destMode === 'existing'
                      ? 'border-indigo-500 bg-white ring-2 ring-indigo-200'
                      : 'border-slate-200 bg-white/70 hover:border-indigo-300'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="radio"
                      checked={destMode === 'existing'}
                      onChange={() => setDestMode('existing')}
                      className="accent-indigo-600"
                    />
                    <span>放入已有单词本（含默认单词本）</span>
                  </div>
                  <select
                    value={selectedExistingBook}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      setDestMode('existing');
                      setSelectedExistingBook(e.target.value);
                    }}
                    className="mt-2.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  >
                    {bookOptions.map((b) => (
                      <option key={b} value={b}>
                        {b === DEFAULT_WORDBOOK ? `★ ${b}（推荐默认）` : b}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 选项 B：新建单词本并放入 */}
                <div
                  onClick={() => setDestMode('new')}
                  className={`cursor-pointer rounded-xl border p-3 transition ${
                    destMode === 'new'
                      ? 'border-teal-500 bg-white ring-2 ring-teal-200'
                      : 'border-slate-200 bg-white/70 hover:border-teal-300'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="radio"
                      checked={destMode === 'new'}
                      onChange={() => setDestMode('new')}
                      className="accent-teal-600"
                    />
                    <FolderPlus className="h-3.5 w-3.5 text-teal-600" />
                    <span>新建一个单词本并放入</span>
                  </div>
                  <input
                    type="text"
                    value={newBookName}
                    onClick={(e) => e.stopPropagation()}
                    onFocus={() => setDestMode('new')}
                    onChange={(e) => {
                      setDestMode('new');
                      setNewBookName(e.target.value);
                    }}
                    placeholder={importedFileName || '输入新单词本名称（如：四级冲刺词）'}
                    className="mt-2.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 解析预览与行内微调表格 + 自动音标/发音/中文释义补全控制条 */}
          {items.length > 0 && (
            <div className="space-y-2.5">
              {/* 自动更新音标、发音、中文释义开关栏 */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-teal-900">
                    <input
                      type="checkbox"
                      checked={autoEnrich}
                      onChange={(e) => setAutoEnrich(e.target.checked)}
                      className="accent-teal-600"
                    />
                    <Sparkles className="h-3.5 w-3.5 text-teal-600" />
                    导入时自动更新音标（美/英）、发音音频、中文释义与例句
                  </label>
                  {autoEnrich && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={overwriteExistingFields}
                        onChange={(e) => setOverwriteExistingFields(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      覆盖更新文档中已有的音标与释义
                    </label>
                  )}
                </div>
                <button
                  type="button"
                  disabled={enriching}
                  onClick={() => void runBatchEnrich(items, overwriteExistingFields)}
                  className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                >
                  {enriching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {enriching
                    ? `正在补全 ${enrichProgress.done}/${enrichProgress.total}...`
                    : '立即刷新补全全部词条'}
                </button>
              </div>

              {enrichNotice && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-[11px] font-medium text-emerald-900">
                  {enrichNotice}
                </div>
              )}

              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  词条核对预览（共 {items.length} 条，支持点击「美 / 英」试听并微调音标与中文释义）
                </span>
                <button
                  onClick={() => {
                    enrichSeqRef.current++;
                    setEnriching(false);
                    setItems([]);
                    setEnrichNotice(null);
                  }}
                  className="text-rose-600 hover:underline"
                >
                  清空预览
                </button>
              </div>

              <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">单词与发音</th>
                      <th className="px-3 py-2 font-semibold">美 / 英双音标</th>
                      <th className="px-3 py-2 font-semibold">词性</th>
                      <th className="px-3 py-2 font-semibold">中文释义与双语例句（可直接修改）</th>
                      <th className="px-3 py-2 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item, idx) => (
                      <tr key={`${item.lemma}-${idx}`} className="hover:bg-slate-50/70 align-top">
                        <td className="px-3 py-2 font-bold text-slate-900">
                          <div className="flex items-center gap-1.5">
                            <span>{item.lemma}</span>
                            {item.audio_us_url && (
                              <span
                                className="rounded bg-emerald-50 px-1 py-0.5 text-[9px] font-semibold text-emerald-700"
                                title="已获取发音音频并预热缓存"
                              >
                                音频✓
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                PlatformBridge.speakWord(item.lemma, 'US', item.audio_us_url, 0.92)
                              }
                              className="inline-flex items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                              title="试听美音"
                            >
                              <Volume2 className="h-3 w-3" />美
                            </button>
                            <button
                              type="button"
                              onClick={() => PlatformBridge.speakEnglish(item.lemma, 0.92, 'UK')}
                              className="inline-flex items-center gap-0.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 hover:bg-teal-100"
                              title="试听英音"
                            >
                              <Volume2 className="h-3 w-3" />英
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          <div>美 {item.phonetic_us || '—'}</div>
                          {item.phonetic_uk && item.phonetic_uk !== item.phonetic_us && (
                            <div className="text-teal-700">英 {item.phonetic_uk}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-500">{item.pos || '—'}</td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={item.meaning_zh}
                            onChange={(e) => {
                              const val = e.target.value;
                              setItems((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, meaning_zh: val } : row)),
                              );
                            }}
                            placeholder="待补充释义"
                            className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 font-medium text-slate-800 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:outline-none"
                          />
                          {item.example_en && (
                            <div className="mt-1 px-1.5 text-[10px] leading-relaxed text-slate-500">
                              <div>{item.example_en}</div>
                              {item.example_zh && (
                                <div className="text-slate-400">{item.example_zh}</div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="移除本行"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* 底部操作栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <span className="text-xs text-slate-500">
            重复单词会自动合并更新，不会重置已学词的 FSRS 记忆曲线。
          </span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              取消
            </button>
            <button
              onClick={handleConfirmImport}
              disabled={submitting || items.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? enriching
                  ? `正在更新音标/释义 (${enrichProgress.done}/${enrichProgress.total})...`
                  : '正在写入词库...'
                : items.length === 0
                  ? '请先选择词表文档'
                  : destMode === 'new'
                    ? `新建《${targetWordbook}》并放入 (${items.length} 词)`
                    : `确认放入《${targetWordbook}》(${items.length} 词)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
