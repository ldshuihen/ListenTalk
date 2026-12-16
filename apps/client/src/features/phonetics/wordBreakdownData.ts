/**
 * 常见高频英文单词「逐音标拆解拼读」语料库（60 个精选核心词）
 * 每个单词包含：
 *  - 标准美音 (GA) / 英音 (RP) 音标
 *  - 按音节划分的逐音素拆解（精确映射至 48 国际音标表的 phonemeId + 对应拼写字母）
 *  - 重音标记（primary / secondary / none）
 *  - 面向中国学习者的发音避坑与美英差异提示
 * 同时提供通用 IPA 解析器 `parseIpaToSyllables`，支持对任意用户输入的新词实时拆解音标发音。
 */

export type WordBreakdownCategory = 'daily' | 'work' | 'tricky' | 'travel' | 'core_verbs';

export interface PhonemeToken {
  /** 对应 ipaData.ts 中 IPA_PHONEMES 的精确 id */
  phonemeId: string;
  /** 胶囊展示符号（如 æ, p, ə, l） */
  display: string;
  /** 对应的单词拼写字母（如 a, pp, le），用于建立自然拼读直觉 */
  letters?: string;
}

export interface WordSyllable {
  /** 音节拼写片段（如 ap / ple） */
  letters: string;
  /** 重音级别 */
  stress: 'primary' | 'secondary' | 'none';
  /** 该音节包含的逐个音标胶囊 */
  tokens: PhonemeToken[];
}

export interface WordPhonemeBreakdown {
  word: string;
  zh: string;
  category: WordBreakdownCategory;
  level: '基础高频' | '四六级' | '职场高频' | '易错精讲';
  ipaUs: string;
  ipaUk: string;
  syllablesUs: WordSyllable[];
  /** 若英音与美音音素结构不同则单独给出，否则默认复用 syllablesUs */
  syllablesUk?: WordSyllable[];
  tipZh: string;
  /** 标记是否为在线查词动态解析生成 */
  isCustomLookup?: boolean;
}

export const WORD_BREAKDOWN_CATEGORY_META: Record<
  WordBreakdownCategory,
  { label: string; desc: string }
> = {
  daily: { label: '日常高频 (15)', desc: '最常开口的生活基础词，打牢单音拼合手感' },
  work: { label: '职场与科技 (12)', desc: '外企会议、编程与英语学习高频词' },
  tricky: { label: '极易读错词 (12)', desc: '吞音、不发音字母与重音移位重灾区' },
  travel: { label: '出行与饮食 (11)', desc: '机场、酒店、点餐、旅游实用高频词' },
  core_verbs: { label: '核心动形词 (10)', desc: '表达观点与描述感受的高频多音节词' },
};

/** 简写构造辅助函数，保持词库紧凑且类型安全 */
const tk = (phonemeId: string, display: string, letters?: string): PhonemeToken => ({
  phonemeId,
  display,
  letters,
});

const syl = (
  letters: string,
  stress: 'primary' | 'secondary' | 'none',
  tokens: PhonemeToken[],
): WordSyllable => ({ letters, stress, tokens });

export const COMMON_WORD_BREAKDOWNS: WordPhonemeBreakdown[] = [
  // ==================== 1. 日常生活高频词（15 词） ====================
  {
    word: 'apple',
    zh: '苹果',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈæp.əl/',
    ipaUk: '/ˈæp.əl/',
    syllablesUs: [
      syl('ap', 'primary', [tk('ae', 'æ', 'a'), tk('p', 'p', 'p')]),
      syl('ple', 'none', [tk('schwa', 'ə', 'e'), tk('l', 'l', 'l')]),
    ],
    tipZh: '开头 /æ/ 嘴巴要扁平张大（像咧嘴咬苹果），词尾 -le 读成轻弱含糊的 /əl/，舌尖顺势顶住上齿龈。',
  },
  {
    word: 'water',
    zh: '水',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈwɔː.tər/',
    ipaUk: '/ˈwɔː.tə/',
    syllablesUs: [
      syl('wa', 'primary', [tk('w', 'w', 'w'), tk('O:', 'ɔː', 'a')]),
      syl('ter', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'e'), tk('r', 'r', 'r')]),
    ],
    syllablesUk: [
      syl('wa', 'primary', [tk('w', 'w', 'w'), tk('O:', 'ɔː', 'a')]),
      syl('ter', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'er')]),
    ],
    tipZh: '英音 /t/ 清晰爆破、词尾不卷舌 /ə/；美音常把中间 /t/ 闪音轻化（类似轻快 d）并带卷舌 /ər/。',
  },
  {
    word: 'coffee',
    zh: '咖啡',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈkɔː.fi/',
    ipaUk: '/ˈkɒf.i/',
    syllablesUs: [
      syl('cof', 'primary', [tk('k', 'k', 'c'), tk('O:', 'ɔː', 'o')]),
      syl('fee', 'none', [tk('f', 'f', 'ff'), tk('i:', 'i', 'ee')]),
    ],
    syllablesUk: [
      syl('cof', 'primary', [tk('k', 'k', 'c'), tk('Q', 'ɒ', 'o'), tk('f', 'f', 'ff')]),
      syl('fee', 'none', [tk('i:', 'i', 'ee')]),
    ],
    tipZh: '重音在第一音节！英音第一音节短促圆唇 /ɒ/，美音偏长偏开 /ɔː/ 或 /ɑː/；不要读成中文“卡菲”。',
  },
  {
    word: 'hello',
    zh: '你好',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/həˈloʊ/',
    ipaUk: '/həˈləʊ/',
    syllablesUs: [
      syl('hel', 'none', [tk('h', 'h', 'h'), tk('schwa', 'ə', 'e')]),
      syl('lo', 'primary', [tk('l', 'l', 'll'), tk('@U', 'oʊ', 'o')]),
    ],
    syllablesUk: [
      syl('hel', 'none', [tk('h', 'h', 'h'), tk('schwa', 'ə', 'e')]),
      syl('lo', 'primary', [tk('l', 'l', 'll'), tk('@U', 'əʊ', 'o')]),
    ],
    tipZh: '第一音节是极轻的弱元音 /ə/，重音落在后半段 /loʊ/，双元音结尾嘴唇要收圆。',
  },
  {
    word: 'thank',
    zh: '感谢',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/θæŋk/',
    ipaUk: '/θæŋk/',
    syllablesUs: [
      syl('thank', 'primary', [
        tk('T', 'θ', 'th'),
        tk('ae', 'æ', 'a'),
        tk('N', 'ŋ', 'n'),
        tk('k', 'k', 'k'),
      ]),
    ],
    tipZh: '高频易错：千万别读成 /sæŋk/（sank 沉没）！开头 /θ/ 舌尖必须轻伸到上下门牙之间送气。',
  },
  {
    word: 'morning',
    zh: '早晨',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈmɔːr.nɪŋ/',
    ipaUk: '/ˈmɔː.nɪŋ/',
    syllablesUs: [
      syl('mor', 'primary', [tk('m', 'm', 'm'), tk('O:', 'ɔː', 'o'), tk('r', 'r', 'r')]),
      syl('ning', 'none', [tk('n', 'n', 'n'), tk('I', 'ɪ', 'i'), tk('N', 'ŋ', 'ng')]),
    ],
    syllablesUk: [
      syl('mor', 'primary', [tk('m', 'm', 'm'), tk('O:', 'ɔː', 'or')]),
      syl('ning', 'none', [tk('n', 'n', 'n'), tk('I', 'ɪ', 'i'), tk('N', 'ŋ', 'ng')]),
    ],
    tipZh: '词尾 -ng 是纯后鼻音 /ŋ/，不要把 g 单独爆破读成 “mor-nin-ge”。',
  },
  {
    word: 'family',
    zh: '家庭；家人',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈfæm.ə.li/',
    ipaUk: '/ˈfæm.ə.li/',
    syllablesUs: [
      syl('fam', 'primary', [tk('f', 'f', 'f'), tk('ae', 'æ', 'a'), tk('m', 'm', 'm')]),
      syl('i', 'none', [tk('schwa', 'ə', 'i')]),
      syl('ly', 'none', [tk('l', 'l', 'l'), tk('i:', 'i', 'y')]),
    ],
    tipZh: '中间字母 i 在快语速中常极度弱化（近乎 2 音节 /ˈfæm.li/），重点把首音节 /fæm/ 读饱满。',
  },
  {
    word: 'friend',
    zh: '朋友',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/frend/',
    ipaUk: '/frend/',
    syllablesUs: [
      syl('friend', 'primary', [
        tk('f', 'f', 'f'),
        tk('r', 'r', 'r'),
        tk('e', 'e', 'ie'),
        tk('n', 'n', 'n'),
        tk('d', 'd', 'd'),
      ]),
    ],
    tipZh: 'ie 组合这里只发短元音 /e/（不发 /iː/），注意 /f/ 和 /r/ 紧连不要中间夹元音“fu-rend”。',
  },
  {
    word: 'people',
    zh: '人们',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈpiː.pəl/',
    ipaUk: '/ˈpiː.pəl/',
    syllablesUs: [
      syl('peo', 'primary', [tk('p', 'p', 'p'), tk('i:', 'iː', 'eo')]),
      syl('ple', 'none', [tk('p', 'p', 'p'), tk('schwa', 'ə', 'e'), tk('l', 'l', 'l')]),
    ],
    tipZh: 'eo 发长元音 /iː/，词尾 -ple 是轻弱的 /pəl/，不要拖长成“皮跑”。',
  },
  {
    word: 'school',
    zh: '学校',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/skuːl/',
    ipaUk: '/skuːl/',
    syllablesUs: [
      syl('school', 'primary', [
        tk('s', 's', 's'),
        tk('k', 'k', 'ch'),
        tk('u:', 'uː', 'oo'),
        tk('l', 'l', 'l'),
      ]),
    ],
    tipZh: 's 后的清辅音 /k/ 发生浊化听感接近不送气的 /g/；词尾 /l/ 为暗 L，舌后微抬贴软腭。',
  },
  {
    word: 'teacher',
    zh: '老师',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈtiː.tʃər/',
    ipaUk: '/ˈtiː.tʃə/',
    syllablesUs: [
      syl('tea', 'primary', [tk('t', 't', 't'), tk('i:', 'iː', 'ea')]),
      syl('cher', 'none', [tk('tS', 'tʃ', 'ch'), tk('schwa', 'ə', 'e'), tk('r', 'r', 'r')]),
    ],
    syllablesUk: [
      syl('tea', 'primary', [tk('t', 't', 't'), tk('i:', 'iː', 'ea')]),
      syl('cher', 'none', [tk('tS', 'tʃ', 'ch'), tk('schwa', 'ə', 'er')]),
    ],
    tipZh: 'ea 发长元音 /iː/，ch 读清破擦音 /tʃ/（双唇微撅不振动声带）。',
  },
  {
    word: 'music',
    zh: '音乐',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈmjuː.zɪk/',
    ipaUk: '/ˈmjuː.zɪk/',
    syllablesUs: [
      syl('mu', 'primary', [tk('m', 'm', 'm'), tk('j', 'j', 'u'), tk('u:', 'uː', 'u')]),
      syl('sic', 'none', [tk('z', 'z', 's'), tk('I', 'ɪ', 'i'), tk('k', 'k', 'c')]),
    ],
    tipZh: '注意字母 s 在两个元音间发浊辅音 /z/（摸喉振动），u 含半元音 /j/ 滑向 /uː/。',
  },
  {
    word: 'weather',
    zh: '天气',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈweð.ər/',
    ipaUk: '/ˈweð.ə/',
    syllablesUs: [
      syl('wea', 'primary', [tk('w', 'w', 'w'), tk('e', 'e', 'ea')]),
      syl('ther', 'none', [tk('D', 'ð', 'th'), tk('schwa', 'ə', 'e'), tk('r', 'r', 'r')]),
    ],
    syllablesUk: [
      syl('wea', 'primary', [tk('w', 'w', 'w'), tk('e', 'e', 'ea')]),
      syl('ther', 'none', [tk('D', 'ð', 'th'), tk('schwa', 'ə', 'er')]),
    ],
    tipZh: '双重点音标：开头 /w/ 圆唇不要咬唇（防读成 v），中间 th 是浊咬舌音 /ð/（舌尖伸齿间且声带振动）。',
  },
  {
    word: 'happy',
    zh: '开心的',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/ˈhæp.i/',
    ipaUk: '/ˈhæp.i/',
    syllablesUs: [
      syl('hap', 'primary', [tk('h', 'h', 'h'), tk('ae', 'æ', 'a'), tk('p', 'p', 'pp')]),
      syl('py', 'none', [tk('i:', 'i', 'y')]),
    ],
    tipZh: '不要把 /h/ 读成汉语“喝”，只需声门轻轻呼气；/æ/ 嘴角向两侧拉开。',
  },
  {
    word: 'world',
    zh: '世界',
    category: 'daily',
    level: '基础高频',
    ipaUs: '/wɜːrld/',
    ipaUk: '/wɜːld/',
    syllablesUs: [
      syl('world', 'primary', [
        tk('w', 'w', 'w'),
        tk('3:', 'ɜːr', 'or'),
        tk('l', 'l', 'l'),
        tk('d', 'd', 'd'),
      ]),
    ],
    syllablesUk: [
      syl('world', 'primary', [
        tk('w', 'w', 'w'),
        tk('3:', 'ɜː', 'or'),
        tk('l', 'l', 'l'),
        tk('d', 'd', 'd'),
      ]),
    ],
    tipZh: '公认最难单音节词之一！诀窍：先圆唇发 /wɜːr/，然后舌尖稳稳顶到上齿龈发暗 /l/，最后轻弹 /d/。',
  },

  // ==================== 2. 职场与科技高频词（12 词） ====================
  {
    word: 'English',
    zh: '英语；英国的',
    category: 'work',
    level: '基础高频',
    ipaUs: '/ˈɪŋ.ɡlɪʃ/',
    ipaUk: '/ˈɪŋ.ɡlɪʃ/',
    syllablesUs: [
      syl('Eng', 'primary', [tk('I', 'ɪ', 'E'), tk('N', 'ŋ', 'n')]),
      syl('lish', 'none', [tk('g', 'ɡ', 'g'), tk('l', 'l', 'l'), tk('I', 'ɪ', 'i'), tk('S', 'ʃ', 'sh')]),
    ],
    tipZh: '开头是短元音 /ɪ/（不是长音 /iː/），n 在 g 前同化为后鼻音 /ŋ/，词尾 sh 撅唇发 /ʃ/。',
  },
  {
    word: 'computer',
    zh: '电脑；计算机',
    category: 'work',
    level: '基础高频',
    ipaUs: '/kəmˈpjuː.tər/',
    ipaUk: '/kəmˈpjuː.tə/',
    syllablesUs: [
      syl('com', 'none', [tk('k', 'k', 'c'), tk('schwa', 'ə', 'o'), tk('m', 'm', 'm')]),
      syl('pu', 'primary', [tk('p', 'p', 'p'), tk('j', 'j', 'u'), tk('u:', 'uː', 'u')]),
      syl('ter', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'e'), tk('r', 'r', 'r')]),
    ],
    syllablesUk: [
      syl('com', 'none', [tk('k', 'k', 'c'), tk('schwa', 'ə', 'o'), tk('m', 'm', 'm')]),
      syl('pu', 'primary', [tk('p', 'p', 'p'), tk('j', 'j', 'u'), tk('u:', 'uː', 'u')]),
      syl('ter', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'er')]),
    ],
    tipZh: '第一音节 com 必须轻读成 /kəm/，千万不要重读成 /kɒm/；重音牢牢落在中间 /ˈpjuː/。',
  },
  {
    word: 'schedule',
    zh: '日程表；安排',
    category: 'work',
    level: '职场高频',
    ipaUs: '/ˈskedʒ.uːl/',
    ipaUk: '/ˈʃedʒ.uːl/',
    syllablesUs: [
      syl('sche', 'primary', [tk('s', 's', 's'), tk('k', 'k', 'ch'), tk('e', 'e', 'e')]),
      syl('dule', 'none', [tk('dZ', 'dʒ', 'd'), tk('u:', 'uː', 'u'), tk('l', 'l', 'le')]),
    ],
    syllablesUk: [
      syl('sche', 'primary', [tk('S', 'ʃ', 'sch'), tk('e', 'e', 'e')]),
      syl('dule', 'none', [tk('dZ', 'dʒ', 'd'), tk('u:', 'uː', 'u'), tk('l', 'l', 'le')]),
    ],
    tipZh: '经典美英差异词！切上方「美音 / 英音」体验：美音开头读 /sk/，英音传统读 /ʃ/（“舍-久尔”）。',
  },
  {
    word: 'project',
    zh: '项目；工程（名词）',
    category: 'work',
    level: '职场高频',
    ipaUs: '/ˈprɑː.dʒekt/',
    ipaUk: '/ˈprɒdʒ.ekt/',
    syllablesUs: [
      syl('pro', 'primary', [tk('p', 'p', 'p'), tk('r', 'r', 'r'), tk('a:', 'ɑː', 'o')]),
      syl('ject', 'none', [tk('dZ', 'dʒ', 'j'), tk('e', 'e', 'e'), tk('k', 'k', 'c'), tk('t', 't', 't')]),
    ],
    syllablesUk: [
      syl('proj', 'primary', [tk('p', 'p', 'p'), tk('r', 'r', 'r'), tk('Q', 'ɒ', 'o'), tk('dZ', 'dʒ', 'j')]),
      syl('ect', 'none', [tk('e', 'e', 'e'), tk('k', 'k', 'c'), tk('t', 't', 't')]),
    ],
    tipZh: '“名前动后”重音规则：作名词“项目”重音在前 /ˈprɑːdʒekt/；作动词“投射/预计”重音在后 /prəˈdʒekt/。',
  },
  {
    word: 'meeting',
    zh: '会议；会面',
    category: 'work',
    level: '职场高频',
    ipaUs: '/ˈmiː.tɪŋ/',
    ipaUk: '/ˈmiː.tɪŋ/',
    syllablesUs: [
      syl('mee', 'primary', [tk('m', 'm', 'm'), tk('i:', 'iː', 'ee')]),
      syl('ting', 'none', [tk('t', 't', 't'), tk('I', 'ɪ', 'i'), tk('N', 'ŋ', 'ng')]),
    ],
    tipZh: '第一音节 ee 发饱满长音 /iː/，后半段 -ting 轻快收尾，鼻腔共鸣收在 /ŋ/。',
  },
  {
    word: 'language',
    zh: '语言',
    category: 'work',
    level: '四六级',
    ipaUs: '/ˈlæŋ.ɡwɪdʒ/',
    ipaUk: '/ˈlæŋ.ɡwɪdʒ/',
    syllablesUs: [
      syl('lan', 'primary', [tk('l', 'l', 'l'), tk('ae', 'æ', 'a'), tk('N', 'ŋ', 'n')]),
      syl('guage', 'none', [tk('g', 'ɡ', 'g'), tk('w', 'w', 'u'), tk('I', 'ɪ', 'a'), tk('dZ', 'dʒ', 'ge')]),
    ],
    tipZh: '后半段 -guage 读 /ɡwɪdʒ/，字母 u 变成半元音 /w/，不要把 age 读成“年龄 /eɪdʒ/”。',
  },
  {
    word: 'question',
    zh: '问题；疑问',
    category: 'work',
    level: '基础高频',
    ipaUs: '/ˈkwes.tʃən/',
    ipaUk: '/ˈkwes.tʃən/',
    syllablesUs: [
      syl('ques', 'primary', [tk('k', 'k', 'q'), tk('w', 'w', 'u'), tk('e', 'e', 'e'), tk('s', 's', 's')]),
      syl('tion', 'none', [tk('tS', 'tʃ', 't'), tk('schwa', 'ə', 'io'), tk('n', 'n', 'n')]),
    ],
    tipZh: '常见规律：s 后面的 -tion 读 /tʃən/（不是 /ʃən/），qu 永远是 /kw/ 组合。',
  },
  {
    word: 'system',
    zh: '系统；体系',
    category: 'work',
    level: '职场高频',
    ipaUs: '/ˈsɪs.təm/',
    ipaUk: '/ˈsɪs.təm/',
    syllablesUs: [
      syl('sys', 'primary', [tk('s', 's', 's'), tk('I', 'ɪ', 'y'), tk('s', 's', 's')]),
      syl('tem', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'e'), tk('m', 'm', 'm')]),
    ],
    tipZh: '词尾 -tem 里的 e 弱化为 /ə/，收尾 /m/ 双唇要完全闭合鼻腔发声。',
  },
  {
    word: 'problem',
    zh: '问题；难题',
    category: 'work',
    level: '基础高频',
    ipaUs: '/ˈprɑːb.ləm/',
    ipaUk: '/ˈprɒb.ləm/',
    syllablesUs: [
      syl('prob', 'primary', [tk('p', 'p', 'p'), tk('r', 'r', 'r'), tk('a:', 'ɑː', 'o'), tk('b', 'b', 'b')]),
      syl('lem', 'none', [tk('l', 'l', 'l'), tk('schwa', 'ə', 'e'), tk('m', 'm', 'm')]),
    ],
    syllablesUk: [
      syl('prob', 'primary', [tk('p', 'p', 'p'), tk('r', 'r', 'r'), tk('Q', 'ɒ', 'o'), tk('b', 'b', 'b')]),
      syl('lem', 'none', [tk('l', 'l', 'l'), tk('schwa', 'ə', 'e'), tk('m', 'm', 'm')]),
    ],
    tipZh: '美音 o 张大嘴发 /ɑː/，英音短圆唇 /ɒ/；后半段 -lem 弱读 /ləm/ 闭唇收尾。',
  },
  {
    word: 'develop',
    zh: '开发；发展',
    category: 'work',
    level: '职场高频',
    ipaUs: '/dɪˈvel.əp/',
    ipaUk: '/dɪˈvel.əp/',
    syllablesUs: [
      syl('de', 'none', [tk('d', 'd', 'd'), tk('I', 'ɪ', 'e')]),
      syl('vel', 'primary', [tk('v', 'v', 'v'), tk('e', 'e', 'e'), tk('l', 'l', 'l')]),
      syl('op', 'none', [tk('schwa', 'ə', 'o'), tk('p', 'p', 'p')]),
    ],
    tipZh: '重音在第二音节 /ˈvel/！上门牙轻咬下唇振动声带发 /v/，不要重读在开头 de-。',
  },
  {
    word: 'future',
    zh: '未来；将来',
    category: 'work',
    level: '四六级',
    ipaUs: '/ˈfjuː.tʃər/',
    ipaUk: '/ˈfjuː.tʃə/',
    syllablesUs: [
      syl('fu', 'primary', [tk('f', 'f', 'f'), tk('j', 'j', 'u'), tk('u:', 'uː', 'u')]),
      syl('ture', 'none', [tk('tS', 'tʃ', 't'), tk('schwa', 'ə', 'u'), tk('r', 'r', 're')]),
    ],
    syllablesUk: [
      syl('fu', 'primary', [tk('f', 'f', 'f'), tk('j', 'j', 'u'), tk('u:', 'uː', 'u')]),
      syl('ture', 'none', [tk('tS', 'tʃ', 't'), tk('schwa', 'ə', 'ure')]),
    ],
    tipZh: '词尾 -ture 是极高产词根，几乎统一读 /tʃər/（美）或 /tʃə/（英），如 nature, picture, culture。',
  },
  {
    word: 'focus',
    zh: '专注；焦点',
    category: 'work',
    level: '职场高频',
    ipaUs: '/ˈfoʊ.kəs/',
    ipaUk: '/ˈfəʊ.kəs/',
    syllablesUs: [
      syl('fo', 'primary', [tk('f', 'f', 'f'), tk('@U', 'oʊ', 'o')]),
      syl('cus', 'none', [tk('k', 'k', 'c'), tk('schwa', 'ə', 'u'), tk('s', 's', 's')]),
    ],
    syllablesUk: [
      syl('fo', 'primary', [tk('f', 'f', 'f'), tk('@U', 'əʊ', 'o')]),
      syl('cus', 'none', [tk('k', 'k', 'c'), tk('schwa', 'ə', 'u'), tk('s', 's', 's')]),
    ],
    tipZh: '开头是饱满双元音 /oʊ/（绝对不要读短音 /ʌ/！），收尾 -cus 轻读 /kəs/。',
  },

  // ==================== 3. 中国人极易读错词（12 词） ====================
  {
    word: 'comfortable',
    zh: '舒适的；舒服的',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈkʌmf.tər.bəl/',
    ipaUk: '/ˈkʌmf.tə.bəl/',
    syllablesUs: [
      syl('comf', 'primary', [tk('k', 'k', 'c'), tk('V', 'ʌ', 'o'), tk('m', 'm', 'm'), tk('f', 'f', 'f')]),
      syl('ter', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'or'), tk('r', 'r', 'r')]),
      syl('ble', 'none', [tk('b', 'b', 'b'), tk('schwa', 'ə', 'e'), tk('l', 'l', 'l')]),
    ],
    syllablesUk: [
      syl('comf', 'primary', [tk('k', 'k', 'c'), tk('V', 'ʌ', 'o'), tk('m', 'm', 'm'), tk('f', 'f', 'f')]),
      syl('ta', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'a')]),
      syl('ble', 'none', [tk('b', 'b', 'b'), tk('schwa', 'ə', 'e'), tk('l', 'l', 'l')]),
    ],
    tipZh: '头号易错词！不要拆成 4 音节 com-for-ta-ble，母语者几乎都吞掉中间元音，只读 3 音节“COMF-ter-bul”！',
  },
  {
    word: 'vegetable',
    zh: '蔬菜',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈvedʒ.tə.bəl/',
    ipaUk: '/ˈvedʒ.tə.bəl/',
    syllablesUs: [
      syl('veg', 'primary', [tk('v', 'v', 'v'), tk('e', 'e', 'e'), tk('dZ', 'dʒ', 'g')]),
      syl('ta', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'a')]),
      syl('ble', 'none', [tk('b', 'b', 'b'), tk('schwa', 'ə', 'e'), tk('l', 'l', 'l')]),
    ],
    tipZh: '同样只有 3 个音节！中间第二个 e 不发音，不要读成 ve-ge-table（把后面读成桌子 table 是最常见误区）。',
  },
  {
    word: 'chocolate',
    zh: '巧克力',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈtʃɑːk.lət/',
    ipaUk: '/ˈtʃɒk.lət/',
    syllablesUs: [
      syl('choc', 'primary', [tk('tS', 'tʃ', 'ch'), tk('a:', 'ɑː', 'o'), tk('k', 'k', 'c')]),
      syl('late', 'none', [tk('l', 'l', 'l'), tk('schwa', 'ə', 'a'), tk('t', 't', 'te')]),
    ],
    syllablesUk: [
      syl('choc', 'primary', [tk('tS', 'tʃ', 'ch'), tk('Q', 'ɒ', 'o'), tk('k', 'k', 'c')]),
      syl('late', 'none', [tk('l', 'l', 'l'), tk('schwa', 'ə', 'a'), tk('t', 't', 'te')]),
    ],
    tipZh: '只要 2 个音节！中间的 o 吞掉，结尾 -late 弱读 /lət/（绝不读成迟到 /leɪt/）。',
  },
  {
    word: 'Wednesday',
    zh: '星期三',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈwenz.deɪ/',
    ipaUk: '/ˈwenz.deɪ/',
    syllablesUs: [
      syl('Wednes', 'primary', [tk('w', 'w', 'W'), tk('e', 'e', 'e'), tk('n', 'n', 'n'), tk('z', 'z', 's')]),
      syl('day', 'none', [tk('d', 'd', 'd'), tk('eI', 'eɪ', 'ay')]),
    ],
    tipZh: '第一个 d 和第二个 e 完全不发音！直接读 /ˈwenz.deɪ/，切忌读出 “wed-nes-day”。',
  },
  {
    word: 'clothes',
    zh: '衣服；服装',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/kloʊz/',
    ipaUk: '/kləʊðz/',
    syllablesUs: [
      syl('clothes', 'primary', [tk('k', 'k', 'c'), tk('l', 'l', 'l'), tk('@U', 'oʊ', 'o'), tk('z', 'z', 'thes')]),
    ],
    syllablesUk: [
      syl('clothes', 'primary', [
        tk('k', 'k', 'c'),
        tk('l', 'l', 'l'),
        tk('@U', 'əʊ', 'o'),
        tk('D', 'ð', 'th'),
        tk('z', 'z', 'es'),
      ]),
    ],
    tipZh: '只有一个音节！千万别读成两音节“clo-ziz”。日常口语中 /ð/ 常省去，听起来和动词 close /kloʊz/ 几乎一样。',
  },
  {
    word: 'pronunciation',
    zh: '发音；读法',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/prəˌnʌn.siˈeɪ.ʃən/',
    ipaUk: '/prəˌnʌn.siˈeɪ.ʃən/',
    syllablesUs: [
      syl('pro', 'none', [tk('p', 'p', 'p'), tk('r', 'r', 'r'), tk('schwa', 'ə', 'o')]),
      syl('nun', 'secondary', [tk('n', 'n', 'n'), tk('V', 'ʌ', 'u'), tk('n', 'n', 'n')]),
      syl('ci', 'none', [tk('s', 's', 'c'), tk('i:', 'i', 'i')]),
      syl('a', 'primary', [tk('eI', 'eɪ', 'a')]),
      syl('tion', 'none', [tk('S', 'ʃ', 't'), tk('schwa', 'ə', 'io'), tk('n', 'n', 'n')]),
    ],
    tipZh: '拼写与动词 pronounce 不同，中间是 nun 而不是 noun！发短音 /nʌn/，主重音在 -a- /ˈeɪ/ 上。',
  },
  {
    word: 'island',
    zh: '岛屿',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈaɪ.lənd/',
    ipaUk: '/ˈaɪ.lənd/',
    syllablesUs: [
      syl('is', 'primary', [tk('aI', 'aɪ', 'i')]),
      syl('land', 'none', [tk('l', 'l', 'l'), tk('schwa', 'ə', 'a'), tk('n', 'n', 'n'), tk('d', 'd', 'd')]),
    ],
    tipZh: '字母 s 完全静音不发音！直接读 /ˈaɪ.lənd/，不要读出 s。',
  },
  {
    word: 'iron',
    zh: '铁；熨斗',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈaɪ.ərn/',
    ipaUk: '/ˈaɪ.ən/',
    syllablesUs: [
      syl('i', 'primary', [tk('aI', 'aɪ', 'i')]),
      syl('ron', 'none', [tk('schwa', 'ə', 'o'), tk('r', 'r', 'r'), tk('n', 'n', 'n')]),
    ],
    syllablesUk: [
      syl('i', 'primary', [tk('aI', 'aɪ', 'i')]),
      syl('ron', 'none', [tk('schwa', 'ə', 'ro'), tk('n', 'n', 'n')]),
    ],
    tipZh: '极高发误读词！不要按拼写读成 “i-ron /ˈaɪrɒn/”；美音读“爱-尔恩”/ˈaɪərn/，英音读“爱-恩”/ˈaɪən/。',
  },
  {
    word: 'salmon',
    zh: '三文鱼；鲑鱼',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈsæm.ən/',
    ipaUk: '/ˈsæm.ən/',
    syllablesUs: [
      syl('salm', 'primary', [tk('s', 's', 's'), tk('ae', 'æ', 'a'), tk('m', 'm', 'm')]),
      syl('on', 'none', [tk('schwa', 'ə', 'o'), tk('n', 'n', 'n')]),
    ],
    tipZh: '餐厅点单必考：字母 l 完全静音不发音！直接读 /ˈsæm.ən/（和人名 Sam 开头相同）。',
  },
  {
    word: 'suite',
    zh: '套房；套件',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/swiːt/',
    ipaUk: '/swiːt/',
    syllablesUs: [
      syl('suite', 'primary', [tk('s', 's', 's'), tk('w', 'w', 'u'), tk('i:', 'iː', 'i'), tk('t', 't', 'te')]),
    ],
    tipZh: '酒店/软件高频词：读音和 sweet（甜的）/swiːt/ 完全一模一样！千万不要读成西装 suit /suːt/。',
  },
  {
    word: 'often',
    zh: '经常；常常',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/ˈɔːf.ən/',
    ipaUk: '/ˈɒf.ən/',
    syllablesUs: [
      syl('of', 'primary', [tk('O:', 'ɔː', 'o'), tk('f', 'f', 'f')]),
      syl('ten', 'none', [tk('schwa', 'ə', 'e'), tk('n', 'n', 'n')]),
    ],
    syllablesUk: [
      syl('of', 'primary', [tk('Q', 'ɒ', 'o'), tk('f', 'f', 'f')]),
      syl('ten', 'none', [tk('schwa', 'ə', 'e'), tk('n', 'n', 'n')]),
    ],
    tipZh: '经典自然读法中 t 不发音，直接读 /ˈɔːf.ən/（英 /ˈɒf.ən/）；部分母语者也会轻读出 t，两者皆可但无 t 更地道。',
  },
  {
    word: 'determine',
    zh: '决定；确定',
    category: 'tricky',
    level: '易错精讲',
    ipaUs: '/dɪˈtɜːr.mɪn/',
    ipaUk: '/dɪˈtɜː.mɪn/',
    syllablesUs: [
      syl('de', 'none', [tk('d', 'd', 'd'), tk('I', 'ɪ', 'e')]),
      syl('ter', 'primary', [tk('t', 't', 't'), tk('3:', 'ɜːr', 'er')]),
      syl('mine', 'none', [tk('m', 'm', 'm'), tk('I', 'ɪ', 'i'), tk('n', 'n', 'ne')]),
    ],
    syllablesUk: [
      syl('de', 'none', [tk('d', 'd', 'd'), tk('I', 'ɪ', 'e')]),
      syl('ter', 'primary', [tk('t', 't', 't'), tk('3:', 'ɜː', 'er')]),
      syl('mine', 'none', [tk('m', 'm', 'm'), tk('I', 'ɪ', 'i'), tk('n', 'n', 'ne')]),
    ],
    tipZh: '词尾 -mine 弱读成短音 /mɪn/，千万不要按“我的 mine”读成 /maɪn/！',
  },

  // ==================== 4. 出行与饮食高频词（11 词） ====================
  {
    word: 'airport',
    zh: '机场',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/ˈer.pɔːrt/',
    ipaUk: '/ˈeə.pɔːt/',
    syllablesUs: [
      syl('air', 'primary', [tk('e@', 'er', 'air')]),
      syl('port', 'secondary', [tk('p', 'p', 'p'), tk('O:', 'ɔː', 'o'), tk('r', 'r', 'r'), tk('t', 't', 't')]),
    ],
    syllablesUk: [
      syl('air', 'primary', [tk('e@', 'eə', 'air')]),
      syl('port', 'secondary', [tk('p', 'p', 'p'), tk('O:', 'ɔː', 'or'), tk('t', 't', 't')]),
    ],
    tipZh: '复合名词重音一般在第一词 air 上；美音两个音节都带清晰卷舌，英音两个 r 均不卷舌。',
  },
  {
    word: 'hotel',
    zh: '酒店；旅馆',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/hoʊˈtel/',
    ipaUk: '/həʊˈtel/',
    syllablesUs: [
      syl('ho', 'none', [tk('h', 'h', 'h'), tk('@U', 'oʊ', 'o')]),
      syl('tel', 'primary', [tk('t', 't', 't'), tk('e', 'e', 'e'), tk('l', 'l', 'l')]),
    ],
    syllablesUk: [
      syl('ho', 'none', [tk('h', 'h', 'h'), tk('@U', 'əʊ', 'o')]),
      syl('tel', 'primary', [tk('t', 't', 't'), tk('e', 'e', 'e'), tk('l', 'l', 'l')]),
    ],
    tipZh: '注意重音在第二音节 /ˈtel/（ho-TEL），不是在第一音节！',
  },
  {
    word: 'ticket',
    zh: '票；入场券',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/ˈtɪk.ɪt/',
    ipaUk: '/ˈtɪk.ɪt/',
    syllablesUs: [
      syl('tick', 'primary', [tk('t', 't', 't'), tk('I', 'ɪ', 'i'), tk('k', 'k', 'ck')]),
      syl('et', 'none', [tk('I', 'ɪ', 'e'), tk('t', 't', 't')]),
    ],
    tipZh: '两个元音都是短促放松的 /ɪ/，ck 组合永远只发一个 /k/。',
  },
  {
    word: 'restaurant',
    zh: '餐厅；饭店',
    category: 'travel',
    level: '四六级',
    ipaUs: '/ˈres.tər.ɑːnt/',
    ipaUk: '/ˈres.trɒnt/',
    syllablesUs: [
      syl('res', 'primary', [tk('r', 'r', 'r'), tk('e', 'e', 'e'), tk('s', 's', 's')]),
      syl('tau', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'au'), tk('r', 'r', 'r')]),
      syl('rant', 'none', [tk('a:', 'ɑː', 'a'), tk('n', 'n', 'n'), tk('t', 't', 't')]),
    ],
    syllablesUk: [
      syl('res', 'primary', [tk('r', 'r', 'r'), tk('e', 'e', 'e'), tk('s', 's', 's')]),
      syl('trant', 'none', [tk('tr', 'tr', 'tr'), tk('Q', 'ɒ', 'a'), tk('n', 'n', 'n'), tk('t', 't', 't')]),
    ],
    tipZh: '自然口语常省掉中间 au，英音直接缩为两音节 /ˈres.trɒnt/，美音 /ˈres.trɑːnt/。',
  },
  {
    word: 'breakfast',
    zh: '早餐',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/ˈbrek.fəst/',
    ipaUk: '/ˈbrek.fəst/',
    syllablesUs: [
      syl('break', 'primary', [tk('b', 'b', 'b'), tk('r', 'r', 'r'), tk('e', 'e', 'ea'), tk('k', 'k', 'k')]),
      syl('fast', 'none', [tk('f', 'f', 'f'), tk('schwa', 'ə', 'a'), tk('s', 's', 's'), tk('t', 't', 't')]),
    ],
    tipZh: '千万别拆开读成 “break /breɪk/ + fast /fæst/”！合成词元音全部弱化：/brek/ + /fəst/。',
  },
  {
    word: 'journey',
    zh: '旅程；旅行',
    category: 'travel',
    level: '四六级',
    ipaUs: '/ˈdʒɜːr.ni/',
    ipaUk: '/ˈdʒɜː.ni/',
    syllablesUs: [
      syl('jour', 'primary', [tk('dZ', 'dʒ', 'j'), tk('3:', 'ɜːr', 'our')]),
      syl('ney', 'none', [tk('n', 'n', 'n'), tk('i:', 'i', 'ey')]),
    ],
    syllablesUk: [
      syl('jour', 'primary', [tk('dZ', 'dʒ', 'j'), tk('3:', 'ɜː', 'our')]),
      syl('ney', 'none', [tk('n', 'n', 'n'), tk('i:', 'i', 'ey')]),
    ],
    tipZh: 'our 在此发长卷舌/中元音 /ɜːr/（与 journal 相同），j 发浊破擦音 /dʒ/。',
  },
  {
    word: 'passport',
    zh: '护照',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/ˈpæs.pɔːrt/',
    ipaUk: '/ˈpɑːs.pɔːt/',
    syllablesUs: [
      syl('pass', 'primary', [tk('p', 'p', 'p'), tk('ae', 'æ', 'a'), tk('s', 's', 'ss')]),
      syl('port', 'secondary', [tk('p', 'p', 'p'), tk('O:', 'ɔː', 'o'), tk('r', 'r', 'r'), tk('t', 't', 't')]),
    ],
    syllablesUk: [
      syl('pass', 'primary', [tk('p', 'p', 'p'), tk('a:', 'ɑː', 'a'), tk('s', 's', 'ss')]),
      syl('port', 'secondary', [tk('p', 'p', 'p'), tk('O:', 'ɔː', 'or'), tk('t', 't', 't')]),
    ],
    tipZh: '经典美英差异（trap-bath 分裂）：字母 a 在美音读 /æ/，在英音读长开音 /ɑː/。',
  },
  {
    word: 'station',
    zh: '车站',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/ˈsteɪ.ʃən/',
    ipaUk: '/ˈsteɪ.ʃən/',
    syllablesUs: [
      syl('sta', 'primary', [tk('s', 's', 's'), tk('t', 't', 't'), tk('eI', 'eɪ', 'a')]),
      syl('tion', 'none', [tk('S', 'ʃ', 't'), tk('schwa', 'ə', 'io'), tk('n', 'n', 'n')]),
    ],
    tipZh: 'st 里的 /t/ 清音浊化听感偏 /d/；-tion 固定读 /ʃən/（与 nation, action 相同）。',
  },
  {
    word: 'window',
    zh: '窗户',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/ˈwɪn.doʊ/',
    ipaUk: '/ˈwɪn.dəʊ/',
    syllablesUs: [
      syl('win', 'primary', [tk('w', 'w', 'w'), tk('I', 'ɪ', 'i'), tk('n', 'n', 'n')]),
      syl('dow', 'none', [tk('d', 'd', 'd'), tk('@U', 'oʊ', 'ow')]),
    ],
    syllablesUk: [
      syl('win', 'primary', [tk('w', 'w', 'w'), tk('I', 'ɪ', 'i'), tk('n', 'n', 'n')]),
      syl('dow', 'none', [tk('d', 'd', 'd'), tk('@U', 'əʊ', 'ow')]),
    ],
    tipZh: '词尾 ow 读双元音 /oʊ/（不是 /aʊ/），开头 /w/ 务必双唇收小圆。',
  },
  {
    word: 'street',
    zh: '街道',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/striːt/',
    ipaUk: '/striːt/',
    syllablesUs: [
      syl('street', 'primary', [tk('s', 's', 's'), tk('tr', 'tr', 'tr'), tk('i:', 'iː', 'ee'), tk('t', 't', 't')]),
    ],
    tipZh: '三辅音连缀 str-：/s/ 紧接 /tr/（浊化听感接近 sdr-），中间不要插入多余的“丝-特-瑞特”。',
  },
  {
    word: 'country',
    zh: '国家；乡村',
    category: 'travel',
    level: '基础高频',
    ipaUs: '/ˈkʌn.tri/',
    ipaUk: '/ˈkʌn.tri/',
    syllablesUs: [
      syl('coun', 'primary', [tk('k', 'k', 'c'), tk('V', 'ʌ', 'ou'), tk('n', 'n', 'n')]),
      syl('try', 'none', [tk('tr', 'tr', 'tr'), tk('i:', 'i', 'y')]),
    ],
    tipZh: 'ou 在此读短元音 /ʌ/（不是 count 里的 /aʊ/！），后半段 tr- 卷舌利落收尾。',
  },

  // ==================== 5. 核心高频动形词（10 词） ====================
  {
    word: 'beautiful',
    zh: '美丽的；出色的',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/ˈbjuː.tɪ.fəl/',
    ipaUk: '/ˈbjuː.tɪ.fəl/',
    syllablesUs: [
      syl('beau', 'primary', [tk('b', 'b', 'b'), tk('j', 'j', 'eau'), tk('u:', 'uː', 'eau')]),
      syl('ti', 'none', [tk('t', 't', 't'), tk('I', 'ɪ', 'i')]),
      syl('ful', 'none', [tk('f', 'f', 'f'), tk('schwa', 'ə', 'u'), tk('l', 'l', 'l')]),
    ],
    tipZh: 'eau 三个元音字母打包发 /juː/，中间 ti 在美音中常闪音弱读，词尾 -ful 轻读 /fəl/。',
  },
  {
    word: 'important',
    zh: '重要的',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/ɪmˈpɔːr.tənt/',
    ipaUk: '/ɪmˈpɔː.tənt/',
    syllablesUs: [
      syl('im', 'none', [tk('I', 'ɪ', 'i'), tk('m', 'm', 'm')]),
      syl('por', 'primary', [tk('p', 'p', 'p'), tk('O:', 'ɔː', 'o'), tk('r', 'r', 'r')]),
      syl('tant', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'a'), tk('n', 'n', 'n'), tk('t', 't', 't')]),
    ],
    syllablesUk: [
      syl('im', 'none', [tk('I', 'ɪ', 'i'), tk('m', 'm', 'm')]),
      syl('por', 'primary', [tk('p', 'p', 'p'), tk('O:', 'ɔː', 'or')]),
      syl('tant', 'none', [tk('t', 't', 't'), tk('schwa', 'ə', 'a'), tk('n', 'n', 'n'), tk('t', 't', 't')]),
    ],
    tipZh: '重音在第二音节 /ˈpɔːr/，美音母语者在 -tant 处常使用喉塞音停顿再发鼻音 /n/。',
  },
  {
    word: 'different',
    zh: '不同的',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/ˈdɪf.rənt/',
    ipaUk: '/ˈdɪf.rənt/',
    syllablesUs: [
      syl('dif', 'primary', [tk('d', 'd', 'd'), tk('I', 'ɪ', 'i'), tk('f', 'f', 'ff')]),
      syl('ferent', 'none', [tk('r', 'r', 'r'), tk('schwa', 'ə', 'e'), tk('n', 'n', 'n'), tk('t', 't', 't')]),
    ],
    tipZh: '地道口语只读 2 音节 /ˈdɪf.rənt/，中间的 fer 缩成紧连的 /rənt/，立刻听起来更流畅！',
  },
  {
    word: 'interesting',
    zh: '有趣的',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/ˈɪn.trə.stɪŋ/',
    ipaUk: '/ˈɪn.trə.stɪŋ/',
    syllablesUs: [
      syl('in', 'primary', [tk('I', 'ɪ', 'i'), tk('n', 'n', 'n')]),
      syl('ter', 'none', [tk('tr', 'tr', 'tr'), tk('schwa', 'ə', 'e')]),
      syl('sting', 'none', [tk('s', 's', 's'), tk('t', 't', 't'), tk('I', 'ɪ', 'i'), tk('N', 'ŋ', 'ng')]),
    ],
    tipZh: '重音在最开头 in-！中间的 e 常省略，读 3 音节 /ˈɪn.trə.stɪŋ/，不要平均重读成 4 拍。',
  },
  {
    word: 'understand',
    zh: '理解；明白',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/ˌʌn.dərˈstænd/',
    ipaUk: '/ˌʌn.dəˈstænd/',
    syllablesUs: [
      syl('un', 'secondary', [tk('V', 'ʌ', 'u'), tk('n', 'n', 'n')]),
      syl('der', 'none', [tk('d', 'd', 'd'), tk('schwa', 'ə', 'e'), tk('r', 'r', 'r')]),
      syl('stand', 'primary', [tk('s', 's', 's'), tk('t', 't', 't'), tk('ae', 'æ', 'a'), tk('n', 'n', 'n'), tk('d', 'd', 'd')]),
    ],
    syllablesUk: [
      syl('un', 'secondary', [tk('V', 'ʌ', 'u'), tk('n', 'n', 'n')]),
      syl('der', 'none', [tk('d', 'd', 'd'), tk('schwa', 'ə', 'er')]),
      syl('stand', 'primary', [tk('s', 's', 's'), tk('t', 't', 't'), tk('ae', 'æ', 'a'), tk('n', 'n', 'n'), tk('d', 'd', 'd')]),
    ],
    tipZh: '主重音在最后 stand（/æ/ 饱满张开），中间 -der- 快速轻过形成明显的英语“强-弱-强”节奏感。',
  },
  {
    word: 'remember',
    zh: '记得；记住',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/rɪˈmem.bər/',
    ipaUk: '/rɪˈmem.bə/',
    syllablesUs: [
      syl('re', 'none', [tk('r', 'r', 'r'), tk('I', 'ɪ', 'e')]),
      syl('mem', 'primary', [tk('m', 'm', 'm'), tk('e', 'e', 'e'), tk('m', 'm', 'm')]),
      syl('ber', 'none', [tk('b', 'b', 'b'), tk('schwa', 'ə', 'e'), tk('r', 'r', 'r')]),
    ],
    syllablesUk: [
      syl('re', 'none', [tk('r', 'r', 'r'), tk('I', 'ɪ', 'e')]),
      syl('mem', 'primary', [tk('m', 'm', 'm'), tk('e', 'e', 'e'), tk('m', 'm', 'm')]),
      syl('ber', 'none', [tk('b', 'b', 'b'), tk('schwa', 'ə', 'er')]),
    ],
    tipZh: '开头 re- 读轻短 /rɪ/（不是长音 /riː/），重音清晰落在中间 /ˈmem/。',
  },
  {
    word: 'believe',
    zh: '相信；认为',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/bɪˈliːv/',
    ipaUk: '/bɪˈliːv/',
    syllablesUs: [
      syl('be', 'none', [tk('b', 'b', 'b'), tk('I', 'ɪ', 'e')]),
      syl('lieve', 'primary', [tk('l', 'l', 'l'), tk('i:', 'iː', 'ie'), tk('v', 'v', 've')]),
    ],
    tipZh: '结尾 /v/ 一定要上门牙轻触下唇且声带持续振动，不要读成清音 /f/（belief 是名词“信念”）。',
  },
  {
    word: 'practice',
    zh: '练习；实践',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/ˈpræk.tɪs/',
    ipaUk: '/ˈpræk.tɪs/',
    syllablesUs: [
      syl('prac', 'primary', [tk('p', 'p', 'p'), tk('r', 'r', 'r'), tk('ae', 'æ', 'a'), tk('k', 'k', 'c')]),
      syl('tice', 'none', [tk('t', 't', 't'), tk('I', 'ɪ', 'i'), tk('s', 's', 'ce')]),
    ],
    tipZh: '重音在前 /ˈpræk/，后半段 -tice 读轻短 /tɪs/（不要读成 /taɪs/）。',
  },
  {
    word: 'listen',
    zh: '倾听；听',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/ˈlɪs.ən/',
    ipaUk: '/ˈlɪs.ən/',
    syllablesUs: [
      syl('lis', 'primary', [tk('l', 'l', 'l'), tk('I', 'ɪ', 'i'), tk('s', 's', 's')]),
      syl('ten', 'none', [tk('schwa', 'ə', 'e'), tk('n', 'n', 'n')]),
    ],
    tipZh: '字母 t 完全静音不发音！与 castle、often 同属 -sten/-stle 静音 t 家族。',
  },
  {
    word: 'speak',
    zh: '说话；讲（语言）',
    category: 'core_verbs',
    level: '基础高频',
    ipaUs: '/spiːk/',
    ipaUk: '/spiːk/',
    syllablesUs: [
      syl('speak', 'primary', [tk('s', 's', 's'), tk('p', 'p', 'p'), tk('i:', 'iː', 'ea'), tk('k', 'k', 'k')]),
    ],
    tipZh: 's 后的清辅音 /p/ 弱送气（听感近似不送气的 /b/），ea 发饱满长元音 /iː/，词尾 /k/ 轻收。',
  },
];

/**
 * 通用 IPA 音标字符串自动拆解器：
 * 把任意单词的国际音标（如 /ˌtekˈnɑː.lə.dʒi/）按最长匹配算法切分成音节与可点击的 48 IPA 音标胶囊，
 * 用于“输入任意单词在线查音标并逐音素拼读”。
 */
const IPA_LONGEST_MATCH_TABLE: Array<[string, string, string]> = [
  // 3 字符组合
  ['ɜːr', '3:', 'ɜːr'],
  ['ɑːr', 'a:', 'ɑːr'],
  ['ɔːr', 'O:', 'ɔːr'],
  // 2 字符长元音 / 双元音 / 破擦音 / 常见词典变体
  ['iː', 'i:', 'iː'],
  ['i:', 'i:', 'iː'],
  ['ɑː', 'a:', 'ɑː'],
  ['ɑ:', 'a:', 'ɑː'],
  ['aː', 'a:', 'ɑː'],
  ['ɔː', 'O:', 'ɔː'],
  ['ɔ:', 'O:', 'ɔː'],
  ['uː', 'u:', 'uː'],
  ['u:', 'u:', 'uː'],
  ['ɜː', '3:', 'ɜː'],
  ['ɜ:', '3:', 'ɜː'],
  ['əː', '3:', 'ɜː'],
  ['eɪ', 'eI', 'eɪ'],
  ['ei', 'eI', 'eɪ'],
  ['aɪ', 'aI', 'aɪ'],
  ['ai', 'aI', 'aɪ'],
  ['ɔɪ', 'OI', 'ɔɪ'],
  ['aʊ', 'aU', 'aʊ'],
  ['au', 'aU', 'aʊ'],
  ['oʊ', '@U', 'oʊ'],
  ['əʊ', '@U', 'əʊ'],
  ['ou', '@U', 'oʊ'],
  ['ɪə', 'I@', 'ɪə'],
  ['ɪr', 'I@', 'ɪr'],
  ['eə', 'e@', 'eə'],
  ['ɛə', 'e@', 'eə'],
  ['er', 'e@', 'er'],
  ['ʊə', 'U@', 'ʊə'],
  ['ʊr', 'U@', 'ʊr'],
  ['tʃ', 'tS', 'tʃ'],
  ['dʒ', 'dZ', 'dʒ'],
  ['ts', 'ts', 'ts'],
  ['dz', 'dz', 'dz'],
  ['tr', 'tr', 'tr'],
  ['dr', 'dr', 'dr'],
  ['ər', 'schwa', 'ər'],
  ['ɝ', '3:', 'ɜːr'],
  ['ɚ', 'schwa', 'ər'],
  // 单字符元音与辅音
  ['ɪ', 'I', 'ɪ'],
  ['i', 'i:', 'i'],
  ['e', 'e', 'e'],
  ['ɛ', 'e', 'ɛ'],
  ['æ', 'ae', 'æ'],
  ['ʌ', 'V', 'ʌ'],
  ['ɒ', 'Q', 'ɒ'],
  ['ɑ', 'a:', 'ɑ'],
  ['ɔ', 'O:', 'ɔ'],
  ['ʊ', 'U', 'ʊ'],
  ['u', 'u:', 'u'],
  ['ə', 'schwa', 'ə'],
  ['ɜ', '3:', 'ɜː'],
  ['p', 'p', 'p'],
  ['t', 't', 't'],
  ['k', 'k', 'k'],
  ['f', 'f', 'f'],
  ['θ', 'T', 'θ'],
  ['s', 's', 's'],
  ['ʃ', 'S', 'ʃ'],
  ['h', 'h', 'h'],
  ['b', 'b', 'b'],
  ['d', 'd', 'd'],
  ['ɡ', 'g', 'ɡ'],
  ['g', 'g', 'ɡ'],
  ['v', 'v', 'v'],
  ['ð', 'D', 'ð'],
  ['z', 'z', 'z'],
  ['ʒ', 'Z', 'ʒ'],
  ['r', 'r', 'r'],
  ['ɹ', 'r', 'r'],
  ['m', 'm', 'm'],
  ['n', 'n', 'n'],
  ['ŋ', 'N', 'ŋ'],
  ['l', 'l', 'l'],
  ['ɫ', 'l', 'l'],
  ['w', 'w', 'w'],
  ['j', 'j', 'j'],
];

export function parseIpaToSyllables(ipaRaw: string, fallbackLabel = ''): WordSyllable[] {
  const cleaned = ipaRaw
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/^\[+|\]+$/g, '')
    .split(/[,;]/)[0]
    .trim();

  if (!cleaned) return [];

  // 按音节分隔符 . 或重音符 ˈ ˌ 切分音节段
  const rawChunks: Array<{ stress: 'primary' | 'secondary' | 'none'; body: string }> = [];
  let curStress: 'primary' | 'secondary' | 'none' = 'none';
  let curBody = '';

  const flush = () => {
    if (curBody.trim()) {
      rawChunks.push({ stress: curStress, body: curBody.trim() });
    }
    curBody = '';
  };

  for (const ch of cleaned) {
    if (ch === '.' || ch === '·' || ch === ' ') {
      flush();
      curStress = 'none';
    } else if (ch === 'ˈ' || ch === "'") {
      flush();
      curStress = 'primary';
    } else if (ch === 'ˌ') {
      flush();
      curStress = 'secondary';
    } else {
      curBody += ch;
    }
  }
  flush();

  const syllables: WordSyllable[] = [];
  for (const chunk of rawChunks) {
    const tokens: PhonemeToken[] = [];
    let pos = 0;
    const s = chunk.body;
    while (pos < s.length) {
      let matched = false;
      for (const [pat, id, disp] of IPA_LONGEST_MATCH_TABLE) {
        if (s.startsWith(pat, pos)) {
          tokens.push({ phonemeId: id, display: disp });
          pos += pat.length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        pos += 1;
      }
    }
    if (tokens.length > 0) {
      syllables.push({
        letters:
          rawChunks.length === 1 && fallbackLabel
            ? fallbackLabel
            : `音节 ${syllables.length + 1}`,
        stress: chunk.stress,
        tokens,
      });
    }
  }

  return syllables;
}
