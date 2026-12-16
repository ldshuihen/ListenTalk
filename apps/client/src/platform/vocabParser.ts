/**
 * 智能单词文档解析器
 * 支持格式：
 *  - .csv / .tsv（支持带表头或无表头：word, phonetic, pos, meaning_zh, example_en, example_zh）
 *  - .txt / .md / .docx (Word) / .pdf（自动识别多种真实词表排版）
 *  - .json（数组对象格式）
 *
 * 自动兼容的文本词行写法示例：
 *  1. resilient /rɪˈzɪliənt/ adj. 有韧性的；能迅速恢复的
 *  2. pragmatic - 务实的；实用主义的
 *  3. articulate : v. 清晰地表达
 *  4. momentum	n. 势头；动力
 *  5. ubiquitous adj. 无处不在的
 *  6. ephemeral （纯英文单词表，每行一词，无释义也可导入）
 */

import type { ImportWordInput } from '@listentalk/shared-types';
import { parseImportedDocument } from './documentParser';

export interface ParsedVocabResult {
  suggestedWordbook: string;
  items: ImportWordInput[];
  ignoredLines: number;
}

export async function parseVocabFile(file: File): Promise<ParsedVocabResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'txt';
  const suggestedWordbook = file.name.replace(/\.[^.]+$/, '').trim() || '导入词书';

  if (ext === 'json') {
    const raw = await file.text();
    const parsed = JSON.parse(raw);
    const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.words) ? parsed.words : [];
    const items: ImportWordInput[] = [];
    let ignoredLines = 0;

    for (const entry of arr) {
      const lemma = String(entry?.lemma || entry?.word || entry?.english || '').trim();
      if (!lemma || !/[a-zA-Z]/.test(lemma)) {
        ignoredLines++;
        continue;
      }
      items.push({
        lemma,
        phonetic_us: String(entry?.phonetic_us || entry?.phonetic || '').trim(),
        phonetic_uk: String(entry?.phonetic_uk || '').trim(),
        pos: String(entry?.pos || '').trim(),
        meaning_zh: String(
          entry?.meaning_zh || entry?.meaning || entry?.translation || entry?.chinese || '',
        ).trim(),
        meaning_en: String(entry?.meaning_en || '').trim(),
        example_en: String(entry?.example_en || entry?.example || '').trim(),
        example_zh: String(entry?.example_zh || '').trim(),
        wordbook: String(entry?.wordbook || suggestedWordbook).trim(),
      });
    }
    return {
      suggestedWordbook,
      items: deduplicateWords(items),
      ignoredLines,
    };
  }

  if (ext === 'csv' || ext === 'tsv') {
    const raw = await file.text();
    return parseDelimitedVocab(raw, ext === 'tsv' ? '\t' : ',', suggestedWordbook);
  }

  // .docx / .pdf / .txt / .md 复用多格式文档提取器，保留换行结构
  if (ext === 'docx' || ext === 'pdf') {
    const doc = await parseImportedDocument(file);
    return parseFreeformVocabText(doc.content, suggestedWordbook);
  }

  const raw = await file.text();
  return parseFreeformVocabText(raw, suggestedWordbook);
}

export function parseFreeformVocabText(
  rawText: string,
  wordbook = '导入词书',
): ParsedVocabResult {
  const lines = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const items: ImportWordInput[] = [];
  let ignoredLines = 0;

  for (const originalLine of lines) {
    let line = originalLine.trim();
    if (!line) continue;

    // 跳过 Markdown 标题或分隔线
    if (/^#{1,6}\s/.test(line) || /^[-=_*]{3,}$/.test(line)) {
      ignoredLines++;
      continue;
    }

    // 去掉行首序号（例如 "1." "12)" "[3]" "•" "-"）
    line = line.replace(/^(?:\[\d+\]|\(?\d+\)?[.)、:]|[-•*▪●])\s*/, '').trim();
    if (!line || !/[a-zA-Z]/.test(line)) {
      ignoredLines++;
      continue;
    }

    // 若包含 Tab，优先按制表符拆列
    if (line.includes('\t')) {
      const cols = line.split('\t').map((c) => c.trim()).filter(Boolean);
      const parsed = parseColumnsFallback(cols, wordbook);
      if (parsed) {
        items.push(parsed);
        continue;
      }
    }

    // 1. 提取音标 /.../ 或 [...]（含国际音标或字母）
    let phonetic = '';
    const phoneticMatch = line.match(/(\/[^/\n]{1,40}\/|\[[^\]\n]{1,40}\])/);
    if (phoneticMatch) {
      phonetic = phoneticMatch[1];
      line = line.replace(phoneticMatch[0], ' ').replace(/\s{2,}/g, ' ').trim();
    }

    // 2. 提取词性（如 n. v. vt. vi. adj. adv. prep. conj. phr.）
    let pos = '';
    const posMatch = line.match(
      /(?:^|\s)((?:(?:n|v|vt|vi|adj|adv|prep|conj|pron|int|aux|phr|num|art)\.(?:\s*\/\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron|phr)\.)*))/i,
    );
    if (posMatch) {
      pos = posMatch[1].trim();
    }

    // 3. 按常见分隔符（| / ： / : / — / – / " - " / 首个中文字符 / 词性）切分英文词头与中文释义
    let lemma = '';
    let rest = '';

    const delimMatch = line.match(/^([A-Za-z][A-Za-z0-9'’\s-]{0,48}?)\s*(?:\||：|:|—|–|\s-\s)\s*(.+)$/);
    if (delimMatch) {
      lemma = delimMatch[1].trim();
      rest = delimMatch[2].trim();
    } else if (posMatch && posMatch.index !== undefined && posMatch.index > 0) {
      lemma = line.slice(0, posMatch.index).trim();
      rest = line.slice(posMatch.index + posMatch[0].length).trim();
    } else {
      const zhIndex = line.search(/[\u4e00-\u9fa5]/);
      if (zhIndex > 0) {
        lemma = line.slice(0, zhIndex).trim().replace(/[-:,;]+$/, '').trim();
        rest = line.slice(zhIndex).trim();
      } else {
        // 可能是纯英文单词行，或逗号分隔的多个英文单词
        const maybeMulti = line.split(/[,，;；]/).map((s) => s.trim()).filter(Boolean);
        if (maybeMulti.length > 1 && maybeMulti.every((w) => /^[A-Za-z][A-Za-z'’-]{0,35}$/.test(w))) {
          for (const w of maybeMulti) {
            items.push({
              lemma: w,
              phonetic_us: '',
              pos: '',
              meaning_zh: '',
              wordbook,
            });
          }
          continue;
        }
        if (/^[A-Za-z][A-Za-z'’\s-]{0,36}$/.test(line) && line.split(/\s+/).length <= 4) {
          lemma = line;
          rest = '';
        } else {
          ignoredLines++;
          continue;
        }
      }
    }

    // 清理 rest 中重复的词性前缀
    if (pos && rest.toLowerCase().startsWith(pos.toLowerCase())) {
      rest = rest.slice(pos.length).trim();
    }

    // 检查 rest 中是否带有 "例句:" 或 "e.g." 分隔的例句
    let meaningZh = rest;
    let exampleEn = '';
    const exMatch = rest.match(/^(.*?)(?:例句[：:]|e\.g\.[：:]|\|\|)\s*(.+)$/i);
    if (exMatch) {
      meaningZh = exMatch[1].trim();
      exampleEn = exMatch[2].trim();
    }

    lemma = lemma.replace(/^["'“”]+|["'“”]+$/g, '').trim();
    if (!lemma || !/[a-zA-Z]/.test(lemma) || lemma.length > 50) {
      ignoredLines++;
      continue;
    }

    items.push({
      lemma,
      phonetic_us: phonetic,
      pos,
      meaning_zh: meaningZh,
      example_en: exampleEn,
      wordbook,
    });
  }

  return {
    suggestedWordbook: wordbook,
    items: deduplicateWords(items),
    ignoredLines,
  };
}

function parseDelimitedVocab(
  raw: string,
  delimiter: ',' | '\t',
  wordbook: string,
): ParsedVocabResult {
  const rows = parseCsvRows(raw.replace(/^\uFEFF/, ''), delimiter);
  if (rows.length === 0) {
    return { suggestedWordbook: wordbook, items: [], ignoredLines: 0 };
  }

  const firstLower = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = firstLower.some((c) =>
    ['word', 'lemma', 'english', '单词', '英文', 'meaning', 'meaning_zh', '释义', '中文'].includes(c),
  );

  let startIdx = 0;
  let idxWord = 0;
  let idxPhonetic = -1;
  let idxPos = -1;
  let idxMeaning = 1;
  let idxExEn = -1;
  let idxExZh = -1;

  if (hasHeader) {
    startIdx = 1;
    idxWord = findCol(firstLower, ['word', 'lemma', 'english', '单词', '英文'], 0);
    idxPhonetic = findCol(firstLower, ['phonetic', 'phonetic_us', 'ipa', '音标'], -1);
    idxPos = findCol(firstLower, ['pos', 'part_of_speech', '词性'], -1);
    idxMeaning = findCol(
      firstLower,
      ['meaning_zh', 'meaning', 'translation', 'chinese', '释义', '中文', '意思'],
      idxWord === 0 ? 1 : 0,
    );
    idxExEn = findCol(firstLower, ['example_en', 'example', 'sentence', '例句', '英文例句'], -1);
    idxExZh = findCol(firstLower, ['example_zh', '例句翻译', '中文例句'], -1);
  }

  const items: ImportWordInput[] = [];
  let ignoredLines = 0;

  for (let i = startIdx; i < rows.length; i++) {
    const cols = rows[i].map((c) => c.trim());
    if (cols.every((c) => !c)) continue;

    if (!hasHeader) {
      const parsed = parseColumnsFallback(cols, wordbook);
      if (parsed) {
        items.push(parsed);
      } else {
        ignoredLines++;
      }
      continue;
    }

    const lemma = cols[idxWord] || '';
    if (!lemma || !/[a-zA-Z]/.test(lemma)) {
      ignoredLines++;
      continue;
    }
    items.push({
      lemma,
      phonetic_us: idxPhonetic >= 0 ? cols[idxPhonetic] || '' : '',
      pos: idxPos >= 0 ? cols[idxPos] || '' : '',
      meaning_zh: idxMeaning >= 0 ? cols[idxMeaning] || '' : '',
      example_en: idxExEn >= 0 ? cols[idxExEn] || '' : '',
      example_zh: idxExZh >= 0 ? cols[idxExZh] || '' : '',
      wordbook,
    });
  }

  return {
    suggestedWordbook: wordbook,
    items: deduplicateWords(items),
    ignoredLines,
  };
}

function parseColumnsFallback(cols: string[], wordbook: string): ImportWordInput | null {
  if (cols.length === 0) return null;
  const lemma = cols[0].trim();
  if (!lemma || !/[a-zA-Z]/.test(lemma)) return null;

  if (cols.length === 1) {
    return { lemma, meaning_zh: '', wordbook };
  }
  if (cols.length === 2) {
    return { lemma, meaning_zh: cols[1], wordbook };
  }
  // 3列及以上：自动判断第 2 列是否为音标
  const col1 = cols[1];
  const isPhonetic = /^[\/\[].*[\/\]]$/.test(col1);
  if (isPhonetic) {
    return {
      lemma,
      phonetic_us: col1,
      pos: cols.length >= 4 && /^[a-z.\/]+$/i.test(cols[2]) ? cols[2] : '',
      meaning_zh: cols.length >= 4 && /^[a-z.\/]+$/i.test(cols[2]) ? cols[3] : cols[2],
      example_en: cols[4] || '',
      wordbook,
    };
  }
  return {
    lemma,
    pos: /^[a-z.\/]+$/i.test(col1) ? col1 : '',
    meaning_zh: /^[a-z.\/]+$/i.test(col1) ? cols[2] || '' : col1,
    example_en: cols[3] || '',
    wordbook,
  };
}

function findCol(headers: string[], candidates: string[], fallback: number): number {
  const idx = headers.findIndex((h) => candidates.includes(h));
  return idx >= 0 ? idx : fallback;
}

function parseCsvRows(input: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function deduplicateWords(items: ImportWordInput[]): ImportWordInput[] {
  const map = new Map<string, ImportWordInput>();
  for (const item of items) {
    const key = item.lemma.trim().toLowerCase();
    if (!key) continue;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, item);
    } else {
      map.set(key, {
        ...prev,
        phonetic_us: prev.phonetic_us || item.phonetic_us,
        pos: prev.pos || item.pos,
        meaning_zh: prev.meaning_zh || item.meaning_zh,
        example_en: prev.example_en || item.example_en,
      });
    }
  }
  return Array.from(map.values());
}

export const SAMPLE_VOCAB_CSV = `word,phonetic,pos,meaning_zh,example_en,example_zh
pragmatic,/præɡˈmætɪk/,adj.,务实的；实用主义的,"We took a pragmatic approach to launching our product.",我们采取了务实的方式来发布产品。
eloquent,/ˈeləkwənt/,adj.,雄辩的；表达流畅的,"Her eloquent speech inspired the entire team.",她富有说服力的演讲鼓舞了整个团队。
ubiquitous,/juːˈbɪkwɪtəs/,adj.,无处不在的；普遍存在的,"Smartphones have become ubiquitous in daily learning.",智能手机在日常学习中已无处不在。
meticulous,/məˈtɪkjələs/,adj.,一丝不苟的；极其细致的,"He keeps meticulous notes for every listening session.",他对每次精听练习都做极其细致的笔记。
catalyst,/ˈkætəlɪst/,n.,催化剂；促进因素,"Consistent shadowing was the catalyst for my spoken fluency.",持续跟读是我口语变得流利的催化剂。
`;
