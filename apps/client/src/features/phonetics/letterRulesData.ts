/**
 * 英语 26 字母 A–Z 与 32 组高频字母组合在单词中的发音规律库（系统自然拼读字典）
 * 解决核心痛点：
 *  1) 26 个字母 A–Z 在单词里一般怎么发音？（开音节/闭音节/非重读弱读/软硬 C·G/多音辅音/静音规则）
 *  2) 常见字母组合一般发什么音？（如 book 中的 oo 为什么读 /ʊ/ 而不是 food 的 /uː/？ea/ou/ow/th/ch/gh/-tion/-ed/-ough 等）
 */

export type SoundFrequency = '最常见' | '高频' | '条件规律' | '少数特例';
export type ComboCategory = 'vowel_team' | 'r_controlled' | 'consonant_digraph' | 'suffix_ending';

export interface RuleExampleWord {
  word: string;
  /** 单词中需要高亮标出的对应字母或字母组合 */
  highlight: string;
  ipaUs: string;
  ipaUk?: string;
  zh: string;
}

export interface PronunciationVariant {
  /** 对应 ipaData.ts 的精确音标 ID（复合音如 /ks/ 为 ['k','s']，不发音为 []） */
  phonemeIds: string[];
  /** 醒目展示的音标符号（如 /ʊ/、/uː/、/ks/、静音不发音） */
  ipaDisplay: string;
  frequency: SoundFrequency;
  /** 触发条件 / 发音规律中文精讲 */
  conditionZh: string;
  /** 可选顺口溜或速记口诀 */
  mnemonicZh?: string;
  examples: RuleExampleWord[];
}

export interface LetterPronunciationRule {
  letter: string;
  lower: string;
  kind: 'vowel' | 'semi_vowel' | 'consonant';
  /** 字母本身名称音标（如 A 读 /eɪ/） */
  letterNameIpa: string;
  /** 字母键帽上显示的简短核心音标概览 */
  quickIpas: string[];
  summaryZh: string;
  variants: PronunciationVariant[];
}

export interface ComboPronunciationRule {
  id: string;
  pattern: string;
  category: ComboCategory;
  quickIpas: string[];
  summaryZh: string;
  variants: PronunciationVariant[];
}

export const COMBO_CATEGORY_META: Record<ComboCategory, { label: string; desc: string }> = {
  vowel_team: { label: '元音字母组合 (12)', desc: 'oo / ea / ou / ow / ee / ai / oa / igh 等一组合多读法' },
  r_controlled: { label: '元音 + R 组合 (6)', desc: 'ar / er / ir / ur / or / ear / air 卷舌与长音规律' },
  consonant_digraph: { label: '辅音组合与静音 (9)', desc: 'th / ch / sh / ph / wh / ng / gh / kn / wr 等核心规律' },
  suffix_ending: { label: '高频词尾与特例 (5)', desc: '-tion / -sion / -ture / -ed / -s / -ough 一眼定音' },
};

const ex = (
  word: string,
  highlight: string,
  ipaUs: string,
  zh: string,
  ipaUk?: string,
): RuleExampleWord => ({ word, highlight, ipaUs, ipaUk, zh });

// ============================================================================
// 一、26 个英文字母 A–Z 在单词中的完整发音规律
// ============================================================================
export const AZ_LETTER_RULES: LetterPronunciationRule[] = [
  {
    letter: 'A',
    lower: 'a',
    kind: 'vowel',
    letterNameIpa: '/eɪ/',
    quickIpas: ['/æ/', '/eɪ/', '/ə/', '/ɔː/'],
    summaryZh: '元音字母 A 在单词中最常见有 5 种读法：闭音节短音 /æ/、开音节本身音 /eɪ/、非重读弱读 /ə/，以及 w/ll/s 旁的特殊读音。',
    variants: [
      {
        phonemeIds: ['ae'],
        ipaDisplay: '/æ/',
        frequency: '最常见',
        conditionZh: '重读闭音节（A 后紧跟辅音结尾，如 -at, -ap, -an, -ag）读大口梅花音 /æ/。',
        examples: [
          ex('cat', 'a', '/kæt/', '猫'),
          ex('apple', 'a', '/ˈæp.əl/', '苹果'),
          ex('map', 'a', '/mæp/', '地图'),
          ex('happy', 'a', '/ˈhæp.i/', '开心'),
        ],
      },
      {
        phonemeIds: ['eI'],
        ipaDisplay: '/eɪ/',
        frequency: '高频',
        conditionZh: '重读开音节（特别是 a_e 结构，词尾 e 静音“魔法 e”）读字母本身音 /eɪ/。',
        examples: [
          ex('cake', 'a', '/keɪk/', '蛋糕'),
          ex('name', 'a', '/neɪm/', '名字'),
          ex('make', 'a', '/meɪk/', '制作'),
          ex('paper', 'a', '/ˈpeɪ.pər/', '纸张', '/ˈpeɪ.pə/'),
        ],
      },
      {
        phonemeIds: ['schwa'],
        ipaDisplay: '/ə/',
        frequency: '高频',
        conditionZh: '位于非重读音节（如词首 a- 或词尾 -a）极常弱读成轻短的中央元音 /ə/。',
        examples: [
          ex('about', 'a', '/əˈbaʊt/', '关于'),
          ex('ago', 'a', '/əˈɡoʊ/', '以前', '/əˈɡəʊ/'),
          ex('banana', 'a', '/bəˈnæn.ə/', '香蕉', '/bəˈnɑː.nə/'),
          ex('China', 'a', '/ˈtʃaɪ.nə/', '中国'),
        ],
      },
      {
        phonemeIds: ['O:'],
        ipaDisplay: '/ɔː/ 或 /ɑː/',
        frequency: '条件规律',
        conditionZh: '在 l/ll 前（如 all, talk, walk）或在 w 后（如 water, watch）常发圆唇 /ɔː/ 或 /ɑː(ɒ)/。',
        examples: [
          ex('ball', 'a', '/bɔːl/', '球'),
          ex('water', 'a', '/ˈwɔː.tər/', '水', '/ˈwɔː.tə/'),
          ex('walk', 'a', '/wɔːk/', '走路'),
          ex('watch', 'a', '/wɑːtʃ/', '手表', '/wɒtʃ/'),
        ],
      },
      {
        phonemeIds: ['a:'],
        ipaDisplay: '/ɑː/ (英) /æ/ (美)',
        frequency: '条件规律',
        conditionZh: '在 ss / st / sk / th / f 前：英音读长开音 /ɑː/，美音大多仍读 /æ/（极少数词如 father 美英皆读 /ɑː/）。',
        examples: [
          ex('father', 'a', '/ˈfɑː.ðər/', '父亲', '/ˈfɑː.ðə/'),
          ex('class', 'a', '/klæs/', '班级', '/klɑːs/'),
          ex('fast', 'a', '/fæst/', '快的', '/fɑːst/'),
          ex('ask', 'a', '/æsk/', '询问', '/ɑːsk/'),
        ],
      },
    ],
  },
  {
    letter: 'B',
    lower: 'b',
    kind: 'consonant',
    letterNameIpa: '/biː/',
    quickIpas: ['/b/', '静音'],
    summaryZh: '辅音字母 B 绝大多数情况下稳定发双唇浊爆破音 /b/；仅在词尾 -mb 或 -bt 中静音不发音。',
    variants: [
      {
        phonemeIds: ['b'],
        ipaDisplay: '/b/',
        frequency: '最常见',
        conditionZh: '常规位置（词首、词中、词尾）双唇紧闭后振动声带爆破。',
        examples: [
          ex('book', 'b', '/bʊk/', '书'),
          ex('bag', 'b', '/bæɡ/', '包'),
          ex('table', 'b', '/ˈteɪ.bəl/', '桌子'),
          ex('job', 'b', '/dʒɑːb/', '工作', '/dʒɒb/'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (不发音)',
        frequency: '条件规律',
        conditionZh: '词尾 -mb（b 在 m 后）以及少数 -bt 词中，字母 b 完全不发音。',
        mnemonicZh: '记住 climb / thumb / doubt / debt 这几个高频静音 b！',
        examples: [
          ex('climb', 'b', '/klaɪm/', '攀爬'),
          ex('thumb', 'b', '/θʌm/', '大拇指'),
          ex('doubt', 'b', '/daʊt/', '怀疑'),
          ex('debt', 'b', '/det/', '债务'),
        ],
      },
    ],
  },
  {
    letter: 'C',
    lower: 'c',
    kind: 'consonant',
    letterNameIpa: '/siː/',
    quickIpas: ['/k/', '/s/'],
    summaryZh: 'C 是典型“双面辅音”：遵循极稳定的「软 C / 硬 C」法则——遇 e, i, y 发 /s/，其余情况发 /k/。',
    variants: [
      {
        phonemeIds: ['k'],
        ipaDisplay: '/k/ (硬 C)',
        frequency: '最常见',
        conditionZh: '在 a, o, u、辅音前或词尾时，稳定读清爆破音 /k/。',
        examples: [
          ex('cat', 'c', '/kæt/', '猫'),
          ex('cup', 'c', '/kʌp/', '杯子'),
          ex('cold', 'c', '/koʊld/', '冷的', '/kəʊld/'),
          ex('music', 'c', '/ˈmjuː.zɪk/', '音乐'),
        ],
      },
      {
        phonemeIds: ['s'],
        ipaDisplay: '/s/ (软 C)',
        frequency: '条件规律',
        conditionZh: '字母 C 后面紧跟 e、i 或 y 时，几乎必读 /s/（如 city, face, cycle）。',
        mnemonicZh: '口诀：C 见 e / i / y 就变温柔发 /s/！',
        examples: [
          ex('city', 'c', '/ˈsɪt.i/', '城市'),
          ex('face', 'c', '/feɪs/', '脸'),
          ex('nice', 'c', '/naɪs/', '美好的'),
          ex('bicycle', 'c', '/ˈbaɪ.sɪ.kəl/', '自行车'),
        ],
      },
      {
        phonemeIds: ['S'],
        ipaDisplay: '/ʃ/',
        frequency: '少数特例',
        conditionZh: '在 -cial / -cious / -cean 等后缀组合中常腭化发 /ʃ/。',
        examples: [
          ex('special', 'c', '/ˈspeʃ.əl/', '特别的'),
          ex('ocean', 'c', '/ˈoʊ.ʃən/', '海洋', '/ˈəʊ.ʃən/'),
          ex('social', 'c', '/ˈsoʊ.ʃəl/', '社交的', '/ˈsəʊ.ʃəl/'),
          ex('delicious', 'c', '/dɪˈlɪʃ.əs/', '美味的'),
        ],
      },
    ],
  },
  {
    letter: 'D',
    lower: 'd',
    kind: 'consonant',
    letterNameIpa: '/diː/',
    quickIpas: ['/d/', '/dʒ/'],
    summaryZh: '字母 D 通常读浊爆破音 /d/；在 -du- 组合中常变为 /dʒ/，在极少数词（如 Wednesday, handsome）中静音。',
    variants: [
      {
        phonemeIds: ['d'],
        ipaDisplay: '/d/',
        frequency: '最常见',
        conditionZh: '绝大多数位置舌尖抵上齿龈浊音爆破发 /d/。',
        examples: [
          ex('dog', 'd', '/dɔːɡ/', '狗', '/dɒɡ/'),
          ex('day', 'd', '/deɪ/', '一天'),
          ex('red', 'd', '/red/', '红色'),
          ex('desk', 'd', '/desk/', '书桌'),
        ],
      },
      {
        phonemeIds: ['dZ'],
        ipaDisplay: '/dʒ/',
        frequency: '条件规律',
        conditionZh: '在字母 u（带 /j/ 音）前常同化读 /dʒ/（如 education, schedule, graduate）。',
        examples: [
          ex('education', 'd', '/ˌedʒ.əˈkeɪ.ʃən/', '教育'),
          ex('schedule', 'd', '/ˈskedʒ.uːl/', '日程', '/ˈʃedʒ.uːl/'),
          ex('graduate', 'd', '/ˈɡrædʒ.u.ət/', '毕业生'),
          ex('soldier', 'd', '/ˈsoʊl.dʒər/', '士兵', '/ˈsəʊl.dʒə/'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (不发音)',
        frequency: '少数特例',
        conditionZh: '在辅音夹击的极少数常见词中 d 省略不读。',
        examples: [
          ex('Wednesday', 'd', '/ˈwenz.deɪ/', '星期三'),
          ex('handsome', 'd', '/ˈhæn.səm/', '英俊的'),
          ex('sandwich', 'd', '/ˈsæn.wɪtʃ/', '三明治'),
        ],
      },
    ],
  },
  {
    letter: 'E',
    lower: 'e',
    kind: 'vowel',
    letterNameIpa: '/iː/',
    quickIpas: ['/e/', '/iː/', '/ə/', '词尾静音'],
    summaryZh: '元音字母 E 的 4 大角色：闭音节读 /e/、开音节读 /iː/、非重读弱读 /ɪ/ 或 /ə/，以及词尾“魔法 e”不发音。',
    variants: [
      {
        phonemeIds: ['e'],
        ipaDisplay: '/e/',
        frequency: '最常见',
        conditionZh: '重读闭音节（e 后跟辅音，如 bed, pen, red, ten）发干脆的短音 /e/。',
        examples: [
          ex('bed', 'e', '/bed/', '床'),
          ex('pen', 'e', '/pen/', '钢笔'),
          ex('desk', 'e', '/desk/', '书桌'),
          ex('seven', 'e', '/ˈsev.ən/', '七'),
        ],
      },
      {
        phonemeIds: ['i:'],
        ipaDisplay: '/iː/',
        frequency: '高频',
        conditionZh: '重读开音节（词尾无辅音阻挡，或 e_e 结构）读字母本身长音 /iː/。',
        examples: [
          ex('he', 'e', '/hiː/', '他'),
          ex('she', 'e', '/ʃiː/', '她'),
          ex('these', 'e', '/ðiːz/', '这些'),
          ex('even', 'e', '/ˈiː.vən/', '甚至'),
        ],
      },
      {
        phonemeIds: ['I'],
        ipaDisplay: '/ɪ/ 或 /ə/',
        frequency: '高频',
        conditionZh: '非重读前缀（re-, be-, de-）常读短音 /ɪ/，词中/词尾非重读常弱化为 /ə/。',
        examples: [
          ex('begin', 'e', '/bɪˈɡɪn/', '开始'),
          ex('decide', 'e', '/dɪˈsaɪd/', '决定'),
          ex('open', 'e', '/ˈoʊ.pən/', '打开', '/ˈəʊ.pən/'),
          ex('student', 'e', '/ˈstuː.dənt/', '学生', '/ˈstjuː.dənt/'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '词尾静音 (魔法 E)',
        frequency: '条件规律',
        conditionZh: '单词末尾的单个 e 通常不发音，它的作用是让前面那个元音发“字母本身音”（如 cap → cape）。',
        examples: [
          ex('cake', 'e', '/keɪk/', '蛋糕'),
          ex('like', 'e', '/laɪk/', '喜欢'),
          ex('home', 'e', '/hoʊm/', '家', '/həʊm/'),
          ex('use', 'e', '/juːz/', '使用'),
        ],
      },
    ],
  },
  {
    letter: 'F',
    lower: 'f',
    kind: 'consonant',
    letterNameIpa: '/ef/',
    quickIpas: ['/f/', '/v/'],
    summaryZh: 'F 是发音最守规矩的字母之一：99.9% 发清唇齿音 /f/；唯一常见例外是介词 of 读浊音 /v/。',
    variants: [
      {
        phonemeIds: ['f'],
        ipaDisplay: '/f/',
        frequency: '最常见',
        conditionZh: '上门牙轻触下唇送清气流（声带不振），几乎无例外。',
        examples: [
          ex('fish', 'f', '/fɪʃ/', '鱼'),
          ex('five', 'f', '/faɪv/', '五'),
          ex('coffee', 'ff', '/ˈkɔː.fi/', '咖啡', '/ˈkɒf.i/'),
          ex('leaf', 'f', '/liːf/', '树叶'),
        ],
      },
      {
        phonemeIds: ['v'],
        ipaDisplay: '/v/',
        frequency: '少数特例',
        conditionZh: '英语高频词中仅介词 of 读 /ʌv/ 或弱读 /əv/（对比 off 读 /ɔːf/）。',
        examples: [ex('of', 'f', '/əv/', '……的')],
      },
    ],
  },
  {
    letter: 'G',
    lower: 'g',
    kind: 'consonant',
    letterNameIpa: '/dʒiː/',
    quickIpas: ['/ɡ/', '/dʒ/'],
    summaryZh: '与 C 类似，G 也有「硬 G /ɡ/」与「软 G /dʒ/」两种主力读音（软 G 多见于 e/i/y 前，但 get/give/girl 例外读硬 G）。',
    variants: [
      {
        phonemeIds: ['g'],
        ipaDisplay: '/ɡ/ (硬 G)',
        frequency: '最常见',
        conditionZh: '在 a, o, u、辅音前或词尾发浊音 /ɡ/；另有一批古英语常用词在 e/i 前也坚持读 /ɡ/（get, give, girl, begin）。',
        examples: [
          ex('go', 'g', '/ɡoʊ/', '去', '/ɡəʊ/'),
          ex('big', 'g', '/bɪɡ/', '大的'),
          ex('game', 'g', '/ɡeɪm/', '游戏'),
          ex('girl', 'g', '/ɡɜːrl/', '女孩', '/ɡɜːl/'),
        ],
      },
      {
        phonemeIds: ['dZ'],
        ipaDisplay: '/dʒ/ (软 G)',
        frequency: '条件规律',
        conditionZh: '在 e, i, y 前（尤其词尾 -ge / -dge 及拉丁法语词源）常读浊破擦音 /dʒ/。',
        examples: [
          ex('page', 'g', '/peɪdʒ/', '页面'),
          ex('orange', 'g', '/ˈɔːr.ɪndʒ/', '橙子', '/ˈɒr.ɪndʒ/'),
          ex('gym', 'g', '/dʒɪm/', '健身房'),
          ex('giant', 'g', '/ˈdʒaɪ.ənt/', '巨人'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (gn 组合)',
        frequency: '少数特例',
        conditionZh: '在词尾 -gn 或词首 gn- 中，g 静音只读 n。',
        examples: [
          ex('sign', 'g', '/saɪn/', '标志；签名'),
          ex('design', 'g', '/dɪˈzaɪn/', '设计'),
          ex('foreign', 'g', '/ˈfɔːr.ən/', '外国的', '/ˈfɒr.ən/'),
        ],
      },
    ],
  },
  {
    letter: 'H',
    lower: 'h',
    kind: 'consonant',
    letterNameIpa: '/eɪtʃ/',
    quickIpas: ['/h/', '静音'],
    summaryZh: 'H 通常在元音前轻呼气发 /h/；但在 hour, honest, honor 等法语借词及部分词中静音不读。',
    variants: [
      {
        phonemeIds: ['h'],
        ipaDisplay: '/h/',
        frequency: '最常见',
        conditionZh: '位于元音前，声门放松轻轻哈气（不要像汉语“喝”那样摩擦喉咙）。',
        examples: [
          ex('hat', 'h', '/hæt/', '帽子'),
          ex('hello', 'h', '/həˈloʊ/', '你好', '/həˈləʊ/'),
          ex('home', 'h', '/hoʊm/', '家', '/həʊm/'),
          ex('behind', 'h', '/bɪˈhaɪnd/', '在……后面'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (不发音)',
        frequency: '少数特例',
        conditionZh: '4 个必背静音 H 词族：hour / honest / honor / heir（因此前面用冠词 an 而不是 a！）。',
        mnemonicZh: '记住：an hour, an honest boy！',
        examples: [
          ex('hour', 'h', '/aʊər/', '小时', '/aʊə/'),
          ex('honest', 'h', '/ˈɑː.nɪst/', '诚实的', '/ˈɒn.ɪst/'),
          ex('honor', 'h', '/ˈɑː.nər/', '荣誉', '/ˈɒn.ə/'),
          ex('vehicle', 'h', '/ˈviː.ə.kəl/', '车辆'),
        ],
      },
    ],
  },
  {
    letter: 'I',
    lower: 'i',
    kind: 'vowel',
    letterNameIpa: '/aɪ/',
    quickIpas: ['/ɪ/', '/aɪ/', '/iː/'],
    summaryZh: '元音字母 I 的主力读音是短音 /ɪ/ 与本身音 /aɪ/；在法语/外来词（如 police, machine）中会发长音 /iː/。',
    variants: [
      {
        phonemeIds: ['I'],
        ipaDisplay: '/ɪ/',
        frequency: '最常见',
        conditionZh: '重读闭音节（sit, big, fish, milk）及多数非重读音节发短促放松的 /ɪ/。',
        examples: [
          ex('sit', 'i', '/sɪt/', '坐'),
          ex('big', 'i', '/bɪɡ/', '大的'),
          ex('milk', 'i', '/mɪlk/', '牛奶'),
          ex('English', 'i', '/ˈɪŋ.ɡlɪʃ/', '英语'),
        ],
      },
      {
        phonemeIds: ['aI'],
        ipaDisplay: '/aɪ/',
        frequency: '高频',
        conditionZh: '开音节（i_e 结构如 time, like）或在 -nd / -ld / -gh 前（find, child, high）发本身音 /aɪ/。',
        examples: [
          ex('time', 'i', '/taɪm/', '时间'),
          ex('bike', 'i', '/baɪk/', '自行车'),
          ex('find', 'i', '/faɪnd/', '找到'),
          ex('child', 'i', '/tʃaɪld/', '孩子'),
        ],
      },
      {
        phonemeIds: ['i:'],
        ipaDisplay: '/iː/',
        frequency: '少数特例',
        conditionZh: '法语/意大利语词源的高频词里字母 i 发长元音 /iː/。',
        examples: [
          ex('police', 'i', '/pəˈliːs/', '警察'),
          ex('machine', 'i', '/məˈʃiːn/', '机器'),
          ex('pizza', 'i', '/ˈpiːt.sə/', '披萨'),
          ex('magazine', 'i', '/ˌmæɡ.əˈziːn/', '杂志'),
        ],
      },
    ],
  },
  {
    letter: 'J',
    lower: 'j',
    kind: 'consonant',
    letterNameIpa: '/dʒeɪ/',
    quickIpas: ['/dʒ/'],
    summaryZh: 'J 是发音最专一的辅音之一：在原生英语词中 100% 稳定发浊破擦音 /dʒ/。',
    variants: [
      {
        phonemeIds: ['dZ'],
        ipaDisplay: '/dʒ/',
        frequency: '最常见',
        conditionZh: '双唇略撅、舌尖抵上齿龈后部浊音破擦（注意不要发成汉语平舌“鸡”）。',
        examples: [
          ex('job', 'j', '/dʒɑːb/', '工作', '/dʒɒb/'),
          ex('jump', 'j', '/dʒʌmp/', '跳跃'),
          ex('juice', 'j', '/dʒuːs/', '果汁'),
          ex('enjoy', 'j', '/ɪnˈdʒɔɪ/', '享受'),
        ],
      },
    ],
  },
  {
    letter: 'K',
    lower: 'k',
    kind: 'consonant',
    letterNameIpa: '/keɪ/',
    quickIpas: ['/k/', 'kn静音'],
    summaryZh: 'K 常规发清爆破音 /k/；位于词首 kn- 组合（n 前）时永远静音不发音。',
    variants: [
      {
        phonemeIds: ['k'],
        ipaDisplay: '/k/',
        frequency: '最常见',
        conditionZh: '舌后抬抵软腭送清气爆破；紧跟 s 后（如 sky）听感轻浊化接近不送气 g。',
        examples: [
          ex('key', 'k', '/kiː/', '钥匙'),
          ex('book', 'k', '/bʊk/', '书'),
          ex('make', 'k', '/meɪk/', '制作'),
          ex('sky', 'k', '/skaɪ/', '天空'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (词首 kn-)',
        frequency: '条件规律',
        conditionZh: '单词开头出现 kn- 时，k 100% 静音，直接从 /n/ 开始读！',
        examples: [
          ex('know', 'k', '/noʊ/', '知道', '/nəʊ/'),
          ex('knife', 'k', '/naɪf/', '小刀'),
          ex('knee', 'k', '/niː/', '膝盖'),
          ex('knock', 'k', '/nɑːk/', '敲门', '/nɒk/'),
        ],
      },
    ],
  },
  {
    letter: 'L',
    lower: 'l',
    kind: 'consonant',
    letterNameIpa: '/el/',
    quickIpas: ['/l/ 清晰', '/l/ 暗L', '静音'],
    summaryZh: 'L 在元音前是清晰 L（“乐”），在词尾或辅音前是“暗 L”（舌尖顶上齿龈、舌后微抬），在 walk/half/calm 中静音。',
    variants: [
      {
        phonemeIds: ['l'],
        ipaDisplay: '/l/ (清晰 L · 元音前)',
        frequency: '最常见',
        conditionZh: '位于元音前面（light, love, look），舌尖轻弹上齿龈，干净利落。',
        examples: [
          ex('light', 'l', '/laɪt/', '光线'),
          ex('love', 'l', '/lʌv/', '爱'),
          ex('hello', 'll', '/həˈloʊ/', '你好', '/həˈləʊ/'),
          ex('lake', 'l', '/leɪk/', '湖泊'),
        ],
      },
      {
        phonemeIds: ['l'],
        ipaDisplay: '/l/ (暗 L · 词尾/辅音前)',
        frequency: '高频',
        conditionZh: '位于词尾或辅音前（ball, milk, school），舌尖仍要抵住上齿龈，听感带一点厚重的“欧/尔”共鸣，切勿吞掉！',
        examples: [
          ex('ball', 'll', '/bɔːl/', '球'),
          ex('milk', 'l', '/mɪlk/', '牛奶'),
          ex('school', 'l', '/skuːl/', '学校'),
          ex('world', 'l', '/wɜːrld/', '世界', '/wɜːld/'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (不发音)',
        frequency: '条件规律',
        conditionZh: '在 -alk / -alf / -alm 及 could/should/would/salmon 中 l 不发音。',
        examples: [
          ex('walk', 'l', '/wɔːk/', '走路'),
          ex('talk', 'l', '/tɔːk/', '交谈'),
          ex('half', 'l', '/hæf/', '一半', '/hɑːf/'),
          ex('calm', 'l', '/kɑːm/', '冷静的'),
        ],
      },
    ],
  },
  {
    letter: 'M',
    lower: 'm',
    kind: 'consonant',
    letterNameIpa: '/em/',
    quickIpas: ['/m/'],
    summaryZh: 'M 发音非常稳定：双唇紧闭从鼻腔共鸣出声 /m/，特别注意词尾 M（如 time, name）最后嘴唇一定要闭严！',
    variants: [
      {
        phonemeIds: ['m'],
        ipaDisplay: '/m/',
        frequency: '最常见',
        conditionZh: '词首、词中、词尾统一发双唇鼻音 /m/，词尾绝不能偷懒张嘴读成 /n/。',
        examples: [
          ex('moon', 'm', '/muːn/', '月亮'),
          ex('time', 'm', '/taɪm/', '时间'),
          ex('name', 'm', '/neɪm/', '名字'),
          ex('summer', 'mm', '/ˈsʌm.ər/', '夏天', '/ˈsʌm.ə/'),
        ],
      },
    ],
  },
  {
    letter: 'N',
    lower: 'n',
    kind: 'consonant',
    letterNameIpa: '/en/',
    quickIpas: ['/n/', '/ŋ/'],
    summaryZh: 'N 常规读前鼻音 /n/；当它紧挨在 k / g / c(/k/) 前面时，会自动同化成后鼻音 /ŋ/！',
    variants: [
      {
        phonemeIds: ['n'],
        ipaDisplay: '/n/',
        frequency: '最常见',
        conditionZh: '常规位置舌尖抵上齿龈发清晰前鼻音 /n/（注意和词尾 /m/ 闭唇区分）。',
        examples: [
          ex('name', 'n', '/neɪm/', '名字'),
          ex('sun', 'n', '/sʌn/', '太阳'),
          ex('pen', 'n', '/pen/', '钢笔'),
          ex('nine', 'n', '/naɪn/', '九'),
        ],
      },
      {
        phonemeIds: ['N'],
        ipaDisplay: '/ŋ/',
        frequency: '条件规律',
        conditionZh: '字母 n 在 k 或硬 g 之前（如 nk, ng, nc）受舌后音同化，读后鼻音 /ŋ/。',
        examples: [
          ex('think', 'n', '/θɪŋk/', '思考'),
          ex('bank', 'n', '/bæŋk/', '银行'),
          ex('English', 'n', '/ˈɪŋ.ɡlɪʃ/', '英语'),
          ex('uncle', 'n', '/ˈʌŋ.kəl/', '叔叔'),
        ],
      },
    ],
  },
  {
    letter: 'O',
    lower: 'o',
    kind: 'vowel',
    letterNameIpa: '/oʊ/',
    quickIpas: ['/ɑː(ɒ)/', '/oʊ/', '/ʌ/', '/ə/'],
    summaryZh: '元音字母 O 常见 4 大读音：闭音节 /ɑː(美) ɒ(英)/、开音节 /oʊ(美) əʊ(英)/、在 m/n/v/th 前常发 /ʌ/（如 love, mother）、非重读弱读 /ə/。',
    variants: [
      {
        phonemeIds: ['Q'],
        ipaDisplay: '/ɑː/ (美) /ɒ/ (英)',
        frequency: '最常见',
        conditionZh: '重读闭音节（hot, box, dog, stop）：英音圆唇短 /ɒ/，美音大口放松 /ɑː/。',
        examples: [
          ex('hot', 'o', '/hɑːt/', '热的', '/hɒt/'),
          ex('box', 'o', '/bɑːks/', '盒子', '/bɒks/'),
          ex('stop', 'o', '/stɑːp/', '停止', '/stɒp/'),
          ex('coffee', 'o', '/ˈkɔː.fi/', '咖啡', '/ˈkɒf.i/'),
        ],
      },
      {
        phonemeIds: ['@U'],
        ipaDisplay: '/oʊ/ (美) /əʊ/ (英)',
        frequency: '高频',
        conditionZh: '开音节（go, no, home, note）或在 -ld / -st 前（old, cold, most）发字母本身音。',
        examples: [
          ex('go', 'o', '/ɡoʊ/', '去', '/ɡəʊ/'),
          ex('home', 'o', '/hoʊm/', '家', '/həʊm/'),
          ex('open', 'o', '/ˈoʊ.pən/', '打开', '/ˈəʊ.pən/'),
          ex('cold', 'o', '/koʊld/', '冷的', '/kəʊld/'),
        ],
      },
      {
        phonemeIds: ['V'],
        ipaDisplay: '/ʌ/',
        frequency: '条件规律',
        conditionZh: '高频特例规律：字母 o 在 m, n, v, th 前极常发短音 /ʌ/（love, come, son, mother, Monday）。',
        mnemonicZh: '口诀：妈妈周一来爱儿子（mother, Monday, come, love, son）全发 /ʌ/！',
        examples: [
          ex('love', 'o', '/lʌv/', '爱'),
          ex('come', 'o', '/kʌm/', '来'),
          ex('mother', 'o', '/ˈmʌð.ər/', '母亲', '/ˈmʌð.ə/'),
          ex('money', 'o', '/ˈmʌn.i/', '钱'),
        ],
      },
      {
        phonemeIds: ['schwa'],
        ipaDisplay: '/ə/',
        frequency: '高频',
        conditionZh: '非重读音节中（特别是 com-, con-, -on, -or）极常弱读成 /ə/。',
        examples: [
          ex('today', 'o', '/təˈdeɪ/', '今天'),
          ex('computer', 'o', '/kəmˈpjuː.tər/', '电脑', '/kəmˈpjuː.tə/'),
          ex('lesson', 'o', '/ˈles.ən/', '课程'),
          ex('doctor', 'o', '/ˈdɑːk.tər/', '医生', '/ˈdɒk.tə/'),
        ],
      },
      {
        phonemeIds: ['u:'],
        ipaDisplay: '/uː/',
        frequency: '少数特例',
        conditionZh: '极少数高频核心词中单个 o 读长音 /uː/（do, to, who, move, prove）。',
        examples: [
          ex('do', 'o', '/duː/', '做'),
          ex('who', 'o', '/huː/', '谁'),
          ex('move', 'o', '/muːv/', '移动'),
          ex('movie', 'o', '/ˈmuː.vi/', '电影'),
        ],
      },
    ],
  },
  {
    letter: 'P',
    lower: 'p',
    kind: 'consonant',
    letterNameIpa: '/piː/',
    quickIpas: ['/p/', '静音'],
    summaryZh: 'P 通常读双唇清爆破音 /p/（在 s 后轻浊化）；与 h 组成 ph 读 /f/；在 psychology / receipt 中静音。',
    variants: [
      {
        phonemeIds: ['p'],
        ipaDisplay: '/p/',
        frequency: '最常见',
        conditionZh: '常规位置双唇闭紧送清气爆破；在 s 后（speak, sport）不强烈送气，听感偏 /b/。',
        examples: [
          ex('pen', 'p', '/pen/', '钢笔'),
          ex('apple', 'pp', '/ˈæp.əl/', '苹果'),
          ex('map', 'p', '/mæp/', '地图'),
          ex('speak', 'p', '/spiːk/', '说话'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (不发音)',
        frequency: '少数特例',
        conditionZh: '希腊词源词首 ps-/pn- 及高频词 receipt / cupboard 中 p 静音。',
        examples: [
          ex('receipt', 'p', '/rɪˈsiːt/', '收据'),
          ex('psychology', 'p', '/saɪˈkɑː.lə.dʒi/', '心理学', '/saɪˈkɒl.ə.dʒi/'),
          ex('cupboard', 'p', '/ˈkʌb.ərd/', '橱柜', '/ˈkʌb.əd/'),
        ],
      },
    ],
  },
  {
    letter: 'Q',
    lower: 'q',
    kind: 'consonant',
    letterNameIpa: '/kjuː/',
    quickIpas: ['/kw/', '/k/'],
    summaryZh: 'Q 在英语中几乎永远和 u 绑定出现（qu），读作复合音 /kw/；少数法语词尾 -que 读 /k/。',
    variants: [
      {
        phonemeIds: ['k', 'w'],
        ipaDisplay: '/kw/ (qu 组合)',
        frequency: '最常见',
        conditionZh: '绝大多数 qu 组合读 /k/ 紧接圆唇 /w/（如 queen, quick, question）。',
        examples: [
          ex('queen', 'qu', '/kwiːn/', '女王'),
          ex('quick', 'qu', '/kwɪk/', '快的'),
          ex('question', 'qu', '/ˈkwes.tʃən/', '问题'),
          ex('quiet', 'qu', '/ˈkwaɪ.ət/', '安静的'),
        ],
      },
      {
        phonemeIds: ['k'],
        ipaDisplay: '/k/',
        frequency: '少数特例',
        conditionZh: '词尾 -que（法语借词）或少数词中 qu 仅发 /k/。',
        examples: [
          ex('unique', 'qu', '/juːˈniːk/', '独特的'),
          ex('technique', 'qu', '/tekˈniːk/', '技巧'),
          ex('queue', 'qu', '/kjuː/', '排队'),
        ],
      },
    ],
  },
  {
    letter: 'R',
    lower: 'r',
    kind: 'consonant',
    letterNameIpa: '/ɑːr/',
    quickIpas: ['/r/ 卷舌', '英音词尾不卷'],
    summaryZh: 'R 是美音与英音最显眼的标志：元音前美英都读卷舌 /r/；元音后美音卷舌、标准英音不卷舌（仅拉长元音）。',
    variants: [
      {
        phonemeIds: ['r'],
        ipaDisplay: '/r/ (元音前)',
        frequency: '最常见',
        conditionZh: '位于元音前（red, rain, friend）：双唇略收圆、舌尖微卷悬空不碰上颚（千万别读成汉语“日”摩擦音）。',
        examples: [
          ex('red', 'r', '/red/', '红色'),
          ex('rain', 'r', '/reɪn/', '雨'),
          ex('right', 'r', '/raɪt/', '右边；正确'),
          ex('friend', 'r', '/frend/', '朋友'),
        ],
      },
      {
        phonemeIds: ['r'],
        ipaDisplay: '美卷舌 /r/ · 英不卷舌',
        frequency: '条件规律',
        conditionZh: '位于元音后（car, water, teacher）：美音清晰卷舌，英音 (RP) 省略卷舌音。',
        examples: [
          ex('car', 'r', '/kɑːr/', '汽车', '/kɑː/'),
          ex('star', 'r', '/stɑːr/', '星星', '/stɑː/'),
          ex('teacher', 'r', '/ˈtiː.tʃər/', '老师', '/ˈtiː.tʃə/'),
          ex('morning', 'r', '/ˈmɔːr.nɪŋ/', '早晨', '/ˈmɔː.nɪŋ/'),
        ],
      },
    ],
  },
  {
    letter: 'S',
    lower: 's',
    kind: 'consonant',
    letterNameIpa: '/es/',
    quickIpas: ['/s/', '/z/', '/ʃ/', '/ʒ/'],
    summaryZh: 'S 是英语最多变的辅音之一：常规清音 /s/、元音间/浊音后读 /z/，在 u 前或 -sure/-sion 中可读 /ʃ/ 或 /ʒ/。',
    variants: [
      {
        phonemeIds: ['s'],
        ipaDisplay: '/s/',
        frequency: '最常见',
        conditionZh: '词首、双写 ss、或紧跟清辅音后读清音 /s/（声带不振动）。',
        examples: [
          ex('sun', 's', '/sʌn/', '太阳'),
          ex('sit', 's', '/sɪt/', '坐'),
          ex('class', 'ss', '/klæs/', '班级', '/klɑːs/'),
          ex('books', 's', '/bʊks/', '书(复数)'),
        ],
      },
      {
        phonemeIds: ['z'],
        ipaDisplay: '/z/',
        frequency: '高频',
        conditionZh: '夹在两个元音之间（music, easy, rose）或浊辅音/元音结尾的复数 s（dogs, is, his）发浊音 /z/。',
        examples: [
          ex('music', 's', '/ˈmjuː.zɪk/', '音乐'),
          ex('easy', 's', '/ˈiː.zi/', '容易的'),
          ex('rose', 's', '/roʊz/', '玫瑰', '/rəʊz/'),
          ex('dogs', 's', '/dɔːɡz/', '狗(复数)', '/dɒɡz/'),
        ],
      },
      {
        phonemeIds: ['S'],
        ipaDisplay: '/ʃ/',
        frequency: '少数特例',
        conditionZh: '经典必背词 sugar, sure 及部分 -ssion 后缀读 /ʃ/。',
        examples: [
          ex('sugar', 's', '/ˈʃʊɡ.ər/', '糖', '/ˈʃʊɡ.ə/'),
          ex('sure', 's', '/ʃʊr/', '确定的', '/ʃʊə/'),
          ex('mission', 'ss', '/ˈmɪʃ.ən/', '任务'),
        ],
      },
      {
        phonemeIds: ['Z'],
        ipaDisplay: '/ʒ/',
        frequency: '条件规律',
        conditionZh: '在元音后的 -sure / -sual / -sion 中常发浊摩擦音 /ʒ/。',
        examples: [
          ex('usually', 's', '/ˈjuː.ʒu.ə.li/', '通常'),
          ex('measure', 's', '/ˈmeʒ.ər/', '测量', '/ˈmeʒ.ə/'),
          ex('pleasure', 's', '/ˈpleʒ.ər/', '愉快', '/ˈpleʒ.ə/'),
          ex('decision', 's', '/dɪˈsɪʒ.ən/', '决定'),
        ],
      },
    ],
  },
  {
    letter: 'T',
    lower: 't',
    kind: 'consonant',
    letterNameIpa: '/tiː/',
    quickIpas: ['/t/', '/ʃ/ /tʃ/', '静音'],
    summaryZh: 'T 常规读清爆破音 /t/（美音元音间常闪音轻化似 d）；在 -tion/-ture 中腭化；在 -sten/-stle 中静音。',
    variants: [
      {
        phonemeIds: ['t'],
        ipaDisplay: '/t/',
        frequency: '最常见',
        conditionZh: '词首重读清晰送气 /t/；在 s 后（star）轻浊化；美音两个元音间（water, city）常轻拍闪音。',
        examples: [
          ex('top', 't', '/tɑːp/', '顶部', '/tɒp/'),
          ex('time', 't', '/taɪm/', '时间'),
          ex('cat', 't', '/kæt/', '猫'),
          ex('water', 't', '/ˈwɔː.tər/', '水', '/ˈwɔː.tə/'),
        ],
      },
      {
        phonemeIds: ['tS'],
        ipaDisplay: '/tʃ/ 或 /ʃ/',
        frequency: '条件规律',
        conditionZh: '后缀 -ture（future, picture）读 /tʃ/；后缀 -tion（station, nation）读 /ʃ/。',
        examples: [
          ex('future', 't', '/ˈfjuː.tʃər/', '未来', '/ˈfjuː.tʃə/'),
          ex('picture', 't', '/ˈpɪk.tʃər/', '图片', '/ˈpɪk.tʃə/'),
          ex('station', 't', '/ˈsteɪ.ʃən/', '车站'),
          ex('question', 't', '/ˈkwes.tʃən/', '问题'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (不发音)',
        frequency: '条件规律',
        conditionZh: '词尾 -sten / -stle（listen, castle, whistle）及 often, Christmas 中 t 静音。',
        examples: [
          ex('listen', 't', '/ˈlɪs.ən/', '听'),
          ex('castle', 't', '/ˈkæs.əl/', '城堡', '/ˈkɑː.səl/'),
          ex('often', 't', '/ˈɔːf.ən/', '经常', '/ˈɒf.ən/'),
          ex('Christmas', 't', '/ˈkrɪs.məs/', '圣诞节'),
        ],
      },
    ],
  },
  {
    letter: 'U',
    lower: 'u',
    kind: 'vowel',
    letterNameIpa: '/juː/',
    quickIpas: ['/ʌ/', '/juː/', '/uː/', '/ʊ/'],
    summaryZh: '元音字母 U 有 4 种核心读法：闭音节 /ʌ/（cup, bus）、开音节 /juː/ 或 /uː/（use, blue）、以及少数高频短音 /ʊ/（put, full）。',
    variants: [
      {
        phonemeIds: ['V'],
        ipaDisplay: '/ʌ/',
        frequency: '最常见',
        conditionZh: '重读闭音节（cup, bus, sun, duck, run）发短促放松的 /ʌ/。',
        examples: [
          ex('cup', 'u', '/kʌp/', '杯子'),
          ex('bus', 'u', '/bʌs/', '公交车'),
          ex('sun', 'u', '/sʌn/', '太阳'),
          ex('luck', 'u', '/lʌk/', '运气'),
        ],
      },
      {
        phonemeIds: ['j', 'u:'],
        ipaDisplay: '/juː/',
        frequency: '高频',
        conditionZh: '重读开音节（u_e 或词首/c,m,p 后）读字母本身音 /juː/。',
        examples: [
          ex('use', 'u', '/juːz/', '使用'),
          ex('music', 'u', '/ˈmjuː.zɪk/', '音乐'),
          ex('cute', 'u', '/kjuːt/', '可爱的'),
          ex('computer', 'u', '/kəmˈpjuː.tər/', '电脑', '/kəmˈpjuː.tə/'),
        ],
      },
      {
        phonemeIds: ['u:'],
        ipaDisplay: '/uː/',
        frequency: '条件规律',
        conditionZh: '在 r / l / j / ch 后面为了顺口，去掉 /j/ 直接发纯长音 /uː/（rule, blue, June）。',
        examples: [
          ex('rule', 'u', '/ruːl/', '规则'),
          ex('blue', 'u', '/bluː/', '蓝色'),
          ex('June', 'u', '/dʒuːn/', '六月'),
          ex('true', 'u', '/truː/', '真实的'),
        ],
      },
      {
        phonemeIds: ['U'],
        ipaDisplay: '/ʊ/',
        frequency: '少数特例',
        conditionZh: '常见于 p/b/f 后且接 l/sh/t 的一组固定词，读短圆唇 /ʊ/（和 book 的 oo 同音！）。',
        mnemonicZh: '口诀：put/push/pull/full/sugar/busy(读/ɪ/) 单独记！',
        examples: [
          ex('put', 'u', '/pʊt/', '放'),
          ex('push', 'u', '/pʊʃ/', '推'),
          ex('full', 'u', '/fʊl/', '满的'),
          ex('sugar', 'u', '/ˈʃʊɡ.ər/', '糖', '/ˈʃʊɡ.ə/'),
        ],
      },
    ],
  },
  {
    letter: 'V',
    lower: 'v',
    kind: 'consonant',
    letterNameIpa: '/viː/',
    quickIpas: ['/v/'],
    summaryZh: 'V 100% 发浊唇齿摩擦音 /v/：上门牙必须轻咬下唇内侧并振动声带，切忌读成圆唇 /w/！',
    variants: [
      {
        phonemeIds: ['v'],
        ipaDisplay: '/v/',
        frequency: '最常见',
        conditionZh: '无论词首、词中还是词尾（如 very, love, five），永远保持咬唇振动声带。',
        examples: [
          ex('very', 'v', '/ˈver.i/', '非常'),
          ex('voice', 'v', '/vɔɪs/', '声音'),
          ex('five', 'v', '/faɪv/', '五'),
          ex('love', 'v', '/lʌv/', '爱'),
        ],
      },
    ],
  },
  {
    letter: 'W',
    lower: 'w',
    kind: 'consonant',
    letterNameIpa: '/ˈdʌb.əl.juː/',
    quickIpas: ['/w/', 'wr静音'],
    summaryZh: 'W 常规读圆唇半元音 /w/（绝不咬唇！）；在词首 wr-（write）及 two/answer/sword 中静音。',
    variants: [
      {
        phonemeIds: ['w'],
        ipaDisplay: '/w/',
        frequency: '最常见',
        conditionZh: '双唇用力向前撅起成小圆孔再滑向后面元音（区分 wine /waɪn/ 与 vine /vaɪn/）。',
        examples: [
          ex('water', 'w', '/ˈwɔː.tər/', '水', '/ˈwɔː.tə/'),
          ex('window', 'w', '/ˈwɪn.doʊ/', '窗户', '/ˈwɪn.dəʊ/'),
          ex('we', 'w', '/wiː/', '我们'),
          ex('swim', 'w', '/swɪm/', '游泳'),
        ],
      },
      {
        phonemeIds: [],
        ipaDisplay: '静音 (词首 wr- 等)',
        frequency: '条件规律',
        conditionZh: '词首 wr- 组合中 w 100% 静音只读 /r/；另有高频词 two, who, answer, sword 静音。',
        examples: [
          ex('write', 'w', '/raɪt/', '写'),
          ex('wrong', 'w', '/rɔːŋ/', '错误的', '/rɒŋ/'),
          ex('two', 'w', '/tuː/', '二'),
          ex('answer', 'w', '/ˈæn.sər/', '回答', '/ˈɑːn.sə/'),
        ],
      },
    ],
  },
  {
    letter: 'X',
    lower: 'x',
    kind: 'consonant',
    letterNameIpa: '/eks/',
    quickIpas: ['/ks/', '/ɡz/', '/z/'],
    summaryZh: 'X 是自带“双辅音”的特殊字母：大多数情况发清音 /ks/；紧跟在重读元音前（ex-）浊化为 /ɡz/；词首读 /z/。',
    variants: [
      {
        phonemeIds: ['k', 's'],
        ipaDisplay: '/ks/',
        frequency: '最常见',
        conditionZh: '词尾、辅音前或非重读音节中发干脆的 /k/ + /s/。',
        examples: [
          ex('box', 'x', '/bɑːks/', '盒子', '/bɒks/'),
          ex('six', 'x', '/sɪks/', '六'),
          ex('text', 'x', '/tekst/', '文本'),
          ex('next', 'x', '/nekst/', '下一个'),
        ],
      },
      {
        phonemeIds: ['g', 'z'],
        ipaDisplay: '/ɡz/',
        frequency: '条件规律',
        conditionZh: 'ex- 后面紧接重读元音时（exam, example, exist, exact），/ks/ 自动浊化成 /ɡz/！',
        examples: [
          ex('exam', 'x', '/ɪɡˈzæm/', '考试'),
          ex('example', 'x', '/ɪɡˈzæm.pəl/', '例子', '/ɪɡˈzɑːm.pəl/'),
          ex('exist', 'x', '/ɪɡˈzɪst/', '存在'),
          ex('exact', 'x', '/ɪɡˈzækt/', '精确的'),
        ],
      },
      {
        phonemeIds: ['z'],
        ipaDisplay: '/z/',
        frequency: '少数特例',
        conditionZh: '极少数希腊词源单词以 x 开头时，读浊音 /z/。',
        examples: [
          ex('xylophone', 'x', '/ˈzaɪ.lə.foʊn/', '木琴', '/ˈzaɪ.lə.fəʊn/'),
          ex('xerox', 'x', '/ˈzɪr.ɑːks/', '复印', '/ˈzɪə.rɒks/'),
        ],
      },
    ],
  },
  {
    letter: 'Y',
    lower: 'y',
    kind: 'semi_vowel',
    letterNameIpa: '/waɪ/',
    quickIpas: ['/j/', '/i/', '/aɪ/', '/ɪ/'],
    summaryZh: 'Y 是“半元音”全能手：在词首是辅音 /j/；在长词末尾是 /i/；在单音节词末尾是 /aɪ/；在词中常读短音 /ɪ/。',
    variants: [
      {
        phonemeIds: ['j'],
        ipaDisplay: '/j/ (词首辅音)',
        frequency: '高频',
        conditionZh: '位于单词或音节开头时（yes, you, yellow）读半元音 /j/（注意不是“夜”，只需舌前轻抬滑向后音）。',
        examples: [
          ex('yes', 'y', '/jes/', '是的'),
          ex('yellow', 'y', '/ˈjel.oʊ/', '黄色', '/ˈjel.əʊ/'),
          ex('year', 'y', '/jɪr/', '年', '/jɪə/'),
          ex('young', 'y', '/jʌŋ/', '年轻的'),
        ],
      },
      {
        phonemeIds: ['i:'],
        ipaDisplay: '/i/ (多音节词尾)',
        frequency: '最常见',
        conditionZh: '位于双音节或多音节词末尾且不重读（happy, baby, city, family）读轻快 /i/。',
        examples: [
          ex('happy', 'y', '/ˈhæp.i/', '开心的'),
          ex('baby', 'y', '/ˈbeɪ.bi/', '婴儿'),
          ex('city', 'y', '/ˈsɪt.i/', '城市'),
          ex('family', 'y', '/ˈfæm.ə.li/', '家庭'),
        ],
      },
      {
        phonemeIds: ['aI'],
        ipaDisplay: '/aɪ/ (短词重读尾)',
        frequency: '条件规律',
        conditionZh: '位于单音节词尾（my, sky, fly, try）或重读动词尾（reply, supply）读双元音 /aɪ/。',
        examples: [
          ex('sky', 'y', '/skaɪ/', '天空'),
          ex('fly', 'y', '/flaɪ/', '飞'),
          ex('try', 'y', '/traɪ/', '尝试'),
          ex('reply', 'y', '/rɪˈplaɪ/', '回复'),
        ],
      },
      {
        phonemeIds: ['I'],
        ipaDisplay: '/ɪ/ (词中闭音节)',
        frequency: '条件规律',
        conditionZh: '在单词中间充当闭音节元音（gym, system, myth）时与短音 i 完全相同，读 /ɪ/。',
        examples: [
          ex('gym', 'y', '/dʒɪm/', '健身房'),
          ex('system', 'y', '/ˈsɪs.təm/', '系统'),
          ex('myth', 'y', '/mɪθ/', '神话'),
          ex('bicycle', 'y', '/ˈbaɪ.sɪ.kəl/', '自行车'),
        ],
      },
    ],
  },
  {
    letter: 'Z',
    lower: 'z',
    kind: 'consonant',
    letterNameIpa: '/ziː/ (美) /zed/ (英)',
    quickIpas: ['/z/'],
    summaryZh: 'Z 发音极其稳定：几乎一律读浊齿龈摩擦音 /z/（像蜜蜂嗡嗡声，摸喉咙明显振动）。',
    variants: [
      {
        phonemeIds: ['z'],
        ipaDisplay: '/z/',
        frequency: '最常见',
        conditionZh: '无论词首、词中还是词尾（zoo, zero, size, jazz），始终保持声带持续振动。',
        examples: [
          ex('zoo', 'z', '/zuː/', '动物园'),
          ex('zero', 'z', '/ˈzɪr.oʊ/', '零', '/ˈzɪə.rəʊ/'),
          ex('size', 'z', '/saɪz/', '尺寸'),
          ex('crazy', 'z', '/ˈkreɪ.zi/', '疯狂的'),
        ],
      },
    ],
  },
];

// ============================================================================
// 二、32 组高频字母组合发音规律（精准解答 oo / ea / ou / ow / th / ch / -ed 等）
// ============================================================================
export const COMBO_PRONUNCIATION_RULES: ComboPronunciationRule[] = [
  // ---------- 1. 元音字母组合 (12 组) ----------
  {
    id: 'oo',
    pattern: 'oo',
    category: 'vowel_team',
    quickIpas: ['/uː/', '/ʊ/', '/ʌ/', '/ɔː/'],
    summaryZh: 'oo 最核心是“长音 /uː/ vs 短音 /ʊ/”之分：一般多读长音 /uː/（food, moon），但遇字母 k 几乎全读短音 /ʊ/（book, look, cook）！',
    variants: [
      {
        phonemeIds: ['u:'],
        ipaDisplay: '/uː/ (长音 · 最普遍)',
        frequency: '最常见',
        conditionZh: 'oo 在大多数辅音前（d, n, l, m, t, z 等）发圆唇拉长的 /uː/。',
        examples: [
          ex('food', 'oo', '/fuːd/', '食物'),
          ex('moon', 'oo', '/muːn/', '月亮'),
          ex('school', 'oo', '/skuːl/', '学校'),
          ex('room', 'oo', '/ruːm/', '房间'),
          ex('cool', 'oo', '/kuːl/', '凉爽的；酷'),
          ex('zoo', 'oo', '/zuː/', '动物园'),
        ],
      },
      {
        phonemeIds: ['U'],
        ipaDisplay: '/ʊ/ (短音 · book 规律！)',
        frequency: '高频',
        conditionZh: '极实用规则：oo 在字母 k 前几乎全部读短音 /ʊ/（book, look, cook, took），再加上 good / foot / wood / stood / wool！',
        mnemonicZh: '必背口诀：「好脚站在木头上，看书做饭全读短 /ʊ/」（good, foot, stood, wood, look, book, cook）！',
        examples: [
          ex('book', 'oo', '/bʊk/', '书'),
          ex('look', 'oo', '/lʊk/', '看'),
          ex('cook', 'oo', '/kʊk/', '做饭'),
          ex('good', 'oo', '/ɡʊd/', '好的'),
          ex('foot', 'oo', '/fʊt/', '脚'),
          ex('wood', 'oo', '/wʊd/', '木头'),
        ],
      },
      {
        phonemeIds: ['V'],
        ipaDisplay: '/ʌ/ (仅 2 个必背词)',
        frequency: '少数特例',
        conditionZh: '全英语常用词里只有 blood（血）和 flood（洪水）两个词把 oo 读成短音 /ʌ/。',
        mnemonicZh: '顺口溜：鲜血(blood)和洪水(flood)读 /ʌ/！',
        examples: [
          ex('blood', 'oo', '/blʌd/', '血液'),
          ex('flood', 'oo', '/flʌd/', '洪水'),
        ],
      },
      {
        phonemeIds: ['O:'],
        ipaDisplay: '/ɔː/ (oor 组合)',
        frequency: '少数特例',
        conditionZh: '在 door、floor 中 oor 发长音 /ɔː(r)/（而 poor 多读 /ʊə(r)/ 或 /ɔːr/）。',
        examples: [
          ex('door', 'oo', '/dɔːr/', '门', '/dɔː/'),
          ex('floor', 'oo', '/flɔːr/', '地板', '/flɔː/'),
        ],
      },
    ],
  },
  {
    id: 'ea',
    pattern: 'ea',
    category: 'vowel_team',
    quickIpas: ['/iː/', '/e/', '/eɪ/'],
    summaryZh: 'ea 是英语最高频元音组合之一，主要 3 种读法：70% 读长音 /iː/，约 25% 读短音 /e/（尤其在 d/th 前），仅 3 个高频词读 /eɪ/。',
    variants: [
      {
        phonemeIds: ['i:'],
        ipaDisplay: '/iː/',
        frequency: '最常见',
        conditionZh: '“两个元音走一起，第一个发本身音”——绝大多数 ea 读长元音 /iː/。',
        examples: [
          ex('tea', 'ea', '/tiː/', '茶'),
          ex('sea', 'ea', '/siː/', '大海'),
          ex('teacher', 'ea', '/ˈtiː.tʃər/', '老师', '/ˈtiː.tʃə/'),
          ex('clean', 'ea', '/kliːn/', '干净的'),
          ex('speak', 'ea', '/spiːk/', '说'),
        ],
      },
      {
        phonemeIds: ['e'],
        ipaDisplay: '/e/',
        frequency: '高频',
        conditionZh: '在 d / th / v / lth 前极常读短音 /e/（bread, head, weather, heavy, health）。',
        mnemonicZh: '口诀：头(head)顶面包(bread)看天气(weather)，重(heavy)不重先准备(ready)！',
        examples: [
          ex('bread', 'ea', '/bred/', '面包'),
          ex('head', 'ea', '/hed/', '头'),
          ex('weather', 'ea', '/ˈweð.ər/', '天气', '/ˈweð.ə/'),
          ex('heavy', 'ea', '/ˈhev.i/', '重的'),
          ex('breakfast', 'ea', '/ˈbrek.fəst/', '早餐'),
        ],
      },
      {
        phonemeIds: ['eI'],
        ipaDisplay: '/eɪ/ (仅 3 个常见词)',
        frequency: '少数特例',
        conditionZh: '英语高频词中只有 great, break, steak 三个词把 ea 读成 /eɪ/！',
        mnemonicZh: '一句记住：A great break with steak（配着牛排的美妙休息）！',
        examples: [
          ex('great', 'ea', '/ɡreɪt/', '极好的'),
          ex('break', 'ea', '/breɪk/', '打破；休息'),
          ex('steak', 'ea', '/steɪk/', '牛排'),
        ],
      },
    ],
  },
  {
    id: 'ee',
    pattern: 'ee',
    category: 'vowel_team',
    quickIpas: ['/iː/'],
    summaryZh: 'ee 是最省心的元音组合：几乎 100% 稳定发长元音 /iː/（只有极个别如 been 美音常读 /bɪn/）。',
    variants: [
      {
        phonemeIds: ['i:'],
        ipaDisplay: '/iː/',
        frequency: '最常见',
        conditionZh: '嘴角向两侧拉开，发饱满长音 /iː/（千万别读短成 /ɪ/，区分 sheep 和 ship）。',
        examples: [
          ex('see', 'ee', '/siː/', '看见'),
          ex('tree', 'ee', '/triː/', '树'),
          ex('green', 'ee', '/ɡriːn/', '绿色'),
          ex('sleep', 'ee', '/sliːp/', '睡觉'),
          ex('coffee', 'ee', '/ˈkɔː.fi/', '咖啡', '/ˈkɒf.i/'),
        ],
      },
    ],
  },
  {
    id: 'ou',
    pattern: 'ou',
    category: 'vowel_team',
    quickIpas: ['/aʊ/', '/ʌ/', '/uː/', '/oʊ/'],
    summaryZh: 'ou 常见 4 种发音：主力读 /aʊ/（house, out），其次是 /ʌ/（country, young）与法语词源的 /uː/（group, soup）。',
    variants: [
      {
        phonemeIds: ['aU'],
        ipaDisplay: '/aʊ/',
        frequency: '最常见',
        conditionZh: '最常见主力发音：大口从 /a/ 滑向圆唇 /ʊ/（house, out, cloud, sound）。',
        examples: [
          ex('house', 'ou', '/haʊs/', '房子'),
          ex('out', 'ou', '/aʊt/', '外面'),
          ex('cloud', 'ou', '/klaʊd/', '云'),
          ex('sound', 'ou', '/saʊnd/', '声音'),
          ex('mouth', 'ou', '/maʊθ/', '嘴巴'),
        ],
      },
      {
        phonemeIds: ['V'],
        ipaDisplay: '/ʌ/',
        frequency: '高频',
        conditionZh: '一批超高频词读短音 /ʌ/：country, young, touch, double, trouble, cousin, enough。',
        examples: [
          ex('country', 'ou', '/ˈkʌn.tri/', '国家'),
          ex('young', 'ou', '/jʌŋ/', '年轻的'),
          ex('touch', 'ou', '/tʌtʃ/', '触摸'),
          ex('enough', 'ou', '/ɪˈnʌf/', '足够的'),
        ],
      },
      {
        phonemeIds: ['u:'],
        ipaDisplay: '/uː/',
        frequency: '条件规律',
        conditionZh: '多见于法语借词中，ou 保持法语习惯发长音 /uː/。',
        examples: [
          ex('group', 'ou', '/ɡruːp/', '小组'),
          ex('soup', 'ou', '/suːp/', '汤'),
          ex('youth', 'ou', '/juːθ/', '青春'),
          ex('you', 'ou', '/juː/', '你'),
        ],
      },
      {
        phonemeIds: ['@U'],
        ipaDisplay: '/oʊ/ (美) /əʊ/ (英)',
        frequency: '少数特例',
        conditionZh: '少数高频词 soul, shoulder, though 读双元音 /oʊ(əʊ)/。',
        examples: [
          ex('soul', 'ou', '/soʊl/', '灵魂', '/səʊl/'),
          ex('shoulder', 'ou', '/ˈʃoʊl.dər/', '肩膀', '/ˈʃəʊl.də/'),
          ex('though', 'ou', '/ðoʊ/', '虽然', '/ðəʊ/'),
        ],
      },
    ],
  },
  {
    id: 'ow',
    pattern: 'ow',
    category: 'vowel_team',
    quickIpas: ['/aʊ/', '/oʊ/'],
    summaryZh: 'ow 只有两大主力读音（几乎各占一半）：重读多发 /aʊ/（now, town），词尾非重读及一批常用词发 /oʊ(əʊ)/（window, know）。',
    variants: [
      {
        phonemeIds: ['aU'],
        ipaDisplay: '/aʊ/',
        frequency: '高频',
        conditionZh: '常见于单音节词或重读音节（cow, now, how, brown, down, flower）。',
        examples: [
          ex('cow', 'ow', '/kaʊ/', '奶牛'),
          ex('now', 'ow', '/naʊ/', '现在'),
          ex('town', 'ow', '/taʊn/', '城镇'),
          ex('flower', 'ow', '/ˈflaʊ.ər/', '花朵', '/ˈflaʊ.ə/'),
        ],
      },
      {
        phonemeIds: ['@U'],
        ipaDisplay: '/oʊ/ (美) /əʊ/ (英)',
        frequency: '高频',
        conditionZh: '所有双音节词尾 -ow（window, yellow, shadow, follow）几乎全读 /oʊ/！另有一批单音节词（snow, know, slow, show）。',
        mnemonicZh: '规律：多音节词尾 -ow 几乎 100% 读 /oʊ/（window, yellow, tomorrow）！',
        examples: [
          ex('window', 'ow', '/ˈwɪn.doʊ/', '窗户', '/ˈwɪn.dəʊ/'),
          ex('yellow', 'ow', '/ˈjel.oʊ/', '黄色', '/ˈjel.əʊ/'),
          ex('snow', 'ow', '/snoʊ/', '雪', '/snəʊ/'),
          ex('know', 'ow', '/noʊ/', '知道', '/nəʊ/'),
        ],
      },
    ],
  },
  {
    id: 'ai_ay',
    pattern: 'ai / ay',
    category: 'vowel_team',
    quickIpas: ['/eɪ/'],
    summaryZh: '黄金组合：ai 一般出现在词中，ay 一般出现在词尾，两者绝大多数都稳定发双元音 /eɪ/！',
    variants: [
      {
        phonemeIds: ['eI'],
        ipaDisplay: '/eɪ/',
        frequency: '最常见',
        conditionZh: 'ai 居词中（rain, train, wait），ay 居词尾（day, play, say），发饱满的 /eɪ/。',
        examples: [
          ex('rain', 'ai', '/reɪn/', '雨'),
          ex('train', 'ai', '/treɪn/', '火车'),
          ex('wait', 'ai', '/weɪt/', '等待'),
          ex('day', 'ay', '/deɪ/', '一天'),
          ex('play', 'ay', '/pleɪ/', '玩耍'),
        ],
      },
      {
        phonemeIds: ['e'],
        ipaDisplay: '/e/ (极少数特例)',
        frequency: '少数特例',
        conditionZh: '仅 said / says / again 等个别高频词缩读成短音 /e/。',
        examples: [
          ex('said', 'ai', '/sed/', '说(过去式)'),
          ex('says', 'ay', '/sez/', '说(三单)'),
          ex('again', 'ai', '/əˈɡen/', '再次'),
        ],
      },
    ],
  },
  {
    id: 'oa',
    pattern: 'oa',
    category: 'vowel_team',
    quickIpas: ['/oʊ/'],
    summaryZh: 'oa 几乎 100% 稳定读双元音 /oʊ(美) əʊ(英)/（仅 broad/abroad 例外读 /ɔː/）。',
    variants: [
      {
        phonemeIds: ['@U'],
        ipaDisplay: '/oʊ/ (美) /əʊ/ (英)',
        frequency: '最常见',
        conditionZh: '“两个元音走一起，o 读本身音、a 不发音”：boat, coat, road, soap, goal。',
        examples: [
          ex('boat', 'oa', '/boʊt/', '小船', '/bəʊt/'),
          ex('coat', 'oa', '/koʊt/', '外套', '/kəʊt/'),
          ex('road', 'oa', '/roʊd/', '道路', '/rəʊd/'),
          ex('goal', 'oa', '/ɡoʊl/', '目标', '/ɡəʊl/'),
        ],
      },
    ],
  },
  {
    id: 'oi_oy',
    pattern: 'oi / oy',
    category: 'vowel_team',
    quickIpas: ['/ɔɪ/'],
    summaryZh: 'oi（词中）与 oy（词尾）几乎无例外，100% 发双元音 /ɔɪ/！',
    variants: [
      {
        phonemeIds: ['OI'],
        ipaDisplay: '/ɔɪ/',
        frequency: '最常见',
        conditionZh: '先圆唇发 /ɔ/ 再平滑滑向扁唇 /ɪ/，口型变化明显。',
        examples: [
          ex('coin', 'oi', '/kɔɪn/', '硬币'),
          ex('voice', 'oi', '/vɔɪs/', '声音'),
          ex('oil', 'oi', '/ɔɪl/', '油'),
          ex('boy', 'oy', '/bɔɪ/', '男孩'),
          ex('enjoy', 'oy', '/ɪnˈdʒɔɪ/', '享受'),
        ],
      },
    ],
  },
  {
    id: 'au_aw',
    pattern: 'au / aw',
    category: 'vowel_team',
    quickIpas: ['/ɔː/'],
    summaryZh: 'au（多在词中）与 aw（多在词尾或 n/l 前）稳定发长圆唇音 /ɔː/。',
    variants: [
      {
        phonemeIds: ['O:'],
        ipaDisplay: '/ɔː/',
        frequency: '最常见',
        conditionZh: '嘴唇收圆略向前突出，发长音 /ɔː/（美音部分地区偏开近 /ɑː/）。',
        examples: [
          ex('autumn', 'au', '/ˈɔː.təm/', '秋天'),
          ex('cause', 'au', '/kɔːz/', '原因'),
          ex('saw', 'aw', '/sɔː/', '看见(过去式)'),
          ex('draw', 'aw', '/drɔː/', '画画'),
          ex('law', 'aw', '/lɔː/', '法律'),
        ],
      },
    ],
  },
  {
    id: 'ie',
    pattern: 'ie',
    category: 'vowel_team',
    quickIpas: ['/iː/', '/aɪ/', '/e/'],
    summaryZh: 'ie 在词中常读长音 /iː/（piece, believe），在短词词尾读 /aɪ/（pie, tie, lie），另有必背特例 friend 读 /e/。',
    variants: [
      {
        phonemeIds: ['i:'],
        ipaDisplay: '/iː/ (词中为主)',
        frequency: '最常见',
        conditionZh: '位于单词中间时（believe, piece, field, movie）读长音 /iː/。',
        examples: [
          ex('believe', 'ie', '/bɪˈliːv/', '相信'),
          ex('piece', 'ie', '/piːs/', '一片'),
          ex('field', 'ie', '/fiːld/', '田野；领域'),
          ex('movie', 'ie', '/ˈmuː.vi/', '电影'),
        ],
      },
      {
        phonemeIds: ['aI'],
        ipaDisplay: '/aɪ/ (短词词尾)',
        frequency: '条件规律',
        conditionZh: '位于单音节词尾（pie, tie, lie, die）以及由 -y 变来的复数/过去式（flies, tried）读 /aɪ/。',
        examples: [
          ex('pie', 'ie', '/paɪ/', '馅饼'),
          ex('tie', 'ie', '/taɪ/', '领带'),
          ex('lie', 'ie', '/laɪ/', '躺；撒谎'),
          ex('tried', 'ie', '/traɪd/', '尝试(过去式)'),
        ],
      },
      {
        phonemeIds: ['e'],
        ipaDisplay: '/e/ (特例)',
        frequency: '少数特例',
        conditionZh: '高频词 friend 及其派生词 friendly 读短音 /e/。',
        examples: [ex('friend', 'ie', '/frend/', '朋友')],
      },
    ],
  },
  {
    id: 'ei',
    pattern: 'ei',
    category: 'vowel_team',
    quickIpas: ['/eɪ/', '/iː/'],
    summaryZh: 'ei 主要读 /eɪ/（尤其 eigh 组合：eight, weight）或在 c 后读长音 /iː/（receive, ceiling）。',
    variants: [
      {
        phonemeIds: ['eI'],
        ipaDisplay: '/eɪ/',
        frequency: '高频',
        conditionZh: '常见于 eigh 组合（gh 静音）或少数词中，发双元音 /eɪ/。',
        examples: [
          ex('eight', 'ei', '/eɪt/', '八'),
          ex('weight', 'ei', '/weɪt/', '重量'),
          ex('neighbor', 'ei', '/ˈneɪ.bər/', '邻居', '/ˈneɪ.bə/'),
        ],
      },
      {
        phonemeIds: ['i:'],
        ipaDisplay: '/iː/ (c 后规律)',
        frequency: '条件规律',
        conditionZh: '拼读规则 “i before e, except after c”——c 后的 ei 稳定读长音 /iː/。',
        examples: [
          ex('receive', 'ei', '/rɪˈsiːv/', '收到'),
          ex('ceiling', 'ei', '/ˈsiː.lɪŋ/', '天花板'),
          ex('either', 'ei', '/ˈiː.ðər/', '两者任一', '/ˈaɪ.ðə/'),
        ],
      },
    ],
  },
  {
    id: 'igh',
    pattern: 'igh',
    category: 'vowel_team',
    quickIpas: ['/aɪ/'],
    summaryZh: 'igh 是最稳定的三字母组合：gh 永远静音，整体 100% 读饱满双元音 /aɪ/！',
    variants: [
      {
        phonemeIds: ['aI'],
        ipaDisplay: '/aɪ/ (gh 静音)',
        frequency: '最常见',
        conditionZh: '看到 -igh / -ight 直接读 /aɪ/ + /t/，不要去管 gh。',
        examples: [
          ex('light', 'igh', '/laɪt/', '光；轻的'),
          ex('night', 'igh', '/naɪt/', '夜晚'),
          ex('high', 'igh', '/haɪ/', '高的'),
          ex('right', 'igh', '/raɪt/', '正确；右边'),
        ],
      },
    ],
  },

  // ---------- 2. 元音 + R 组合 (6 组) ----------
  {
    id: 'ar',
    pattern: 'ar',
    category: 'r_controlled',
    quickIpas: ['/ɑː(r)/', '/ɔː(r)/', '/ə(r)/'],
    summaryZh: 'ar 常规读大口长音 /ɑː(r)/（car, park）；在 w 后受圆唇影响变 /ɔː(r)/（warm, war）；非重读词尾弱读 /ə(r)/（dollar, sugar）。',
    variants: [
      {
        phonemeIds: ['a:'],
        ipaDisplay: '/ɑːr/ (美) /ɑː/ (英)',
        frequency: '最常见',
        conditionZh: '重读音节中最常见的读法：口腔大开拉长（美音带卷舌，英音不卷舌）。',
        examples: [
          ex('car', 'ar', '/kɑːr/', '汽车', '/kɑː/'),
          ex('park', 'ar', '/pɑːrk/', '公园', '/pɑːk/'),
          ex('star', 'ar', '/stɑːr/', '星星', '/stɑː/'),
          ex('hard', 'ar', '/hɑːrd/', '困难的', '/hɑːd/'),
        ],
      },
      {
        phonemeIds: ['O:'],
        ipaDisplay: '/ɔːr/ (w 后规律)',
        frequency: '条件规律',
        conditionZh: '紧跟在 w 或 qu 后面（warm, war, quarter）发圆唇 /ɔː(r)/。',
        examples: [
          ex('warm', 'ar', '/wɔːrm/', '温暖的', '/wɔːm/'),
          ex('war', 'ar', '/wɔːr/', '战争', '/wɔː/'),
          ex('quarter', 'ar', '/ˈkwɔːr.tər/', '四分之一', '/ˈkwɔː.tə/'),
        ],
      },
      {
        phonemeIds: ['schwa'],
        ipaDisplay: '/ər/ (非重读词尾)',
        frequency: '条件规律',
        conditionZh: '在词尾非重读时（dollar, sugar, popular）弱化为 /ər/（英 /ə/）。',
        examples: [
          ex('dollar', 'ar', '/ˈdɑː.lər/', '美元', '/ˈdɒl.ə/'),
          ex('sugar', 'ar', '/ˈʃʊɡ.ər/', '糖', '/ˈʃʊɡ.ə/'),
          ex('popular', 'ar', '/ˈpɑːp.jə.lər/', '流行的', '/ˈpɒp.jə.lə/'),
        ],
      },
    ],
  },
  {
    id: 'er_ir_ur',
    pattern: 'er / ir / ur',
    category: 'r_controlled',
    quickIpas: ['/ɜː(r)/', '/ə(r)/'],
    summaryZh: '三胞胎组合！在重读音节中 er / ir / ur 读音完全一样，统一发长音 /ɜː(r)/；非重读词尾 -er 读轻短 /ə(r)/。',
    variants: [
      {
        phonemeIds: ['3:'],
        ipaDisplay: '/ɜːr/ (美) /ɜː/ (英)',
        frequency: '最常见',
        conditionZh: '重读时三者发音毫无差别：her, bird, girl, nurse, turn, work。',
        examples: [
          ex('her', 'er', '/hɜːr/', '她的', '/hɜː/'),
          ex('bird', 'ir', '/bɜːrd/', '鸟', '/bɜːd/'),
          ex('girl', 'ir', '/ɡɜːrl/', '女孩', '/ɡɜːl/'),
          ex('nurse', 'ur', '/nɜːrs/', '护士', '/nɜːs/'),
          ex('turn', 'ur', '/tɜːrn/', '转弯', '/tɜːn/'),
        ],
      },
      {
        phonemeIds: ['schwa'],
        ipaDisplay: '/ər/ (非重读 -er)',
        frequency: '高频',
        conditionZh: '放在单词末尾不重读（teacher, water, sister, computer）时缩短放松为 /ə(r)/。',
        examples: [
          ex('teacher', 'er', '/ˈtiː.tʃər/', '老师', '/ˈtiː.tʃə/'),
          ex('water', 'er', '/ˈwɔː.tər/', '水', '/ˈwɔː.tə/'),
          ex('sister', 'er', '/ˈsɪs.tər/', '姐妹', '/ˈsɪs.tə/'),
        ],
      },
    ],
  },
  {
    id: 'or',
    pattern: 'or',
    category: 'r_controlled',
    quickIpas: ['/ɔː(r)/', '/ɜː(r)/', '/ə(r)/'],
    summaryZh: 'or 常规读 /ɔː(r)/（sport, fork）；但在 w 后面（work, world, word）一律变读 /ɜː(r)/！非重读词尾读 /ə(r)/。',
    variants: [
      {
        phonemeIds: ['O:'],
        ipaDisplay: '/ɔːr/ (美) /ɔː/ (英)',
        frequency: '最常见',
        conditionZh: '重读音节常规读圆唇长音 /ɔː(r)/。',
        examples: [
          ex('sport', 'or', '/spɔːrt/', '运动', '/spɔːt/'),
          ex('fork', 'or', '/fɔːrk/', '叉子', '/fɔːk/'),
          ex('morning', 'or', '/ˈmɔːr.nɪŋ/', '早晨', '/ˈmɔː.nɪŋ/'),
          ex('short', 'or', '/ʃɔːrt/', '短的', '/ʃɔːt/'),
        ],
      },
      {
        phonemeIds: ['3:'],
        ipaDisplay: '/ɜːr/ (w 后特例！)',
        frequency: '条件规律',
        conditionZh: '极重要规律：w 后面的 or 几乎全都读 /ɜː(r)/（work, world, word, worse, worth），千万别读成 /ɔː/！',
        mnemonicZh: '口诀：world(世界)上的 work(工作)和 word(单词)全发 /ɜːr/！',
        examples: [
          ex('work', 'or', '/wɜːrk/', '工作', '/wɜːk/'),
          ex('world', 'or', '/wɜːrld/', '世界', '/wɜːld/'),
          ex('word', 'or', '/wɜːrd/', '单词', '/wɜːd/'),
          ex('worth', 'or', '/wɜːrθ/', '值得的', '/wɜːθ/'),
        ],
      },
      {
        phonemeIds: ['schwa'],
        ipaDisplay: '/ər/ (非重读 -or)',
        frequency: '高频',
        conditionZh: '职业/名词词尾 -or 不重读时（doctor, actor, visitor）弱读 /ə(r)/。',
        examples: [
          ex('doctor', 'or', '/ˈdɑːk.tər/', '医生', '/ˈdɒk.tə/'),
          ex('actor', 'or', '/ˈæk.tər/', '演员', '/ˈæk.tə/'),
          ex('color', 'or', '/ˈkʌl.ər/', '颜色', '/ˈkʌl.ə/'),
        ],
      },
    ],
  },
  {
    id: 'ear',
    pattern: 'ear',
    category: 'r_controlled',
    quickIpas: ['/ɪə(r)/', '/ɜː(r)/', '/eə(r)/'],
    summaryZh: 'ear 是著名的“三变脸”组合：单独或词尾多读 /ɪə(r)/（ear, near），后接辅音多读 /ɜː(r)/（learn, earth），少数高频词读 /eə(r)/（bear, wear）。',
    variants: [
      {
        phonemeIds: ['I@'],
        ipaDisplay: '/ɪr/ (美) /ɪə/ (英)',
        frequency: '最常见',
        conditionZh: '作词尾居多（ear, hear, near, clear, dear, year）。',
        examples: [
          ex('ear', 'ear', '/ɪr/', '耳朵', '/ɪə/'),
          ex('hear', 'ear', '/hɪr/', '听见', '/hɪə/'),
          ex('near', 'ear', '/nɪr/', '附近的', '/nɪə/'),
          ex('clear', 'ear', '/klɪr/', '清晰的', '/klɪə/'),
        ],
      },
      {
        phonemeIds: ['3:'],
        ipaDisplay: '/ɜːr/ (美) /ɜː/ (英)',
        frequency: '条件规律',
        conditionZh: 'ear 后面还跟着辅音时（learn, earth, early, search, heard）大多发 /ɜː(r)/！',
        examples: [
          ex('learn', 'ear', '/lɜːrn/', '学习', '/lɜːn/'),
          ex('earth', 'ear', '/ɜːrθ/', '地球', '/ɜːθ/'),
          ex('early', 'ear', '/ˈɜːr.li/', '早的', '/ˈɜː.li/'),
          ex('search', 'ear', '/sɜːrtʃ/', '搜索', '/sɜːtʃ/'),
        ],
      },
      {
        phonemeIds: ['e@'],
        ipaDisplay: '/er/ (美) /eə/ (英)',
        frequency: '少数特例',
        conditionZh: '必背 4 个词：bear（熊）, wear（穿）, pear（梨）, swear（发誓）。',
        mnemonicZh: '画面记：一只熊(bear)穿着衣服(wear)吃梨(pear)！',
        examples: [
          ex('bear', 'ear', '/ber/', '熊', '/beə/'),
          ex('wear', 'ear', '/wer/', '穿戴', '/weə/'),
          ex('pear', 'ear', '/per/', '梨', '/peə/'),
        ],
      },
    ],
  },
  {
    id: 'air_are',
    pattern: 'air / are',
    category: 'r_controlled',
    quickIpas: ['/eə(r)/'],
    summaryZh: 'air 与 are（除动词 are 外）高度稳定，统一读 /er(美) eə(英)/。',
    variants: [
      {
        phonemeIds: ['e@'],
        ipaDisplay: '/er/ (美) /eə/ (英)',
        frequency: '最常见',
        conditionZh: '由 /e/ 顺滑过渡到卷舌 /r/（美）或中央 /ə/（英）。',
        examples: [
          ex('chair', 'air', '/tʃer/', '椅子', '/tʃeə/'),
          ex('hair', 'air', '/her/', '头发', '/heə/'),
          ex('airport', 'air', '/ˈer.pɔːrt/', '机场', '/ˈeə.pɔːt/'),
          ex('care', 'are', '/ker/', '关心', '/keə/'),
          ex('share', 'are', '/ʃer/', '分享', '/ʃeə/'),
        ],
      },
    ],
  },
  {
    id: 'our_oor',
    pattern: 'our / oor',
    category: 'r_controlled',
    quickIpas: ['/aʊə(r)/', '/ɔː(r)/', '/ɜː(r)/'],
    summaryZh: 'our 常见 3 种读法：/aʊər/（hour, our）、/ɔːr/（four, course）和 /ɜːr/（journey, journal）。',
    variants: [
      {
        phonemeIds: ['aU', 'schwa'],
        ipaDisplay: '/aʊər/ (美) /aʊə/ (英)',
        frequency: '高频',
        conditionZh: '在 our, hour, sour, flour 中读双元音 /aʊ/ 接卷舌/弱元音。',
        examples: [
          ex('hour', 'our', '/aʊər/', '小时', '/aʊə/'),
          ex('our', 'our', '/aʊər/', '我们的', '/aʊə/'),
          ex('sour', 'our', '/saʊər/', '酸的', '/saʊə/'),
        ],
      },
      {
        phonemeIds: ['O:'],
        ipaDisplay: '/ɔːr/ (美) /ɔː/ (英)',
        frequency: '高频',
        conditionZh: '在 four, pour, course, source, door, floor 中读长圆唇 /ɔː(r)/。',
        examples: [
          ex('four', 'our', '/fɔːr/', '四', '/fɔː/'),
          ex('course', 'our', '/kɔːrs/', '课程', '/kɔːs/'),
          ex('source', 'our', '/sɔːrs/', '来源', '/sɔːs/'),
          ex('door', 'oor', '/dɔːr/', '门', '/dɔː/'),
        ],
      },
      {
        phonemeIds: ['3:'],
        ipaDisplay: '/ɜːr/ (美) /ɜː/ (英)',
        frequency: '条件规律',
        conditionZh: '词根 journ-（journey, journal）及 courtesy 中读 /ɜː(r)/。',
        examples: [
          ex('journey', 'our', '/ˈdʒɜːr.ni/', '旅程', '/ˈdʒɜː.ni/'),
          ex('journal', 'our', '/ˈdʒɜːr.nəl/', '日记；期刊', '/ˈdʒɜː.nəl/'),
        ],
      },
    ],
  },

  // ---------- 3. 辅音组合与静音 (9 组) ----------
  {
    id: 'th',
    pattern: 'th',
    category: 'consonant_digraph',
    quickIpas: ['/θ/', '/ð/'],
    summaryZh: 'th 只有清浊两种咬舌音，且规律极清晰：实词（名/动/形/数词）多清音 /θ/，代词/冠词/连词及夹在元音间多浊音 /ð/！',
    variants: [
      {
        phonemeIds: ['T'],
        ipaDisplay: '/θ/ (清咬舌 · 不振声带)',
        frequency: '高频',
        conditionZh: '常见于实词词首（think, thank, three, thing）和词尾（mouth, math, both, earth），舌尖轻露门牙间吹气。',
        examples: [
          ex('think', 'th', '/θɪŋk/', '思考'),
          ex('thank', 'th', '/θæŋk/', '感谢'),
          ex('three', 'th', '/θriː/', '三'),
          ex('mouth', 'th', '/maʊθ/', '嘴巴'),
          ex('both', 'th', '/boʊθ/', '两者都', '/bəʊθ/'),
        ],
      },
      {
        phonemeIds: ['D'],
        ipaDisplay: '/ð/ (浊咬舌 · 振动声带)',
        frequency: '高频',
        conditionZh: '所有虚词/代词（the, this, that, they, there, then）以及词中 -ther（mother, father, weather, brother）全读浊音 /ð/！',
        mnemonicZh: '规律：指示代词 this/that/the/they 与家庭成员 mother/father/brother 全是浊音 /ð/！',
        examples: [
          ex('this', 'th', '/ðɪs/', '这个'),
          ex('that', 'th', '/ðæt/', '那个'),
          ex('they', 'th', '/ðeɪ/', '他们'),
          ex('mother', 'th', '/ˈmʌð.ər/', '母亲', '/ˈmʌð.ə/'),
          ex('weather', 'th', '/ˈweð.ər/', '天气', '/ˈweð.ə/'),
        ],
      },
    ],
  },
  {
    id: 'ch',
    pattern: 'ch',
    category: 'consonant_digraph',
    quickIpas: ['/tʃ/', '/k/', '/ʃ/'],
    summaryZh: 'ch 有经典 3 种读法：原生英语词读 /tʃ/（chair），希腊学术词读 /k/（school, tech），法语优雅词读 /ʃ/（chef, machine）。',
    variants: [
      {
        phonemeIds: ['tS'],
        ipaDisplay: '/tʃ/',
        frequency: '最常见',
        conditionZh: '85% 的日常英语词发清破擦音 /tʃ/（chair, China, teacher, watch, lunch）。',
        examples: [
          ex('chair', 'ch', '/tʃer/', '椅子', '/tʃeə/'),
          ex('teacher', 'ch', '/ˈtiː.tʃər/', '老师', '/ˈtiː.tʃə/'),
          ex('lunch', 'ch', '/lʌntʃ/', '午餐'),
          ex('watch', 'ch', '/wɑːtʃ/', '手表', '/wɒtʃ/'),
        ],
      },
      {
        phonemeIds: ['k'],
        ipaDisplay: '/k/ (希腊词源)',
        frequency: '条件规律',
        conditionZh: '常见于学科、医学与文化高频词：school, stomach, chemistry, technology, character, headache, Christmas。',
        examples: [
          ex('school', 'ch', '/skuːl/', '学校'),
          ex('stomach', 'ch', '/ˈstʌm.ək/', '胃'),
          ex('character', 'ch', '/ˈker.ək.tər/', '角色；性格', '/ˈkær.ək.tə/'),
          ex('Christmas', 'ch', '/ˈkrɪs.məs/', '圣诞节'),
        ],
      },
      {
        phonemeIds: ['S'],
        ipaDisplay: '/ʃ/ (法语词源)',
        frequency: '少数特例',
        conditionZh: '法语借词保持法式发音 /ʃ/：chef, machine, brochure, champagne, Chicago。',
        examples: [
          ex('chef', 'ch', '/ʃef/', '主厨'),
          ex('machine', 'ch', '/məˈʃiːn/', '机器'),
          ex('brochure', 'ch', '/broʊˈʃʊr/', '宣传册', '/ˈbrəʊ.ʃə/'),
        ],
      },
    ],
  },
  {
    id: 'sh',
    pattern: 'sh',
    category: 'consonant_digraph',
    quickIpas: ['/ʃ/'],
    summaryZh: 'sh 是英语最可靠的组合之一：双唇微撅送气，100% 发清音 /ʃ/。',
    variants: [
      {
        phonemeIds: ['S'],
        ipaDisplay: '/ʃ/',
        frequency: '最常见',
        conditionZh: '无论在词首（she, ship）还是词尾（fish, English, wash）一律读 /ʃ/。',
        examples: [
          ex('she', 'sh', '/ʃiː/', '她'),
          ex('ship', 'sh', '/ʃɪp/', '轮船'),
          ex('fish', 'sh', '/fɪʃ/', '鱼'),
          ex('English', 'sh', '/ˈɪŋ.ɡlɪʃ/', '英语'),
        ],
      },
    ],
  },
  {
    id: 'ph',
    pattern: 'ph',
    category: 'consonant_digraph',
    quickIpas: ['/f/'],
    summaryZh: '源自希腊语的 ph 几乎 100% 等同于字母 f，发清唇齿音 /f/。',
    variants: [
      {
        phonemeIds: ['f'],
        ipaDisplay: '/f/',
        frequency: '最常见',
        conditionZh: '常见于科技与日常希腊词源词：phone, photo, elephant, physics, geography, dolphin。',
        examples: [
          ex('phone', 'ph', '/foʊn/', '电话', '/fəʊn/'),
          ex('photo', 'ph', '/ˈfoʊ.toʊ/', '照片', '/ˈfəʊ.təʊ/'),
          ex('elephant', 'ph', '/ˈel.ə.fənt/', '大象'),
          ex('physics', 'ph', '/ˈfɪz.ɪks/', '物理'),
        ],
      },
    ],
  },
  {
    id: 'wh',
    pattern: 'wh',
    category: 'consonant_digraph',
    quickIpas: ['/w/', '/h/'],
    summaryZh: 'wh 一条规则定胜负：普通情况读 /w/（h 不发音），唯有后面紧跟字母 o 时反过来读 /h/（w 不发音）！',
    variants: [
      {
        phonemeIds: ['w'],
        ipaDisplay: '/w/ (常规 · h 静音)',
        frequency: '最常见',
        conditionZh: '后面接 a, e, i, y 时（what, where, when, white, why）读圆唇 /w/。',
        examples: [
          ex('what', 'wh', '/wɑːt/', '什么', '/wɒt/'),
          ex('where', 'wh', '/wer/', '哪里', '/weə/'),
          ex('when', 'wh', '/wen/', '何时'),
          ex('white', 'wh', '/waɪt/', '白色'),
        ],
      },
      {
        phonemeIds: ['h'],
        ipaDisplay: '/h/ (遇 o 变 /h/)',
        frequency: '条件规律',
        conditionZh: 'wh 紧跟字母 o 时（who, whose, whom, whole），w 静音只读 /h/！',
        examples: [
          ex('who', 'wh', '/huː/', '谁'),
          ex('whose', 'wh', '/huːz/', '谁的'),
          ex('whole', 'wh', '/hoʊl/', '整个的', '/həʊl/'),
        ],
      },
    ],
  },
  {
    id: 'ng',
    pattern: 'ng',
    category: 'consonant_digraph',
    quickIpas: ['/ŋ/', '/ŋɡ/'],
    summaryZh: '词尾 -ng 只发纯后鼻音 /ŋ/（不把 g 读出来！）；在词中元音前常发 /ŋɡ/（English, finger, hungry）。',
    variants: [
      {
        phonemeIds: ['N'],
        ipaDisplay: '/ŋ/ (纯后鼻音 · 词尾)',
        frequency: '最常见',
        conditionZh: '词尾 -ng 及所有 -ing 形式（sing, long, morning, running）只发纯粹鼻音 /ŋ/，切勿加个“哥”！',
        examples: [
          ex('sing', 'ng', '/sɪŋ/', '唱歌'),
          ex('long', 'ng', '/lɔːŋ/', '长的', '/lɒŋ/'),
          ex('morning', 'ng', '/ˈmɔːr.nɪŋ/', '早晨', '/ˈmɔː.nɪŋ/'),
          ex('king', 'ng', '/kɪŋ/', '国王'),
        ],
      },
      {
        phonemeIds: ['N', 'g'],
        ipaDisplay: '/ŋɡ/ (词中元音前)',
        frequency: '条件规律',
        conditionZh: '在词干内部（English, finger, hungry, angry, language）以及形容词比较级（longer, stronger）中 g 要读出来！',
        examples: [
          ex('English', 'ng', '/ˈɪŋ.ɡlɪʃ/', '英语'),
          ex('finger', 'ng', '/ˈfɪŋ.ɡər/', '手指', '/ˈfɪŋ.ɡə/'),
          ex('hungry', 'ng', '/ˈhʌŋ.ɡri/', '饥饿的'),
          ex('language', 'ng', '/ˈlæŋ.ɡwɪdʒ/', '语言'),
        ],
      },
    ],
  },
  {
    id: 'ck',
    pattern: 'ck',
    category: 'consonant_digraph',
    quickIpas: ['/k/'],
    summaryZh: 'ck 永远紧跟在短元音之后，且两个字母合起来只发一个干脆的 /k/。',
    variants: [
      {
        phonemeIds: ['k'],
        ipaDisplay: '/k/',
        frequency: '最常见',
        conditionZh: '反推拼读神器：只要看到 -ck 结尾，前面的元音 99% 读短元音（back /æ/, clock /ɒ/, duck /ʌ/, ticket /ɪ/）！',
        examples: [
          ex('back', 'ck', '/bæk/', '回来；背部'),
          ex('clock', 'ck', '/klɑːk/', '时钟', '/klɒk/'),
          ex('duck', 'ck', '/dʌk/', '鸭子'),
          ex('ticket', 'ck', '/ˈtɪk.ɪt/', '票'),
        ],
      },
    ],
  },
  {
    id: 'gh',
    pattern: 'gh',
    category: 'consonant_digraph',
    quickIpas: ['静音', '/f/', '/ɡ/'],
    summaryZh: 'gh 词中多静音（light, eight），部分词尾发 /f/（laugh, enough），在词首读 /ɡ/（ghost）。',
    variants: [
      {
        phonemeIds: [],
        ipaDisplay: '静音 (词中/词尾最常见)',
        frequency: '最常见',
        conditionZh: '在 -igh / -eigh / -ought / -aught 中 gh 彻底不发音。',
        examples: [
          ex('light', 'gh', '/laɪt/', '光线'),
          ex('eight', 'gh', '/eɪt/', '八'),
          ex('thought', 'gh', '/θɔːt/', '想法'),
          ex('daughter', 'gh', '/ˈdɔː.tər/', '女儿', '/ˈdɔː.tə/'),
        ],
      },
      {
        phonemeIds: ['f'],
        ipaDisplay: '/f/ (固定高频词尾)',
        frequency: '高频',
        conditionZh: '必背 5 词：laugh（笑）, enough（足够）, tough（强硬）, rough（粗糙）, cough（咳嗽）词尾 gh 读 /f/！',
        examples: [
          ex('laugh', 'gh', '/læf/', '大笑', '/lɑːf/'),
          ex('enough', 'gh', '/ɪˈnʌf/', '足够的'),
          ex('tough', 'gh', '/tʌf/', '困难的'),
          ex('cough', 'gh', '/kɔːf/', '咳嗽', '/kɒf/'),
        ],
      },
      {
        phonemeIds: ['g'],
        ipaDisplay: '/ɡ/ (词首)',
        frequency: '少数特例',
        conditionZh: '出现在单词开头时 h 静音，只读硬音 /ɡ/。',
        examples: [ex('ghost', 'gh', '/ɡoʊst/', '鬼魂', '/ɡəʊst/')],
      },
    ],
  },
  {
    id: 'kn_wr_mb',
    pattern: 'kn / wr / mb',
    category: 'consonant_digraph',
    quickIpas: ['/n/', '/r/', '/m/'],
    summaryZh: '英语三大经典“静音双辅音”：词首 kn- 吃掉 k 读 /n/，词首 wr- 吃掉 w 读 /r/，词尾 -mb 吃掉 b 读 /m/！',
    variants: [
      {
        phonemeIds: ['n'],
        ipaDisplay: '/n/ (kn- 中 k 不发音)',
        frequency: '条件规律',
        conditionZh: '词首 kn- 一律跳过 k 直接读 /n/。',
        examples: [
          ex('know', 'kn', '/noʊ/', '知道', '/nəʊ/'),
          ex('knife', 'kn', '/naɪf/', '刀'),
          ex('knee', 'kn', '/niː/', '膝盖'),
        ],
      },
      {
        phonemeIds: ['r'],
        ipaDisplay: '/r/ (wr- 中 w 不发音)',
        frequency: '条件规律',
        conditionZh: '词首 wr- 一律跳过 w 直接卷舌读 /r/。',
        examples: [
          ex('write', 'wr', '/raɪt/', '写'),
          ex('wrong', 'wr', '/rɔːŋ/', '错误的', '/rɒŋ/'),
          ex('wrap', 'wr', '/ræp/', '包裹'),
        ],
      },
      {
        phonemeIds: ['m'],
        ipaDisplay: '/m/ (-mb 中 b 不发音)',
        frequency: '条件规律',
        conditionZh: '词尾 -mb 一律跳过 b，闭唇收在 /m/。',
        examples: [
          ex('climb', 'mb', '/klaɪm/', '攀爬'),
          ex('thumb', 'mb', '/θʌm/', '大拇指'),
          ex('lamb', 'mb', '/læm/', '羔羊'),
        ],
      },
    ],
  },

  // ---------- 4. 高频词尾与魔幻组合 (5 组) ----------
  {
    id: 'tion_sion',
    pattern: '-tion / -sion',
    category: 'suffix_ending',
    quickIpas: ['/ʃən/', '/ʒən/', '/tʃən/'],
    summaryZh: '最常见名词后缀，且它们前面一个音节几乎必是重音！-tion 多读 /ʃən/（s 后读 /tʃən/），-sion 元音后读 /ʒən/。',
    variants: [
      {
        phonemeIds: ['S', 'schwa', 'n'],
        ipaDisplay: '/ʃən/',
        frequency: '最常见',
        conditionZh: '绝大多数 -tion 与辅音后的 -sion 读轻快 /ʃən/，重音自动落在后缀前一音节！',
        examples: [
          ex('station', 'tion', '/ˈsteɪ.ʃən/', '车站'),
          ex('nation', 'tion', '/ˈneɪ.ʃən/', '国家'),
          ex('action', 'tion', '/ˈæk.ʃən/', '行动'),
          ex('discussion', 'sion', '/dɪˈskʌʃ.ən/', '讨论'),
        ],
      },
      {
        phonemeIds: ['Z', 'schwa', 'n'],
        ipaDisplay: '/ʒən/ (元音后 -sion)',
        frequency: '高频',
        conditionZh: '-sion 前面如果是元音字母（decision, vision, television, occasion），发浊摩擦音 /ʒən/！',
        examples: [
          ex('decision', 'sion', '/dɪˈsɪʒ.ən/', '决定'),
          ex('vision', 'sion', '/ˈvɪʒ.ən/', '视力；愿景'),
          ex('television', 'sion', '/ˈtel.ə.vɪʒ.ən/', '电视'),
        ],
      },
      {
        phonemeIds: ['tS', 'schwa', 'n'],
        ipaDisplay: '/tʃən/ (s 后 -tion)',
        frequency: '条件规律',
        conditionZh: '-tion 紧跟字母 s 后（question, suggestion, digestion）读 /tʃən/。',
        examples: [
          ex('question', 'tion', '/ˈkwes.tʃən/', '问题'),
          ex('suggestion', 'tion', '/səɡˈdʒes.tʃən/', '建议'),
        ],
      },
    ],
  },
  {
    id: 'ture_sure',
    pattern: '-ture / -sure',
    category: 'suffix_ending',
    quickIpas: ['/tʃə(r)/', '/ʒə(r)/'],
    summaryZh: '一眼定音后缀：词尾 -ture 几乎固定读 /tʃə(r)/，元音后 -sure 读 /ʒə(r)/（切忌把 ture 拆读成“图尔”）。',
    variants: [
      {
        phonemeIds: ['tS', 'schwa'],
        ipaDisplay: '/tʃər/ (美) /tʃə/ (英)',
        frequency: '最常见',
        conditionZh: '非重读词尾 -ture 统一读 /tʃə(r)/（future, picture, nature, culture, adventure）。',
        examples: [
          ex('future', 'ture', '/ˈfjuː.tʃər/', '未来', '/ˈfjuː.tʃə/'),
          ex('picture', 'ture', '/ˈpɪk.tʃər/', '图片', '/ˈpɪk.tʃə/'),
          ex('nature', 'ture', '/ˈneɪ.tʃər/', '自然', '/ˈneɪ.tʃə/'),
          ex('culture', 'ture', '/ˈkʌl.tʃər/', '文化', '/ˈkʌl.tʃə/'),
        ],
      },
      {
        phonemeIds: ['Z', 'schwa'],
        ipaDisplay: '/ʒər/ (美) /ʒə/ (英)',
        frequency: '高频',
        conditionZh: '元音后的 -sure（measure, pleasure, treasure, leisure）读浊音 /ʒə(r)/。',
        examples: [
          ex('measure', 'sure', '/ˈmeʒ.ər/', '测量', '/ˈmeʒ.ə/'),
          ex('pleasure', 'sure', '/ˈpleʒ.ər/', '荣幸；愉快', '/ˈpleʒ.ə/'),
          ex('treasure', 'sure', '/ˈtreʒ.ər/', '宝藏', '/ˈtreʒ.ə/'),
        ],
      },
    ],
  },
  {
    id: 'suffix_ed',
    pattern: '-ed (过去式)',
    category: 'suffix_ending',
    quickIpas: ['/t/', '/d/', '/ɪd/'],
    summaryZh: '中高考与口语必考规律：过去式 -ed 绝不是都读 /ɪd/！遵循「清对清 /t/，浊对浊 /d/，t/d 后面才读 /ɪd/」。',
    variants: [
      {
        phonemeIds: ['t'],
        ipaDisplay: '/t/ (清辅音后)',
        frequency: '高频',
        conditionZh: '动词原形以清辅音（k, p, f, s, sh, ch）结尾时，-ed 只读一个轻快的 /t/，不增加音节！',
        examples: [
          ex('worked', 'ed', '/wɜːrkt/', '工作过', '/wɜːkt/'),
          ex('watched', 'ed', '/wɑːtʃt/', '看过', '/wɒtʃt/'),
          ex('helped', 'ed', '/helpt/', '帮助过'),
          ex('missed', 'ed', '/mɪst/', '错过'),
        ],
      },
      {
        phonemeIds: ['d'],
        ipaDisplay: '/d/ (浊辅音/元音后)',
        frequency: '最常见',
        conditionZh: '动词原形以元音或浊辅音（n, l, v, g, m, r 等）结尾时，-ed 读 /d/，同样不增加音节！',
        examples: [
          ex('played', 'ed', '/pleɪd/', '玩过'),
          ex('lived', 'ed', '/lɪvd/', '居住过'),
          ex('cleaned', 'ed', '/kliːnd/', '打扫过'),
          ex('called', 'ed', '/kɔːld/', '打过电话'),
        ],
      },
      {
        phonemeIds: ['I', 'd'],
        ipaDisplay: '/ɪd/ (仅 t / d 后)',
        frequency: '条件规律',
        conditionZh: '只有当动词原形本身以 /t/ 或 /d/ 结尾时，-ed 才独立多出一个音节读 /ɪd/！',
        mnemonicZh: '口诀：清清(/t/)、浊浊(/d/)、只有 t/d 才读 /ɪd/！',
        examples: [
          ex('wanted', 'ed', '/ˈwɑːn.tɪd/', '想要过', '/ˈwɒn.tɪd/'),
          ex('needed', 'ed', '/ˈniː.dɪd/', '需要过'),
          ex('decided', 'ed', '/dɪˈsaɪ.dɪd/', '决定过'),
        ],
      },
    ],
  },
  {
    id: 'suffix_s',
    pattern: '-s / -es (复数)',
    category: 'suffix_ending',
    quickIpas: ['/s/', '/z/', '/ɪz/'],
    summaryZh: '复数与第三人称单数 -s/-es 同理：清辅音后读 /s/，浊辅音/元音后读 /z/，嘶嘶音（s/x/sh/ch/ge）后才多读一音节 /ɪz/。',
    variants: [
      {
        phonemeIds: ['s'],
        ipaDisplay: '/s/ (清辅音后)',
        frequency: '高频',
        conditionZh: '词尾为清辅音 /p, t, k, f, θ/ 时直接跟清音 /s/。',
        examples: [
          ex('books', 's', '/bʊks/', '书籍'),
          ex('cats', 's', '/kæts/', '猫(复数)'),
          ex('maps', 's', '/mæps/', '地图(复数)'),
        ],
      },
      {
        phonemeIds: ['z'],
        ipaDisplay: '/z/ (浊辅音/元音后)',
        frequency: '最常见',
        conditionZh: '词尾为元音或浊辅音时自动浊化为 /z/。',
        examples: [
          ex('dogs', 's', '/dɔːɡz/', '狗(复数)', '/dɒɡz/'),
          ex('pens', 's', '/penz/', '钢笔(复数)'),
          ex('days', 's', '/deɪz/', '日子'),
        ],
      },
      {
        phonemeIds: ['I', 'z'],
        ipaDisplay: '/ɪz/ (嘶音后)',
        frequency: '条件规律',
        conditionZh: '词尾本身是 /s, z, ʃ, tʃ, dʒ/（如 box, watch, bus, page）时多出一个音节读 /ɪz/。',
        examples: [
          ex('boxes', 'es', '/ˈbɑːk.sɪz/', '盒子(复数)', '/ˈbɒk.sɪz/'),
          ex('watches', 'es', '/ˈwɑːtʃ.ɪz/', '手表(复数)', '/ˈwɒtʃ.ɪz/'),
          ex('pages', 'es', '/ˈpeɪ.dʒɪz/', '页(复数)'),
        ],
      },
    ],
  },
  {
    id: 'ough',
    pattern: '-ough (魔幻组合)',
    category: 'suffix_ending',
    quickIpas: ['/oʊ/', '/uː/', '/ɔː/', '/ʌf/', '/ɒf/'],
    summaryZh: '英语拼读最著名“一形五音”组合！不用死猜，把最常用的 6 个高频词按发音分组对比一遍就彻底通透。',
    variants: [
      {
        phonemeIds: ['@U'],
        ipaDisplay: '/oʊ/ (美) /əʊ/ (英)',
        frequency: '高频',
        conditionZh: 'though（虽然）、although（尽管）读双元音 /oʊ(əʊ)/，gh 静音。',
        examples: [
          ex('though', 'ough', '/ðoʊ/', '虽然', '/ðəʊ/'),
          ex('although', 'ough', '/ɔːlˈðoʊ/', '尽管', '/ɔːlˈðəʊ/'),
        ],
      },
      {
        phonemeIds: ['u:'],
        ipaDisplay: '/uː/',
        frequency: '高频',
        conditionZh: 'through（穿过；通过）读长音 /uː/（与 threw 同音）。',
        examples: [ex('through', 'ough', '/θruː/', '穿过；通过')],
      },
      {
        phonemeIds: ['O:'],
        ipaDisplay: '/ɔː/ (-ought)',
        frequency: '高频',
        conditionZh: '后面带 t 的 -ought 家族非常整齐，统一读 /ɔːt/：thought, bought, brought, fought！',
        examples: [
          ex('thought', 'ough', '/θɔːt/', '想法；想过'),
          ex('bought', 'ough', '/bɔːt/', '买过'),
          ex('brought', 'ough', '/brɔːt/', '带来过'),
        ],
      },
      {
        phonemeIds: ['V', 'f'],
        ipaDisplay: '/ʌf/',
        frequency: '高频',
        conditionZh: 'enough（足够）、tough（艰难）、rough（粗糙）读 /ʌf/。',
        examples: [
          ex('enough', 'ough', '/ɪˈnʌf/', '足够的'),
          ex('tough', 'ough', '/tʌf/', '艰难的'),
          ex('rough', 'ough', '/rʌf/', '粗糙的'),
        ],
      },
      {
        phonemeIds: ['O:', 'f'],
        ipaDisplay: '/ɔːf/ (美) /ɒf/ (英)',
        frequency: '少数特例',
        conditionZh: 'cough（咳嗽）读 /kɔːf/（英 /kɒf/）。',
        examples: [ex('cough', 'ough', '/kɔːf/', '咳嗽', '/kɒf/')],
      },
    ],
  },
];
