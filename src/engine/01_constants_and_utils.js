(function (root) {
  'use strict';

  const DEFAULT_LIMIT = 5;
  const MAX_LIMIT = 10;
  const SHORT_BUCKET_CAP = 32;
  const BOOST_FREQ_WEIGHT = 300000;
  const USER_DICT_BASE_WEIGHT = 250000;
  const USER_DICT_COUNT_WEIGHT = 100000;
  const SYMSPELL_PREFIX_LEN = 7;
  const SYMSPELL_CHUNK_SIZE = 2500;
  const DEFAULT_LRU_CAPACITY = 1500;
  const PHONETIC_INDEX_QUOTA = 25000;
  const SYMSPELL_DEL1_QUOTA = {
    ru: 60000,
    en: 30000
  };
  const SYMSPELL_DEL2_QUOTA = {
    ru: 22000,
    en: 12000
  };
  const SYMSPELL_HOT_QUOTA = {
    ru: 3500,
    en: 1500
  };
  const MAX_DEL_BUCKET = 64;
  const EMPTY_DEL_KEY = -2147483648;
  const DEL_BUCKET_BUF = new Int32Array(MAX_DEL_BUCKET);
  const MAX_DP_LEN = 32;
  const DP_STRIDE = MAX_DP_LEN + 2;
  const DP_COST_BUF = new Float64Array(DP_STRIDE * DP_STRIDE);
  const DP_EDIT_BUF = new Int32Array(DP_STRIDE * DP_STRIDE);
  const CODE_BUF_A = new Int32Array(MAX_DP_LEN + 2);
  const PERSONAL_KEY_MAX_DISCOUNT = 0.16;
  const PERSONAL_KEY_MIN_SUB_COST = 0.35;
  const PERSONAL_OMIT_MAX_DISCOUNT = 0.14;
  const PERSONAL_OMIT_MIN_INS_COST = 0.50;
  const PERSONAL_ADJ_MAX_BONUS = 0.22;

  const SINGLE_CHAR_SPLIT_HEADS = new Set(['я', 'в', 'и', 'к', 'с', 'у', 'о', 'а', 'i', 'a']);
  const SINGLE_CHAR_SPLIT_TAILS = new Set(['с', 'в', 'к', 'у', 'о', 'ж']);
  const RU_SPACEBAR_MISS_CHARS = new Set(['с', 'м', 'и', 'т', 'ь', 'б']);
  const EN_SPACEBAR_MISS_CHARS = new Set(['c', 'v', 'b', 'n', 'm']);
  const COMMON_TRAILING_PREP_HEADS = new Set([
    'вместе', 'рядом', 'вслед', 'наравне', 'наряду', 'одновременно', 'связи',
    'согласен', 'согласна', 'похож', 'похожа', 'знаком', 'знакома',
    'близко', 'далеко', 'связан', 'связана', 'связано'
  ]);
  const COMMON_SPLIT_HEADS = new Set([
    'не', 'по', 'на', 'что', 'как', 'так', 'за', 'от', 'до', 'из', 'у', 'в', 'к', 'с', 'о',
    'я', 'ты', 'мы', 'вы', 'он', 'она', 'они', 'всё', 'все', 'это', 'где', 'там', 'тут',
    'уже', 'ещё', 'еще', 'вот', 'или', 'да', 'но', 'про', 'при', 'для', 'без', 'потому',
    'привет', 'спасибо', 'доброе', 'добрый', 'доброй', 'спокойной',
    'thank', 'thanks', 'good', 'how', 'what', 'where', 'when', 'why', 'you', 'we', 'they', 'i', 'to', 'in', 'on'
  ]);

  const CURATED_FUSED_CORRECTIONS = Object.freeze({
    ниочем: 'ни о чём',
    низачто: 'ни за что',
    нипричем: 'ни при чём',
    непричем: 'ни при чём',
    другдруга: 'друг друга',
    другдругу: 'друг другу',
    потомучот: 'потому что',
    потомучьо: 'потому что',
    потомкчто: 'потому что',
    вобщем: 'в общем',
    вообщем: 'в общем',
    вопщем: 'в общем',
    врятли: 'вряд ли',
    врядли: 'вряд ли',
    всеравно: 'всё равно',
    всеже: 'всё же',
    полюбому: 'по-любому',
    причом: 'причём',
    тожесамое: 'то же самое',
    втечении: 'в течение',
    впринципе: 'в принципе',
    вцелом: 'в целом',
    какбудто: 'как будто',
    напротяжении: 'на протяжении',
    изза: 'из-за'
  });

  const CURATED_FUSED_SMART_SPLITS = Object.freeze({
    idont: "I don't",
    icant: "I can't",
    iwont: "I won't",
    ididnt: "I didn't",
    youcant: "you can't",
    youdont: "you don't",
    wedont: "we don't",
    theydont: "they don't",
    hedoesnt: "he doesn't",
    shedoesnt: "she doesn't",
    itdoesnt: "it doesn't",
    thankyou: 'thank you',
    goodmorning: 'good morning',
    goodnight: 'good night',
    howareyou: 'how are you',
    seeyou: 'see you',
    letmeknow: 'let me know',
    какдела: 'как дела',
    доброеутро: 'доброе утро',
    добрыйдень: 'добрый день',
    добрыйвечер: 'добрый вечер',
    спокойнойночи: 'спокойной ночи',
    незнаю: 'не знаю',
    янезнаю: 'я не знаю',
    всехорошо: 'всё хорошо',
    небуду: 'не буду',
    нехочу: 'не хочу',
    ненадо: 'не надо',
    потомучто: 'потому что',
    есличто: 'если что',
    можетбыть: 'может быть',
    насамомделе: 'на самом деле',
    досвидания: 'до свидания'
  });

  const EN_SPLIT_RIGHT_APOSTROPHE = Object.freeze({
    dont: "don't",
    cant: "can't",
    wont: "won't",
    didnt: "didn't",
    doesnt: "doesn't",
    wouldnt: "wouldn't",
    couldnt: "couldn't",
    shouldnt: "shouldn't",
    youre: "you're",
    theyre: "they're",
    isnt: "isn't",
    arent: "aren't",
    wasnt: "wasn't",
    werent: "weren't"
  });

  const INTENTIONAL_REPEAT_WORDS = new Set([
    'да', 'нет', 'ну', 'ха', 'хи', 'хе', 'ой', 'ай', 'ах', 'ох', 'ух', 'эй',
    'очень', 'чуть', 'еле', 'вот', 'так', 'там', 'тут', 'уже', 'ещё', 'еще',
    'всё', 'все', 'тихо', 'скорее', 'быстрее', 'дальше', 'больше', 'меньше',
    'ладно', 'хорошо', 'пока', 'привет', 'спасибо', 'извини', 'ура', 'стой',
    'подожди', 'давай', 'ни', 'ага', 'угу', 'ммм', 'эх',
    'no', 'yes', 'ha', 'he', 'oh', 'ah', 'ok', 'okay', 'very', 'so', 'really',
    'bye', 'hey', 'wait', 'please', 'that', 'had', 'can'
  ]);

  const RU_STRICT_FINITE_SUBJECTS = new Set(['он', 'она', 'оно', 'они']);
  const RU_DATIVE_IMPERSONAL_SUBJECTS = new Set(['мне', 'тебе', 'ему', 'ей', 'нам', 'вам', 'им']);
  const RU_DATIVE_IMPERSONAL_TSYA = new Set([
    'нравиться', 'кажеться', 'хочеться', 'придеться', 'придёться', 'удасться', 'получиться'
  ]);
  const RU_STRICT_INF_TRIGGERS = new Set([
    'хочу', 'хотим', 'хотите', 'буду', 'будем', 'будете',
    'стал', 'стала', 'стали', 'начал', 'начала', 'начали',
    'решил', 'решила', 'решили', 'попробую', 'постараюсь', 'собираюсь', 'планирую',
    'надо', 'нужно', 'нельзя'
  ]);

  const RU_VOWEL_SUBS = Object.freeze({
    'а|о': 0.42,
    'о|а': 0.42,
    'е|и': 0.42,
    'и|е': 0.42,
    'е|я': 0.45,
    'я|е': 0.45,
    'и|я': 0.48,
    'я|и': 0.48,
    'а|я': 0.48,
    'я|а': 0.48,
    'ы|и': 0.45,
    'и|ы': 0.45
  });

  const RU_CONS_SUBS = Object.freeze({
    'б|п': 0.45, 'п|б': 0.45,
    'в|ф': 0.45, 'ф|в': 0.45,
    'г|к': 0.45, 'к|г': 0.45,
    'д|т': 0.45, 'т|д': 0.45,
    'ж|ш': 0.45, 'ш|ж': 0.45,
    'з|с': 0.45, 'с|з': 0.45,
    'ч|ш': 0.42, 'ш|ч': 0.42,
    'щ|ш': 0.48, 'ш|щ': 0.48
  });

  const RU_SUB_COST_MAP = Object.create(null);
  (function initRuSubCostMap() {
    const sources = [RU_VOWEL_SUBS, RU_CONS_SUBS];
    for (let s = 0; s < sources.length; s += 1) {
      const src = sources[s];
      const keys = Object.keys(src);
      for (let i = 0; i < keys.length; i += 1) {
        const parts = keys[i].split('|');
        const a = parts[0];
        const b = parts[1];
        if (!RU_SUB_COST_MAP[a]) RU_SUB_COST_MAP[a] = Object.create(null);
        RU_SUB_COST_MAP[a][b] = src[keys[i]];
      }
    }
  })();

  function getRegistry(registry) {
    return registry || root.T9_LANGUAGE_REGISTRY;
  }

  function buildFoldConfig(registry) {
    const reg = getRegistry(registry);
    const foldMap = Object.create(null);
    if (reg && Array.isArray(reg.languages)) {
      for (let i = 0; i < reg.languages.length; i += 1) {
        const fm = reg.languages[i].foldMap;
        if (fm) {
          const keys = Object.keys(fm);
          for (let k = 0; k < keys.length; k += 1) {
            foldMap[keys[k]] = fm[keys[k]];
          }
        }
      }
    }
    const keys = Object.keys(foldMap);
    const foldRe = keys.length > 0 ? new RegExp(`[${keys.join('')}]`, 'g') : null;
    const singleFrom = keys.length === 1 ? keys[0] : '';
    const singleTo = keys.length === 1 ? foldMap[keys[0]] : '';
    return { foldMap, foldRe, singleFrom, singleTo };
  }

  function normalizeWithFold(str, foldCfg) {
    if (!str || !foldCfg || !foldCfg.foldRe) return str;
    if (foldCfg.singleFrom) {
      return str.indexOf(foldCfg.singleFrom) === -1 ? str : str.replace(foldCfg.foldRe, foldCfg.singleTo);
    }
    return str.replace(foldCfg.foldRe, (ch) => foldCfg.foldMap[ch] || ch);
  }

  function isAllUppercaseToken(token) {
    if (!token || token.length < 2) return false;
    return token === token.toUpperCase() && token !== token.toLowerCase();
  }

  function isMixedCaseToken(token) {
    if (!token || isAccidentalDoubleCaps(token)) return false;
    if (!/[a-zа-яё]/.test(token) || !/[A-ZА-ЯЁ]/.test(token)) return false;
    // Внутренние заглавные (VSCode, YouTube, iPhone, MacBook) отличают mixed-case
    // от обычного TitleCase и от заглавной буквы в токене с пунктуацией.
    return /[A-ZА-ЯЁ]/.test(token.slice(1));
  }

  function isTitleCaseToken(token) {
    return Boolean(token && /^[A-ZА-ЯЁ][a-zа-яё]{2,}$/.test(token));
  }

  function isProtectedTechnicalToken(token) {
    if (!token) return false;
    // Идентификаторы, версии, API-имена, e-mail/URL-фрагменты, апострофы и цифры.
    if (/[0-9_+#&@\\/:'’]/.test(token)) return true;
    // Точка внутри/в начале технического имени (Node.js, .NET), но не одиночная
    // завершающая пунктуация вроде "gtycb." при смене раскладки.
    if (/(?:^|[A-Za-zА-Яа-я0-9])\.[A-Za-zА-Яа-я0-9]/.test(token)) return true;
    // Смешанная кириллица+латиница внутри одного токена (DevOps-инженер, web-разработка).
    if (/[A-Za-z]/.test(token) && /[А-Яа-яЁё]/.test(token)) return true;
    // Латиница/цифры с дефисом (usb-c, wi-fi, e-mail) — технические обозначения.
    if (/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+$/.test(token)) return true;
    return false;
  }

  function isProtectedUppercaseToken(token) {
    return isAllUppercaseToken(token) || (Boolean(token) && /^[A-Z]{2,}'?s$/.test(token));
  }

  const DOUBLE_CAPS_BRAND_EXCEPTIONS = new Set(['ВКонтакте', 'МВидео']);

  function isAccidentalDoubleCaps(rawToken) {
    if (!rawToken || rawToken.length < 3) return false;
    if (DOUBLE_CAPS_BRAND_EXCEPTIONS.has(rawToken)) return false;
    return /^[А-ЯЁ]{2}[а-яё]+$/.test(rawToken) || /^[A-Z]{2}[a-z]{2,}$/.test(rawToken);
  }

  function isMidSentenceProperNoun(rawToken, prevLower) {
    return Boolean(prevLower && rawToken && /^[А-ЯЁA-Z][а-яёa-z]{2,}$/.test(rawToken));
  }

  function getCacheKeyWord(trimmedRaw, lowerQuery) {
    return trimmedRaw && trimmedRaw !== lowerQuery ? trimmedRaw : lowerQuery;
  }

  function getKeyDistance(chA, chB, lang) {
    const map = lang && lang.keyPositions ? lang.keyPositions : null;
    if (!map) return 5;
    const pA = map[chA];
    const pB = map[chB];
    if (!pA || !pB) return 5;
    return Math.hypot(pA[0] - pB[0], pA[1] - pB[1]);
  }

  function hashCodesSkip(codes, len, skip1, skip2) {
    let h1 = 2166136261 | 0;
    let h2 = 5381 | 0;
    for (let i = 0; i < len; i += 1) {
      if (i === skip1 || i === skip2) continue;
      const c = codes[i];
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = (Math.imul(h2, 33) ^ c) | 0;
    }
    return (h1 ^ Math.imul(h2, 2246822519)) >> 1;
  }

  function hashSliceSkip(str, len, skip1, skip2) {
    let h1 = 2166136261 | 0;
    let h2 = 5381 | 0;
    for (let i = 0; i < len; i += 1) {
      if (i === skip1 || i === skip2) continue;
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = (Math.imul(h2, 33) ^ c) | 0;
    }
    return (h1 ^ Math.imul(h2, 2246822519)) >> 1;
  }

  function ruPhoneticKey(str) {
    if (!str || str.length < 2) return str;
    let s = str.replace(/(.)\1+/g, '$1');
    s = s.replace(/ться$/g, 'ца').replace(/тся$/g, 'ца');
    s = s
      .replace(/вств/g, 'ств')
      .replace(/стн/g, 'сн')
      .replace(/здн/g, 'зн')
      .replace(/рдц/g, 'рц')
      .replace(/лнц/g, 'нц')
      .replace(/чт/g, 'шт')
      .replace(/чн/g, 'шн')
      .replace(/[сз]ч/g, 'щ')
      .replace(/([аеёиоуыэюя])й([бвгджзклмнпрстфхцчшщ])/g, '$1$2');

    let out = '';
    for (let i = 0; i < s.length; i += 1) {
      let ch = s[i];
      if (ch === 'ь' || ch === 'ъ') continue;
      if (ch === 'о') ch = 'а';
      else if (ch === 'ё' || ch === 'и' || ch === 'я' || ch === 'ы' || ch === 'э') ch = 'е';
      else if (ch === 'б') ch = 'п';
      else if (ch === 'в') ch = 'ф';
      else if (ch === 'г') ch = 'к';
      else if (ch === 'д') ch = 'т';
      else if (ch === 'ж') ch = 'ш';
      else if (ch === 'з') ch = 'с';
      if (out.length === 0 || out[out.length - 1] !== ch) {
        out += ch;
      }
    }
    return out;
  }

