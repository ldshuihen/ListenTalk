/**
 * 多格式文档解析与英文分句/分词引擎
 * 支持导入：.txt / .md / .docx (Word) / .pdf
 * 性能优化：mammoth 与 pdfjs-dist 均采用动态按需 import()，首屏零体积负担
 */

import type { DocumentFileType } from '@listentalk/shared-types';

let pdfWorkerConfigured = false;

export interface ParsedDocumentFile {
  title: string;
  fileType: DocumentFileType;
  content: string;
}

export interface DocumentSentence {
  index: number;
  paragraphIndex: number;
  text: string;
}

export interface DocumentParagraph {
  paragraphIndex: number;
  sentences: DocumentSentence[];
}

export interface ClickableToken {
  text: string;
  isWord: boolean;
  cleanWord: string;
  startChar: number;
  endChar: number;
}

/**
 * 解析用户选择的本地文档文件，提取干净可读的段落文本
 */
export async function parseImportedDocument(file: File): Promise<ParsedDocumentFile> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'txt';
  const title = file.name.replace(/\.[^.]+$/, '') || '未命名文档';

  if (ext === 'docx') {
    const mammothMod = await import('mammoth');
    const mammoth = mammothMod.default ?? mammothMod;
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    const content = normalizeDocumentText(result.value);
    if (!content) {
      throw new Error('未能从该 Word 文档中提取到有效文本内容。');
    }
    return { title, fileType: 'docx', content };
  }

  if (ext === 'pdf') {
    const pdfjsLib = await import('pdfjs-dist');
    if (!pdfWorkerConfigured) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url,
      ).toString();
      pdfWorkerConfigured = true;
    }
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    const pdf = await loadingTask.promise;
    const pages: string[] = [];

    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine += (currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ') ? ' ' : '') + str;
        }
        lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      if (lines.length > 0) {
        pages.push(lines.join(' '));
      }
    }

    const content = normalizeDocumentText(pages.join('\n\n'));
    if (!content) {
      throw new Error('未能从该 PDF 中提取到文本（若为扫描图片版 PDF，请先转为可复制文本的 PDF 或 Word）。');
    }
    return { title, fileType: 'pdf', content };
  }

  // 默认按纯文本 / Markdown 读取
  const raw = await file.text();
  const stripped = ext === 'md' ? stripMarkdownSyntax(raw) : raw;
  const content = normalizeDocumentText(stripped);
  if (!content) {
    throw new Error('文档内容为空，请选择包含英文文本的文档。');
  }
  return {
    title,
    fileType: ext === 'md' ? 'md' : 'txt',
    content,
  };
}

function stripMarkdownSyntax(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~>]/g, '');
}

function normalizeDocumentText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[ ]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const COMMON_ABBR = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K|No|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec)\.$/i;

/**
 * 将文档正文切分为段落 + 带全局索引的英文句子，用于全文连播与实时跟随高亮
 */
export function parseDocumentIntoParagraphs(content: string): {
  paragraphs: DocumentParagraph[];
  flatSentences: DocumentSentence[];
} {
  const rawParagraphs = content
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const paragraphs: DocumentParagraph[] = [];
  const flatSentences: DocumentSentence[] = [];
  let globalIdx = 0;

  rawParagraphs.forEach((paraText, paragraphIndex) => {
    const roughParts = paraText.match(/[^.!?。！？]+[.!?。！？]+["'”’)\]]*|[^.!?。！？]+$/g) ?? [paraText];
    const merged: string[] = [];

    for (const part of roughParts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (merged.length > 0 && COMMON_ABBR.test(merged[merged.length - 1])) {
        merged[merged.length - 1] = `${merged[merged.length - 1]} ${trimmed}`;
      } else {
        merged.push(trimmed);
      }
    }

    const sentences: DocumentSentence[] = merged.map((text) => {
      const s: DocumentSentence = {
        index: globalIdx++,
        paragraphIndex,
        text,
      };
      flatSentences.push(s);
      return s;
    });

    if (sentences.length > 0) {
      paragraphs.push({ paragraphIndex, sentences });
    }
  });

  return { paragraphs, flatSentences };
}

/**
 * 将句子拆分为可点击单词与原始标点/空格片段，保留排版原貌同时支持逐词点读与当前朗读词高亮
 */
export function tokenizeSentenceForClick(sentence: string): ClickableToken[] {
  const tokens: ClickableToken[] = [];
  const regex = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(sentence)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        text: sentence.slice(lastIndex, match.index),
        isWord: false,
        cleanWord: '',
        startChar: lastIndex,
        endChar: match.index,
      });
    }
    const word = match[0];
    tokens.push({
      text: word,
      isWord: true,
      cleanWord: word.replace(/’/g, "'"),
      startChar: match.index,
      endChar: match.index + word.length,
    });
    lastIndex = match.index + word.length;
  }

  if (lastIndex < sentence.length) {
    tokens.push({
      text: sentence.slice(lastIndex),
      isWord: false,
      cleanWord: '',
      startChar: lastIndex,
      endChar: sentence.length,
    });
  }

  return tokens;
}
