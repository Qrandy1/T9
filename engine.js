// @generated from src/engine/* — edit modules in src/engine/ and run "node build.js assemble"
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
  /**
   * Централизованная таблица всех числовых коэффициентов, порогов и весов скоринга ядра T9.
   * Каждый ключ снабжён однострочным комментарием «что делает».
   * В горячих циклах читать нужные поля в локальные `const` до входа в цикл.
   */
  const T9_WEIGHTS = Object.freeze({
    // === 1. collectPrefixMatches: N-граммный контекст, тема, грамматика и skip-глаголы ===
    PREFIX_TOPIC_MAX_WORDS: 32, // Макс. число тематических слов, учитываемых в prefix-скоринге
    PREFIX_RECENCY_HALF_LIFE_DAYS: 30, // Период полураспада свежести пользовательских биграмм/триграмм (дни)
    PREFIX_RECENCY_FLOOR: 0.45, // Нижняя граница коэффициента свежести пользовательских N-грамм
    PREFIX_CTX_USER_TRI_MULT_BASE: 25, // Базовый множитель пользовательской триграммы
    PREFIX_CTX_USER_TRI_MULT_CAP: 35, // Потолок добавки множителя пользовательской триграммы от повторов
    PREFIX_CTX_USER_TRI_MULT_LOG2: 18, // Коэффициент log2(freq+1) для множителя пользовательской триграммы
    PREFIX_CTX_USER_TRI_FLOOR_BASE: 500000, // Базовый нижний порог (floor) пользовательской триграммы
    PREFIX_CTX_USER_TRI_FLOOR_CAP: 700000, // Потолок добавки к floor пользовательской триграммы от повторов
    PREFIX_CTX_USER_TRI_FLOOR_LOG2: 320000, // Коэффициент log2(freq+1) для floor пользовательской триграммы
    PREFIX_CTX_STARTER_TRI_MULT: 32, // Множитель стартовой разговорной триграммы
    PREFIX_CTX_STARTER_TRI_FLOOR: 650000, // Нижний порог (floor) стартовой разговорной триграммы
    PREFIX_CTX_CORPUS_TRI_MULT_BASE: 18, // Базовый множитель корпусной триграммы
    PREFIX_CTX_CORPUS_TRI_MULT_CAP: 22, // Потолок добавки множителя корпусной триграммы
    PREFIX_CTX_CORPUS_TRI_MULT_LOG10: 12, // Коэффициент log10(freq+1) для корпусной триграммы
    PREFIX_CTX_CORPUS_TRI_FLOOR: 450000, // Нижний порог (floor) корпусной триграммы
    PREFIX_CTX_USER_BI_REPEAT_MULT_BASE: 14, // Базовый множитель повторяющейся (>=2) пользовательской биграммы
    PREFIX_CTX_USER_BI_REPEAT_MULT_CAP: 14, // Потолок добавки множителя повторяющейся пользовательской биграммы
    PREFIX_CTX_USER_BI_REPEAT_MULT_LOG2: 5, // Коэффициент log2(cnt+1) для повторяющейся пользовательской биграммы
    PREFIX_CTX_USER_BI_SINGLE_MULT: 9, // Множитель однократной пользовательской биграммы
    PREFIX_CTX_USER_BI_REPEAT_FLOOR: 520000, // Нижний порог (floor) повторяющейся пользовательской биграммы
    PREFIX_CTX_USER_BI_SINGLE_FLOOR: 160000, // Нижний порог (floor) однократной пользовательской биграммы
    PREFIX_CTX_STARTER_BI_MULT: 9, // Множитель стартовой разговорной биграммы
    PREFIX_CTX_CORPUS_BI_MULT_BASE: 3.5, // Базовый множитель корпусной биграммы
    PREFIX_CTX_CORPUS_BI_MULT_CAP: 9, // Потолок добавки множителя корпусной биграммы
    PREFIX_CTX_CORPUS_BI_MULT_LOG10: 4.5, // Коэффициент log10(freq+1) для корпусной биграммы
    PREFIX_TOPIC_DIRECT_MULT: 3.5, // Множитель прямого совпадения кандидата со словом из текущей темы
    PREFIX_TOPIC_DIRECT_FLOOR: 45000, // Нижний порог (floor) кандидата из текущей темы
    PREFIX_MORPH_SOURCE_MIN_MULT: 1.05, // Порог грамматического множителя для пометки источника 'morph'
    PREFIX_GRAMMAR_HARD_PENALTY_MAX: 0.25, // Порог жёсткого грамматического штрафа (POS и сильный падежный конфликт), действующего поверх биграммы
    PREFIX_GRAMMAR_EN_ART_PENALTY_MAX: 0.35, // Порог штрафа несогласованного артикля a/an поверх биграммы
    PREFIX_GRAMMAR_WITH_BI_POS_DAMP: 0.45, // Смягчение положительного грамматического множителя при наличии биграммы
    PREFIX_GRAMMAR_WITH_BI_NEG_FLOOR: 0.45, // Нижний ограничитель грамматического штрафа при наличии биграммы
    PREFIX_SKIP_GOV_MIN_SEM_MULT: 1.16, // Мин. семантический множитель для усиления skip-биграммы от управляющего слова
    PREFIX_SKIP_GOV_WITH_CTX_MULT: 1.55, // Множитель skip-биграммы от управляющего слова при наличии локального контекста
    PREFIX_SKIP_GOV_NO_CTX_MULT: 2.35, // Множитель skip-биграммы от управляющего слова без локального контекста
    PREFIX_STRONG_TRI_SEM_DAMP: 0.25, // Смягчение семантического буста для сильных user/starter триграмм

    // === 2. collectPrefixMatches: лимиты сканирования, userDict, Session Vocab и semantic floor ===
    PREFIX_HOT_EARLY_STOP_FACTOR: 3, // Множитель limit для ранней остановки сканирования hotShortBuckets без контекста
    PREFIX_DIRECT_SCAN_MAX_SPAN: 96, // Макс. размер диапазона префикса для полного прохода без отбора top-K
    PREFIX_SCAN_KEEP_CTX_FACTOR: 8, // Множитель limit для буфера top-K при наличии контекста/семантики
    PREFIX_SCAN_KEEP_CTX_MIN: 64, // Мин. размер буфера top-K при наличии контекста/семантики
    PREFIX_SCAN_KEEP_PLAIN_FACTOR: 5, // Множитель limit для буфера top-K без контекста
    PREFIX_SCAN_KEEP_PLAIN_MIN: 32, // Мин. размер буфера top-K без контекста
    PREFIX_SCAN_PRUNE_SEM_FACTOR: 2, // Запас сырого скора при отсечении кандидатов с семантикой (без prevWord)
    PREFIX_SCAN_PRUNE_PREV_FACTOR: 6, // Запас сырого скора при отсечении кандидатов при наличии prevWord
    PREFIX_SCAN_CTX_PRELIM_MULT: 5.5, // Предварительный множитель ctxLookup во время отбора top-K по диапазону
    PREFIX_USER_INFLECT_PRIMARY_MULT: 1.50, // Множитель основной просклонённой формы слова из userDict
    PREFIX_USER_INFLECT_SECONDARY_MULT: 1.28, // Множитель вторичной просклонённой формы слова из userDict
    PREFIX_TOPIC_OOV_BASE_FREQ: 5000, // Базовый вес слова из текущей темы, отсутствующего в основном словаре
    PREFIX_SESSION_MAX_WORDS: 16, // Макс. число терминов Session Vocabulary, проверяемых на префикс
    PREFIX_SESSION_BASE_LEN3: 68000, // Базовый вес термина Session Vocabulary при длине префикса >= 3
    PREFIX_SESSION_BASE_LEN2: 44000, // Базовый вес термина Session Vocabulary при длине префикса == 2
    PREFIX_SESSION_BASE_LEN1: 18000, // Базовый вес термина Session Vocabulary при длине префикса == 1
    PREFIX_SESSION_COUNT_STEP: 4500, // Прибавка веса термина Session Vocabulary за каждое упоминание на странице
    PREFIX_SESSION_COUNT_CAP: 24000, // Потолок прибавки веса Session Vocabulary от частоты на странице
    PREFIX_SESSION_PROPER_BONUS: 9000, // Бонус за имя собственное / CamelCase в Session Vocabulary
    PREFIX_SESSION_INFLECT_MULT: 1.55, // Множитель просклонённой формы русского термина из Session Vocabulary
    PREFIX_SEM_FLOOR_CAND_CAP: 8, // Макс. число семантических кандидатов для инъекции на коротких префиксах (<=2)
    PREFIX_SEM_FLOOR_RU_STRONG_SLOT_CAP: 16, // Дополнительные кандидаты для согласования в сильном русском слоте
    PREFIX_SEM_FLOOR_VERB_COS_MIN: 0.30, // Мин. косинус Verb->Object для учёта в семантическом пороге
    PREFIX_SEM_FLOOR_VERB_COS_SLOPE: 0.45, // Наклон бонуса косинуса Verb->Object в семантическом пороге
    PREFIX_SEM_FLOOR_VERB_BONUS_CAP: 0.18, // Потолок косинусного бонуса Verb->Object в семантическом пороге
    PREFIX_SEM_FLOOR_SKIP_GOV_ADD: 0.10, // Прибавка к эффективному косинусу при совпадении со skip-биграммой глагола
    PREFIX_SEM_FLOOR_VERB_TOTAL_CAP: 0.24, // Общий потолок добавки к косинусу (Verb->Object + skipGov)
    PREFIX_SEM_FLOOR_PROTECTED_CAP_RATIO: 0.92, // Доля от мин. защищённого контекстного скора (потолок semantic floor)
    PREFIX_SEM_FLOOR_GRAMMAR_MIN: 0.45, // Мин. грамматический множитель кандидата для допуска в semantic floor
    PREFIX_SEM_FLOOR_GRAMMAR_POS_DAMP: 0.35, // Смягчение положительного грамматического множителя в semantic floor
    PREFIX_SEM_FLOOR_FREQ_BASE: 0.72, // Базовый частотный коэффициент в semantic floor
    PREFIX_SEM_FLOOR_FREQ_LOG10: 0.09, // Наклон log10(freq) в частотном коэффициенте semantic floor
    PREFIX_SEM_FLOOR_FREQ_CAP: 1.08, // Потолок частотного коэффициента в semantic floor
    PREFIX_SEM_FLOOR_FREQ_MIN_VAL: 10, // Нижнее ограничение аргумента log10 для базовой частоты в semantic floor
    PREFIX_SEM_FLOOR_A1_GRAMMAR_STRONG: 1.5, // Порог сильной грамматики лидера #1 (и кандидата) в semantic floor
    PREFIX_SEM_FLOOR_A1_GRAMMAR_RATIO: 0.85, // Доля грамматики лидера #1, ниже которой лидер считается грамматически защищённым
    PREFIX_SEM_FLOOR_A1_GRAMMAR_WRONG: 0.7, // Порог слабой грамматики лидера #1, позволяющий обойти его по семантике
    PREFIX_SEM_FLOOR_STRONG_MARGIN_TOPICS: 3, // Мин. число отличимых слов темы для режима strongSemMargin
    PREFIX_SEM_FLOOR_STRONG_MARGIN_FREQ: 300, // Мин. частота кандидата для режима strongSemMargin
    PREFIX_SEM_FLOOR_STRONG_MARGIN_COS: 0.50, // Мин. эффективный косинус для режима strongSemMargin (калибровано под neural_lm)
    PREFIX_SEM_FLOOR_STRONG_MARGIN_DELTA: 0.16, // Мин. отрыв по косинусу от лидера #1 для режима strongSemMargin
    PREFIX_SEM_FLOOR_A1_SEM_WEAK_MAX: 1.15, // Порог слабого семантического буста лидера #1 в semantic floor
    PREFIX_SEM_FLOOR_L2_HIGH_COS: 0.52, // Порог высокого косинуса (len==2, открытый лидер)
    PREFIX_SEM_FLOOR_L2_HIGH_SPAN: 0.18, // Диапазон интерполяции высокого косинуса (len==2)
    PREFIX_SEM_FLOOR_L2_HIGH_LO: 1.00, // Нижняя доля a1 при высоком косинусе (len==2)
    PREFIX_SEM_FLOOR_L2_HIGH_HI: 1.24, // Верхняя доля a1 при высоком косинусе (len==2)
    PREFIX_SEM_FLOOR_L2_MID_COS: 0.44, // Порог среднего косинуса (len==2, открытый лидер)
    PREFIX_SEM_FLOOR_L2_MID_SPAN: 0.10, // Диапазон интерполяции среднего косинуса (len==2)
    PREFIX_SEM_FLOOR_L2_MID_A2_RATIO: 1.15, // Доля a2 для верхней границы среднего косинуса (len==2)
    PREFIX_SEM_FLOOR_L2_MID_A1_RATIO: 0.96, // Доля a1 для верхней границы среднего косинуса (len==2)
    PREFIX_SEM_FLOOR_L2_A3_RATIO: 1.05, // Доля a3 для нижней/средней границы semantic floor
    PREFIX_SEM_FLOOR_L2_LOW_COS: 0.34, // Нижняя граница косинуса в semantic floor (len==2)
    PREFIX_SEM_FLOOR_L2_LOW_SPAN: 0.10, // Диапазон интерполяции низкого косинуса (len==2)
    PREFIX_SEM_FLOOR_L2_A4_RATIO: 0.85, // Доля a4 для нижней границы semantic floor (len==2)
    PREFIX_SEM_FLOOR_L2_MARGIN_SPAN: 0.22, // Диапазон интерполяции для ветки strongSemMargin (len==2)
    PREFIX_SEM_FLOOR_L2_MARGIN_LO: 1.02, // Нижняя доля a1 для ветки strongSemMargin (len==2)
    PREFIX_SEM_FLOOR_L2_MARGIN_HI: 1.22, // Верхняя доля a1 для ветки strongSemMargin (len==2)
    PREFIX_SEM_FLOOR_L2_GUARDED_SPAN: 0.32, // Диапазон интерполяции при защищённом/биграммном лидере (len==2)
    PREFIX_SEM_FLOOR_L2_GUARDED_A1_CAP: 0.94, // Потолок доли a1 при защищённом/биграммном лидере (len==2)
    PREFIX_SEM_FLOOR_L2_BI_A2_RATIO: 1.18, // Доля a2 при биграммном лидере со слабой семантикой (len==2)
    PREFIX_SEM_FLOOR_L2_OTHER_A2_RATIO: 1.15, // Доля a2 в прочих защищённых случаях (len==2)
    PREFIX_SEM_FLOOR_STATIC_COS_BASE: 0.32, // Базовый косинус для абсолютного (статического) semantic floor (len==2)
    PREFIX_SEM_FLOOR_STATIC_SCALE_EN: 120000, // Масштаб статического semantic floor для EN
    PREFIX_SEM_FLOOR_STATIC_SCALE_RU: 45000, // Масштаб статического semantic floor для RU
    PREFIX_SEM_FLOOR_L1_COS_BASE: 0.44, // Базовый косинус для semantic floor на 1-буквенном префиксе
    PREFIX_SEM_FLOOR_L1_COS_SPAN: 0.28, // Диапазон интерполяции косинуса на 1-буквенном префиксе
    PREFIX_SEM_FLOOR_L1_A4_RATIO: 0.75, // Доля a4 для нижней границы semantic floor (len==1)
    PREFIX_SEM_FLOOR_L1_A3_RATIO: 1.05, // Доля a3 для верхней границы semantic floor (len==1)
    PREFIX_SEM_FLOOR_L1_A2_CAP: 0.96, // Потолок доли a2 для semantic floor (len==1)

    // === 3. collectPrefixMatches: нейрореранкер ===
    PREFIX_NEURAL_RESCUE_CAP: 8, // Макс. число нейро-кандидатов из префиксного бакета (len<=2)
    PREFIX_NEURAL_TEMPERATURE: 1.0, // Температура логитов нейросети в prefix-реранкинге
    PREFIX_NEURAL_BASE_RERANK_K: 18, // Число базовых кандидатов, передаваемых в нейрореранкер
    PREFIX_NEURAL_RESCUED_ADD_MAX: 6, // Макс. число подкачанных нейро-кандидатов, добавляемых к rerank-списку
    PREFIX_NEURAL_TOP_STRONG_SEM_MIN: 1.38, // Порог сильной семантической опоры у лидера #1
    PREFIX_NEURAL_DEF_MAX_BOOST: 3.2, // Базовый макс. множитель нейросети (len>=3, обычный контекст)
    PREFIX_NEURAL_DEF_MIN_PEN: 0.48, // Базовый мин. штрафной множитель нейросети (len>=3, обычный контекст)
    PREFIX_NEURAL_DEF_ZGAIN: 1.05, // Базовая чувствительность z-score нейросети (len>=3, обычный контекст)
    PREFIX_NEURAL_WEAK_MAX_BOOST: 1.80, // Макс. множитель нейросети при слабом 1-словном контексте без темы
    PREFIX_NEURAL_WEAK_MIN_PEN: 0.72, // Мин. штрафной множитель нейросети при слабом 1-словном контексте без темы
    PREFIX_NEURAL_WEAK_ZGAIN: 0.85, // Чувствительность z-score при слабом 1-словном контексте без темы
    PREFIX_NEURAL_SHORT_OPEN_MAX_BOOST: 7.5, // Макс. множитель нейросети на len<=2 при богатом контексте или открытом лидере
    PREFIX_NEURAL_SHORT_OPEN_MIN_PEN: 0.24, // Мин. штрафной множитель нейросети на len<=2 при богатом контексте или открытом лидере
    PREFIX_NEURAL_SHORT_OPEN_ZGAIN: 1.20, // Чувствительность z-score на len<=2 при богатом контексте или открытом лидере
    PREFIX_NEURAL_SHORT_GUARD_MAX_BOOST: 3.6, // Макс. множитель нейросети на len<=2 при защищённом лидере
    PREFIX_NEURAL_SHORT_GUARD_MIN_PEN: 0.46, // Мин. штрафной множитель нейросети на len<=2 при защищённом лидере
    PREFIX_NEURAL_SHORT_GUARD_ZGAIN: 1.05, // Чувствительность z-score на len<=2 при защищённом лидере
    PREFIX_NEURAL_RICH_MAX_BOOST: 4.2, // Макс. множитель нейросети на len>=3 при богатом контексте (3+ слов)
    PREFIX_NEURAL_RICH_MIN_PEN: 0.38, // Мин. штрафной множитель нейросети на len>=3 при богатом контексте (3+ слов)
    PREFIX_NEURAL_RICH_ZGAIN: 1.10, // Чувствительность z-score на len>=3 при богатом контексте (3+ слов)
    PREFIX_NEURAL_PROTECTED_CAP_RATIO: 0.94, // Потолок скора нейро-кандидатов относительно защищённого контекста
    PREFIX_NEURAL_PERSONAL_TOP_CAP_RATIO: 0.95, // Потолок скора нейро-кандидатов, если лидер #1 персонально защищён
    PREFIX_NEURAL_LEADER_RU_GRAMMAR_MIN: 0.55, // Мин. русская грамматика для выбора лучшего нейро-лидера
    PREFIX_NEURAL_SEM_UNBLOCK_FEW_TOPICS_GAP: 4.0, // Отрыв логита для обхода тематического лидера при <3 словах темы и богатом контексте
    PREFIX_NEURAL_SEM_UNBLOCK_LARGE_GAP: 6.0, // Отрыв логита для обхода тематического лидера при богатом контексте
    PREFIX_NEURAL_SEM_UNBLOCK_TOP0_MAX_LOGIT: 9.0, // Макс. логит лидера #1, допускающий его обход по большому отрыву
    PREFIX_NEURAL_PERSONAL_POS_DAMP: 0.15, // Смягчение положительного нейромножителя для персональных слов
    PREFIX_NEURAL_PERSONAL_SYNERGY_DAMP: 0.45, // Смягчение нейро-подтверждения для слов из userDict и Session Vocabulary (без штрафа)
    PREFIX_NEURAL_STARTER_TRI_MIN_MULT: 0.92, // Нижний зажим нейромножителя для стартовых триграмм
    PREFIX_NEURAL_STARTER_TRI_MAX_MULT: 1.25, // Верхний зажим нейромножителя для стартовых триграмм
    PREFIX_NEURAL_RU_MORPH_BLOCK_BELOW: 0.45, // Порог русской морфологии, ниже которого нейро-буст обнуляется
    PREFIX_NEURAL_RU_MORPH_DAMP_BELOW: 0.85, // Порог русской морфологии, ниже которого нейро-буст ослабляется
    PREFIX_NEURAL_RU_MORPH_DAMP_FACTOR: 0.25, // Коэффициент ослабления нейро-буста при слабой русской морфологии
    PREFIX_NEURAL_RU_MORPH_PROTECT_AT: 1.65, // Порог сильной русской морфологии, защищающий от нейро-штрафа
    PREFIX_NEURAL_RU_MORPH_PEN_FLOOR: 0.82, // Нижний предел нейромножителя для морфологически сильного кандидата
    PREFIX_NEURAL_SEM_PROTECT_AT: 1.42, // Порог сильного семантического буста, защищающий от нейро-штрафа
    PREFIX_NEURAL_SEM_PEN_FLOOR: 0.86, // Нижний предел нейромножителя для семантически сильного кандидата
    PREFIX_NEURAL_NON_TOPIC_SEM_MAX: 1.12, // Порог нетематического слова при сильной теме у лидера #1
    PREFIX_NEURAL_NON_TOPIC_BOOST_CAP: 1.30, // Потолок нейро-буста для нетематического кандидата при сильном тематическом лидере
    PREFIX_NEURAL_MICRO_LOGIT_GUARD: 0.85, // Мин. разница логитов на 1-словном контексте для переворота тематического лидера
    PREFIX_NEURAL_SOURCE_MIN_MULT: 1.05, // Порог нейромножителя для пометки источника 'neural'
    PREFIX_NEURAL_OVERRIDE_MARGIN_MIN: 1.6, // Мин. отрыв лучшего нейро-логита от 2-го для обхода незащищённого лидера
    PREFIX_NEURAL_OVERRIDE_GAP_OPEN: 2.2, // Мин. отрыв лучшего нейро-логита от #1 для обхода незащищённого лидера
    PREFIX_NEURAL_OVERRIDE_GAP_BI2: 3.4, // Мин. отрыв нейро-логита для обхода 1-словной корпусной биграммы при 2+ словах слева
    PREFIX_NEURAL_OVERRIDE_GAP_RICH: 2.6, // Мин. отрыв лучшего нейро-логита от #1 при богатом контексте (3+ слов)
    PREFIX_NEURAL_OVERRIDE_POST_GAP: 1.5, // Мин. отрыв лучшего нейро-логита от пост-лидера для применения floor
    PREFIX_NEURAL_OVERRIDE_STRONG_LEAD: 2.8, // Порог сильного отрыва нейро-лидера для повышенного floor
    PREFIX_NEURAL_OVERRIDE_FLOOR_STRONG: 1.12, // Множитель floor при сильном отрыве нейро-лидера
    PREFIX_NEURAL_OVERRIDE_FLOOR_NORMAL: 1.03, // Множитель floor при обычном отрыве нейро-лидера

    // === 4. collectFuzzyPrefixMatches: бюджет и скоринг опечаток в префиксе ===
    FUZZY_PREFIX_KEY_NEIGHBOR_MAX_DIST: 1.15, // Макс. евклидово расстояние клавиш для таблицы соседей в fuzzy-префиксе
    FUZZY_PREFIX_KEY_NEIGHBOR_MAX_COUNT: 4, // Макс. число ближайших клавиш-соседей на букву в fuzzy-префиксе
    FUZZY_PREFIX_MIN_LEN: 4, // Мин. длина префикса для нечёткого префиксного поиска
    FUZZY_PREFIX_MAX_LEN: 14, // Макс. длина префикса для нечёткого префиксного поиска
    FUZZY_PREFIX_MAX_CHECKED_CANDIDATES: 3200, // Детерминированный бюджет проверенных кандидатов (~1.8 мс)
    FUZZY_PREFIX_EMERGENCY_MS: 10, // Аварийный временной предохранитель нечёткого префиксного поиска (мс)
    FUZZY_PREFIX_MAX_VARIANTS: 48, // Макс. число сгенерированных 1-edit вариантов префикса
    FUZZY_PREFIX_COST_TRANSPOSE: 0.40, // Стоимость транспозиции соседних букв в префиксе
    FUZZY_PREFIX_COST_DUP_DELETE: 0.42, // Стоимость удаления дублированной буквы в префиксе
    FUZZY_PREFIX_COST_SINGLE_DELETE: 0.78, // Стоимость удаления одиночной лишней буквы в префиксе
    FUZZY_PREFIX_COST_SUB_FIRST: 0.55, // Стоимость фонетической замены первой буквы префикса
    FUZZY_PREFIX_COST_SUB_INNER: 0.42, // Стоимость фонетической/гласной замены внутренней буквы префикса
    FUZZY_PREFIX_COST_KEY_NEIGHBOR: 0.48, // Стоимость замены на соседнюю клавишу в префиксе
    FUZZY_PREFIX_COST_MISSING_CHAR: 0.62, // Стоимость пропущенной буквы внутри префикса
    FUZZY_PREFIX_MIN_BASE_FREQ: 120, // Мин. базовая частота кандидата без буста/контекста/темы
    FUZZY_PREFIX_CTX_USER_TRI_MULT: 25, // Множитель пользовательской триграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_USER_TRI_FLOOR: 500000, // Нижний порог пользовательской триграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_STARTER_TRI_MULT: 32, // Множитель стартовой триграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_STARTER_TRI_FLOOR: 650000, // Нижний порог стартовой триграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_CORPUS_TRI_MULT: 18, // Множитель корпусной триграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_CORPUS_TRI_FLOOR: 450000, // Нижний порог корпусной триграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_USER_BI_MULT: 10, // Множитель пользовательской биграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_USER_BI_FLOOR: 160000, // Нижний порог пользовательской биграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_STARTER_BI_MULT: 9, // Множитель стартовой биграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_CORPUS_BI_BASE: 3.5, // Базовый множитель корпусной биграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_CORPUS_BI_CAP: 9, // Потолок добавки корпусной биграммы в fuzzy-префиксе
    FUZZY_PREFIX_CTX_CORPUS_BI_LOG10: 4.5, // Коэффициент log10(freq+1) корпусной биграммы в fuzzy-префиксе
    FUZZY_PREFIX_TOPIC_MULT: 3.5, // Множитель совпадения с темой в fuzzy-префиксе
    FUZZY_PREFIX_TOPIC_FLOOR: 45000, // Нижний порог совпадения с темой в fuzzy-префиксе
    FUZZY_PREFIX_EDIT_PENALTY_FLOOR: 0.25, // Нижняя граница фактора (1 - editCost * slope) в fuzzy-префиксе
    FUZZY_PREFIX_EDIT_PENALTY_SLOPE: 0.65, // Наклон штрафа от editCost в fuzzy-префиксе
    FUZZY_PREFIX_GLOBAL_DISCOUNT: 0.45, // Общий дисконт нечёткого префикса относительно точного префикса
    FUZZY_PREFIX_DIRECT_SPAN_MAX: 64, // Макс. ширина диапазона для полного перебора в probeRangeWithBudget
    FUZZY_PREFIX_SCAN_CAP_TAIL: 450, // Лимит сканирования диапазона при фильтрации по хвосту (пропущенная буква)
    FUZZY_PREFIX_SCAN_CAP_PLAIN: 320, // Лимит сканирования диапазона для обычного варианта префикса
    FUZZY_PREFIX_TOP_KEEP: 12, // Число самых частых кандидатов, оставляемых на один диапазон варианта

    // === 5. getAggressivenessThresholds: пороги режимов soft / normal / strict ===
    AGG_SOFT_MIN_FREQ_SHORT: 500, // Soft: мин. частота автозамены для коротких слов (<=4)
    AGG_SOFT_MIN_FREQ_LONG: 250, // Soft: мин. частота автозамены для длинных слов (>4)
    AGG_SOFT_MAX_COST_SHORT: 0.80, // Soft: макс. edit-стоимость для коротких слов
    AGG_SOFT_MAX_COST_LONG: 1.35, // Soft: макс. edit-стоимость для длинных слов
    AGG_SOFT_HIGH_FREQ_MAX_COST_SHORT: 0.90, // Soft: макс. edit-стоимость для частых коротких слов
    AGG_SOFT_HIGH_FREQ_MAX_COST_LONG: 1.50, // Soft: макс. edit-стоимость для частых длинных слов
    AGG_SOFT_AUTO_MIN_SCORE_SHORT: 1.15, // Soft: мин. скор автозамены для коротких слов
    AGG_SOFT_AUTO_MIN_SCORE_LONG: 0.70, // Soft: мин. скор автозамены для длинных слов
    AGG_SOFT_EXTRA_MIN_SCORE: 0.15, // Soft: мин. скор показа в доп. подсказках
    AGG_SOFT_PREFIX_DOM_FACTOR: 16, // Soft: фактор превосходства над конкурирующим префиксом
    AGG_NORMAL_MIN_FREQ_SHORT: 100, // Normal: мин. частота автозамены для коротких слов (<=4)
    AGG_NORMAL_MIN_FREQ_LONG: 50, // Normal: мин. частота автозамены для длинных слов (>4)
    AGG_NORMAL_MAX_COST_SHORT: 1.05, // Normal: макс. edit-стоимость для коротких слов
    AGG_NORMAL_MAX_COST_LONG: 1.75, // Normal: макс. edit-стоимость для длинных слов
    AGG_NORMAL_HIGH_FREQ_MAX_COST_SHORT: 1.15, // Normal: макс. edit-стоимость для частых коротких слов
    AGG_NORMAL_HIGH_FREQ_MAX_COST_LONG: 1.95, // Normal: макс. edit-стоимость для частых длинных слов
    AGG_NORMAL_AUTO_MIN_SCORE_SHORT: 0.45, // Normal: мин. скор автозамены для коротких слов
    AGG_NORMAL_AUTO_MIN_SCORE_LONG: 0.15, // Normal: мин. скор автозамены для длинных слов
    AGG_NORMAL_EXTRA_MIN_SCORE: -0.75, // Normal: мин. скор показа в доп. подсказках
    AGG_NORMAL_PREFIX_DOM_FACTOR: 4, // Normal: фактор превосходства над конкурирующим префиксом
    AGG_STRICT_MIN_FREQ_SHORT: 25, // Strict: мин. частота автозамены для коротких слов (<=4)
    AGG_STRICT_MIN_FREQ_LONG: 15, // Strict: мин. частота автозамены для длинных слов (>4)
    AGG_STRICT_MAX_COST_SHORT: 1.35, // Strict: макс. edit-стоимость для коротких слов
    AGG_STRICT_MAX_COST_LONG: 2.15, // Strict: макс. edit-стоимость для длинных слов
    AGG_STRICT_HIGH_FREQ_MAX_COST_SHORT: 1.45, // Strict: макс. edit-стоимость для частых коротких слов
    AGG_STRICT_HIGH_FREQ_MAX_COST_LONG: 2.25, // Strict: макс. edit-стоимость для частых длинных слов
    AGG_STRICT_AUTO_MIN_SCORE_SHORT: -0.50, // Strict: мин. скор автозамены для коротких слов
    AGG_STRICT_AUTO_MIN_SCORE_LONG: -1.00, // Strict: мин. скор автозамены для длинных слов
    AGG_STRICT_EXTRA_MIN_SCORE: -1.80, // Strict: мин. скор показа в доп. подсказках
    AGG_STRICT_PREFIX_DOM_FACTOR: 1.5, // Strict: фактор превосходства над конкурирующим префиксом

    // === 6. resolveSplitPairWords и findFuzzyAndLayoutCandidates: автокорректор и склейки ===
    SPLIT_MORPH_AGREE_MIN: 1.5, // Мин. морфо-согласование пары для подтверждения склейки без биграммы
    SPLIT_BG_MIN_FREQ: 40, // Мин. частота половин при подтверждении склейки биграммой
    SPLIT_EN_APOS_LEFT_MIN_FREQ: 3000, // Мин. частота левой части EN-склейки с апострофом (hedoesnt)
    SPLIT_EN_APOS_RIGHT_MIN_FREQ: 2000, // Мин. частота правой части EN-склейки с апострофом
    SPLIT_MORPH_L1_LEFT_MIN_FREQ: 50000, // Мин. частота 1-буквенной левой части морфо-склейки (кврачу)
    SPLIT_MORPH_L3_LEFT_MIN_FREQ: 10000, // Мин. частота 2-3-буквенной левой части морфо-склейки
    SPLIT_MORPH_RIGHT_MIN_FREQ: 200, // Мин. частота правой части морфо-склейки
    SPLIT_PLAIN_L1_LEFT_MIN_FREQ: 50000, // Мин. частота 1-буквенной левой части обычной склейки
    SPLIT_PLAIN_L1_RIGHT_MIN_FREQ: 3000, // Мин. частота правой части 1-буквенной обычной склейки
    SPLIT_PLAIN_L2_MIN_FREQ: 15000, // Мин. частота половин при длине части <=2 без биграммы
    SPLIT_PLAIN_L3_MIN_FREQ: 5000, // Мин. частота половин при длине части ==3 без биграммы
    SPLIT_PLAIN_LONG_MIN_FREQ: 1200, // Мин. частота половин при длине обеих частей >=4 без биграммы
    SPLIT_RANK_MIN_FREQ_WEIGHT: 0.65, // Вес log10(min(f1,f2)+1) в ранге разделения склейки
    SPLIT_RANK_GEOM_FREQ_WEIGHT: 0.35, // Вес log10(sqrt(f1*f2)+1) в ранге разделения склейки
    SPLIT_RANK_BONUS_USER_BG: 2.6, // Бонус пользовательской биграммы в ранге разделения склейки
    SPLIT_RANK_BONUS_STARTER_BG: 2.0, // Бонус стартовой биграммы в ранге разделения склейки
    SPLIT_RANK_BONUS_CORPUS_BG: 1.4, // Бонус корпусной биграммы в ранге разделения склейки
    SPLIT_RANK_BONUS_MORPH: 1.35, // Бонус морфологического подтверждения в ранге разделения склейки
    SPLIT_RANK_BONUS_EN_APOS: 1.45, // Бонус восстановления EN-апострофа в ранге разделения склейки
    FUZZY_DOUBLE_CAPS_MIN_FREQ: 100, // Мин. частота слова для автоисправления случайного ДВойного капса
    FUZZY_STRICT_YO_DEFER_MAX_FREQ: 200, // Макс. частота ё-формы, ниже которой strict-yo уступает контексту
    FUZZY_RU_SOFTSIGN_MIN_FREQ: 20, // Мин. частота формы с «ь» (-еш/-иш -> -ешь/-ишь)
    FUZZY_RU_SOFTSIGN_RATIO: 8, // Мин. превосходство частоты формы с «ь» над исходной
    FUZZY_RU_TSA_MIN_FREQ: 100, // Мин. частота глагола для исправления фонетического -тса
    FUZZY_RU_TSYA_MIN_FREQ: 50, // Мин. частота глагола для контекстной правки -тся <-> -ться
    FUZZY_RU_HYPHEN_KNOWN_MAX_FREQ: 500, // Макс. частота слитной формы для восстановления дефиса (чтото -> что-то)
    FUZZY_RU_HYPHEN_MIN_FREQ_KNOWN: 300, // Мин. частота дефисной формы, если слитная известна
    FUZZY_RU_HYPHEN_MIN_FREQ_UNKNOWN: 80, // Мин. частота дефисной формы, если слитная неизвестна
    FUZZY_RU_HYPHEN_KNOWN_RATIO: 15, // Мин. превосходство частоты дефисной формы над известной слитной
    FUZZY_REALWORD_MAX_KNOWN_SOFT: 5000, // Soft: макс. частота валидного слова для real-word замены по контексту
    FUZZY_REALWORD_MAX_KNOWN_NORMAL: 30000, // Normal/Strict: макс. частота валидного слова для real-word замены
    FUZZY_REALWORD_MIN_RATIO_SOFT: 40, // Soft: мин. кратность частоты real-word кандидата
    FUZZY_REALWORD_MIN_RATIO_NORMAL: 20, // Normal: мин. кратность частоты real-word кандидата
    FUZZY_REALWORD_MIN_RATIO_STRICT: 12, // Strict: мин. кратность частоты real-word кандидата
    FUZZY_REALWORD_MAX_COST_SOFT: 0.52, // Soft: макс. edit-стоимость real-word замены
    FUZZY_REALWORD_MAX_COST_NORMAL: 0.68, // Normal: макс. edit-стоимость real-word замены
    FUZZY_REALWORD_MAX_COST_STRICT: 0.78, // Strict: макс. edit-стоимость real-word замены
    FUZZY_REALWORD_USER_TRI_CAP: 8, // Макс. число user-триграмм для проверки real-word
    FUZZY_REALWORD_STARTER_TRI_CAP: 6, // Макс. число starter-триграмм для проверки real-word
    FUZZY_REALWORD_CORPUS_TRI_CAP: 6, // Макс. число corpus-триграмм для проверки real-word
    FUZZY_REALWORD_USER_BI_CAP: 12, // Макс. число user-биграмм для проверки real-word
    FUZZY_REALWORD_CORPUS_BI_CAP: 6, // Макс. число corpus-биграмм для проверки real-word
    FUZZY_REALWORD_TRI_HIGH_RATIO: 200, // Кратность частоты для расширенного порога стоимости по триграмме
    FUZZY_REALWORD_TRI_HIGH_FREQ: 10000, // Мин. частота для расширенного порога стоимости по триграмме
    FUZZY_REALWORD_TRI_HIGH_MAX_COST: 1.25, // Расширенный порог edit-стоимости при сильной триграмме
    FUZZY_REALWORD_STRONG_EXPECT_COST: 0.42, // Порог низкой стоимости для триграммы/стартовой пары в real-word
    FUZZY_REALWORD_USER_RATIO_FLOOR: 4, // Нижний предел кратности частоты для повторяющейся user-биграммы
    FUZZY_REALWORD_USER_RATIO_DIV: 3, // Делитель minRatio для повторяющейся user-биграммы
    FUZZY_REALWORD_STRONG_RATIO_FLOOR: 8, // Нижний предел кратности частоты для сильного ожидания
    FUZZY_REALWORD_STRONG_RATIO_MULT: 0.6, // Множитель minRatio для сильного ожидания
    FUZZY_REALWORD_MIN_CAND_STRONG: 1000, // Мин. частота кандидата при сильном ожидании real-word
    FUZZY_REALWORD_MIN_CAND_NORMAL: 2000, // Мин. частота кандидата при обычном ожидании real-word
    FUZZY_REALWORD_RANK_COST_SLOPE: 3.0, // Вес штрафа edit-стоимости в ранге real-word
    FUZZY_REALWORD_RANK_USER_BONUS: 1.0, // Бонус пользовательской N-граммы в ранге real-word
    FUZZY_REALWORD_RANK_TRI_BONUS: 0.8, // Бонус триграммы в ранге real-word
    FUZZY_OVERRIDE_RARE_MAX_FREQ: 30, // Макс. частота крайне редкого слова для override-режима
    FUZZY_OVERRIDE_RARE_RATIO: 200, // Кратность частоты кандидата в override для крайне редких слов
    FUZZY_OVERRIDE_SHORT_MAX_FREQ: 120, // Макс. частота короткого (<=4) слова для override-режима
    FUZZY_OVERRIDE_SHORT_RATIO: 1000, // Кратность частоты кандидата в override для коротких слов
    FUZZY_OVERRIDE_EN_MAX_FREQ: 125, // Макс. частота EN слова (>=5) для строгого EN override
    FUZZY_OVERRIDE_EN_RATIO: 250, // Кратность частоты кандидата в строгом EN override
    FUZZY_OVERRIDE_COMMIT_MAX_FREQ: 45, // Макс. частота длинного (>=6) слова для дописывания 1 буквы
    FUZZY_OVERRIDE_COMMIT_RATIO: 500, // Кратность частоты при дописывании 1 буквы
    FUZZY_OVERRIDE_RU_TAIL_MAX_FREQ: 1200, // Макс. частота RU слова с обрезанным хвостом (тс/дн/ьн/чн/льк)
    FUZZY_OVERRIDE_RU_TAIL_RATIO: 100, // Кратность частоты при дописывании RU обрезанного хвоста
    FUZZY_EARLY_COMPOUND_MAX_KNOWN: 2500, // Макс. частота слитного слова для раннего разделения по биграмме
    FUZZY_EARLY_COMPOUND_MIN_PAIR: 200000, // Мин. частота пары для раннего разделения валидного слова
    FUZZY_EARLY_COMPOUND_RATIO: 250, // Кратность частоты пары для раннего разделения валидного слова
    FUZZY_EARLY_LAYOUT_MAX_KNOWN: 2000, // Макс. частота валидного слова для кросс-языковой смены раскладки по prevWord
    FUZZY_EARLY_LAYOUT_MIN_HIT: 200000, // Мин. частота целевого слова при кросс-языковой смене раскладки
    FUZZY_EARLY_LAYOUT_RATIO: 40, // Кратность частоты целевого слова при кросс-языковой смене раскладки
    FUZZY_LAYOUT_MAX_COST_LONG: 1.25, // Макс. edit-стоимость опечатки внутри забытой раскладки (len>=5)
    FUZZY_LAYOUT_MAX_COST_SHORT: 0.75, // Макс. edit-стоимость опечатки внутри забытой раскладки (len<5 / редкие)
    FUZZY_LAYOUT_MIN_FREQ_LEN8: 300, // Мин. частота кандидата fuzzy-раскладки (len>=8)
    FUZZY_LAYOUT_MIN_FREQ_LEN6: 1500, // Мин. частота кандидата fuzzy-раскладки (len>=6)
    FUZZY_LAYOUT_MIN_FREQ_SHORT: 5000, // Мин. частота кандидата fuzzy-раскладки (len<6) и порог повышенной цены
    FUZZY_LAYOUT_RANK_COST_SLOPE: 2.0, // Вес штрафа edit-стоимости в ранге fuzzy-раскладки
    FUZZY_OVERRIDE_EN_MIN_EFF_FREQ: 10000, // Мин. эффективная частота кандидата в строгом EN override
    FUZZY_OVERRIDE_EN_KNOWN_SPLIT: 45, // Граница knownFreq для выбора макс. стоимости EN override
    FUZZY_OVERRIDE_EN_COST_HIGH_KNOWN: 0.45, // Макс. edit-стоимость EN override при knownFreq > 45
    FUZZY_OVERRIDE_EN_COST_LOW_KNOWN: 0.65, // Макс. edit-стоимость EN override при knownFreq <= 45
    FUZZY_OVERRIDE_MAX_COST: 0.65, // Макс. edit-стоимость в общем override-режиме
    FUZZY_OVERRIDE_LONG_MAX_COST: 0.55, // Макс. edit-стоимость в override для длинных (>=6) нефонетических слов
    FUZZY_LEN3_EDITS2_MAX_COST: 0.85, // Макс. стоимость 2-edit замены для 3-буквенного слова
    FUZZY_LEN3_EDITS2_MIN_FREQ: 2500, // Мин. частота 2-edit замены для 3-буквенного слова
    FUZZY_LEN4_EDITS2_MAX_COST: 0.90, // Макс. стоимость 2-edit замены для 4-буквенного слова
    FUZZY_LEN4_EDITS2_MIN_FREQ: 3000, // Мин. частота 2-edit замены для 4-буквенного слова
    FUZZY_SHRINK2_MIN_FREQ: 1000, // Мин. частота кандидата, короче запроса на >=2 буквы при edits>=2
    FUZZY_PROPER_MAX_COST: 0.45, // Макс. стоимость исправления слова с заглавной в середине фразы
    FUZZY_PROPER_MIN_FREQ: 40000, // Мин. частота исправления слова с заглавной в середине фразы
    FUZZY_BG_BONUS_USER_TRI: 3.0, // Лог-бонус пользовательской триграммы в fuzzy-скоре
    FUZZY_BG_BONUS_STARTER_TRI: 2.65, // Лог-бонус стартовой триграммы в fuzzy-скоре
    FUZZY_BG_BONUS_CORPUS_TRI: 2.4, // Лог-бонус корпусной триграммы в fuzzy-скоре
    FUZZY_BG_BONUS_USER_BI: 2.4, // Лог-бонус пользовательской биграммы в fuzzy-скоре
    FUZZY_BG_BONUS_STARTER_BI: 1.85, // Лог-бонус стартовой биграммы в fuzzy-скоре
    FUZZY_BG_BONUS_CORPUS_BI: 1.35, // Лог-бонус корпусной биграммы в fuzzy-скоре
    FUZZY_CTX_MULT_USER_TRI: 40, // Множитель contextFreq для пользовательской триграммы
    FUZZY_CTX_MULT_STARTER_TRI: 30, // Множитель contextFreq для стартовой триграммы
    FUZZY_CTX_MULT_CORPUS_TRI: 25, // Множитель contextFreq для корпусной триграммы
    FUZZY_CTX_MULT_USER_BI: 25, // Множитель contextFreq для пользовательской биграммы
    FUZZY_CTX_MULT_STARTER_BI: 15, // Множитель contextFreq для стартовой биграммы
    FUZZY_CTX_MULT_CORPUS_BI: 8, // Множитель contextFreq для корпусной биграммы
    FUZZY_TOPIC_MAX_COST: 0.85, // Макс. edit-стоимость для начисления тематического бонуса в fuzzy
    FUZZY_TOPIC_BONUS: 1.1, // Лог-бонус совпадения fuzzy-кандидата с текущей темой
    FUZZY_GRAMMAR_POS_CAP: 1.15, // Потолок положительного грамматического бонуса в fuzzy-скоре
    FUZZY_GRAMMAR_POS_SCALE: 1.6, // Масштаб log10(grammarMult) при положительном согласовании в fuzzy
    FUZZY_GRAMMAR_NEG_FLOOR: -1.10, // Нижний предел грамматического штрафа в fuzzy-скоре
    FUZZY_GRAMMAR_NEG_SCALE: 1.5, // Масштаб log10(grammarMult) при нарушении согласования в fuzzy
    FUZZY_PHONETIC_MIN_COST: 0.70, // Мин. стоимость для включения фонетического бонуса при edits==1
    FUZZY_PHONETIC_MIN_FREQ: 5000, // Мин. частота кандидата для фонетического бонуса
    FUZZY_PHONETIC_BONUS: 1.85, // Лог-бонус совпадения фонетического ключа RU
    FUZZY_FIRST_SAME_BONUS: 0.55, // Лог-бонус совпадения первой буквы запроса и кандидата
    FUZZY_FIRST_SWAP_BONUS: 0.25, // Лог-бонус перестановки первых двух букв
    FUZZY_PRIO_LANG_BONUS: 0.65, // Лог-бонус совпадения с приоритетным языком
    FUZZY_EN_APOS_MIN_FREQ: 5000, // Мин. частота для бонуса восстановления пропущенного EN-апострофа
    FUZZY_EN_APOS_BONUS: 0.85, // Лог-бонус точного восстановления пропущенного EN-апострофа (dont -> don't)
    FUZZY_HIGH_FREQ_COST_THRESHOLD: 20000, // Порог частоты, открывающий highFreqMaxCost
    FUZZY_SCORE_COST_SLOPE: 2.45, // Вес штрафа adjCost в итоговом fuzzy-скоре
    FUZZY_EDGE_EDIT_BONUS: 0.55, // Бонус уверенности для 1-замены в первой/последней букве при точном остальном совпадении
    FUZZY_OOV_PREFIX_DOM_FACTOR: 1.0, // Фактор доминирования префикса для уверенной 1-edit правки OOV-слова
    FUZZY_EN_RARE_SUB_FREQ: 3000, // Редкая цель при замене согласной внутри английского слова
    FUZZY_EN_RARE_SUB_GAP: 1, // Отрыв при конкурирующих одиночных правках
    FUZZY_RU_PAIR_MIN_FREQ: 2000, // Две раздельные замены внутри слова с одной соседней клавишей
    FUZZY_RU_PAIR_FAR_MIN_FREQ: 5000, // Дополнительный запас для далёкой клавиши
    FUZZY_RU_PAIR_SCORE_GAP: 1, // Отрыв от следующей отличающейся цели
    FUZZY_RU_PAIR_MIN_SCORE: 0.5, // Минимум даже при единственном кандидате
    FUZZY_VALID_FORM_LEMMA_MIN_FREQ: 10, // Мин. частота леммы для защиты корректной редкой словоформы из словаря
    FUZZY_GUARD_DISTANT_SAME_COST: 1.15, // Анти-FP: мин. стоимость дальней замены той же длины (4..6)
    FUZZY_GUARD_DISTANT_SAME_MAX_FREQ: 250000, // Анти-FP: макс. частота блокируемой дальней замены той же длины
    FUZZY_GUARD_DISTANT_SHORT_COST: 0.85, // Анти-FP: мин. стоимость укорачивания короткого (<=5) слова
    FUZZY_GUARD_DISTANT_SHORT_MAX_FREQ: 50000, // Анти-FP: макс. частота блокируемого укорачивания короткого слова
    FUZZY_GUARD_SHRINK_TINY_MAX_FREQ: 250000, // Анти-FP: макс. частота сжатия слова до <=3 букв (edits>=2)
    FUZZY_GUARD_SHORT_REWRITE_COST: 0.65, // Анти-FP: мин. стоимость 2-edit переписывания короткого (<=4) слова
    FUZZY_GUARD_SHORT_REWRITE_MAX_FREQ: 50000, // Анти-FP: макс. частота 2-edit переписывания короткого слова
    FUZZY_LONG12_E1_MAX_COST: 0.45, // Послабление для длинных (>=12) слов с 1 низкой правкой: макс. стоимость
    FUZZY_LONG12_E1_MIN_FREQ: 2, // Послабление для длинных (>=12) слов с 1 правкой: мин. частота
    FUZZY_LONG12_E1_MIN_SCORE: -0.80, // Послабление для длинных (>=12) слов с 1 правкой: мин. авто-скор
    FUZZY_LONG10_E1_MAX_COST: 0.50, // Послабление для длинных (>=10) слов с 1 правкой: макс. стоимость
    FUZZY_LONG10_E1_MIN_FREQ: 8, // Послабление для длинных (>=10) слов с 1 правкой: мин. частота
    FUZZY_LONG10_E1_MIN_SCORE: -0.35, // Послабление для длинных (>=10) слов с 1 правкой: мин. авто-скор
    FUZZY_LONG12_E2_MAX_COST: 1.15, // Послабление для длинных (>=12) слов с >=2 правками: макс. стоимость
    FUZZY_LONG12_E2_MIN_SCORE: -0.25, // Послабление для длинных (>=12) слов с >=2 правками: мин. авто-скор
    FUZZY_CTX_AUTO_MAX_COST: 1.25, // Макс. стоимость автозамены при наличии контекстной N-граммы
    FUZZY_CTX_AUTO_MIN_FREQ: 100, // Мин. частота автозамены при наличии контекстной N-граммы
    FUZZY_FIRST_PENALTY_SHORT: 0.15, // Штраф к стоимости за несовпадение первой буквы (len<=4)
    FUZZY_FIRST_PENALTY_LONG: 0.25, // Штраф к стоимости за несовпадение первой буквы (len>4)
    FUZZY_ROLLOVER_BASE_COST: 0.55, // Базовая стоимость 2-edit rollover-сдвига одного символа
    FUZZY_COLLAPSED_REPEAT_COST: 0.25, // Стоимость сжатия залипших букв (привввет -> привет)
    FUZZY_LONG_TAIL_SCAN7_MAX_SPAN: 160, // Макс. ширина диапазона 7-буквенного префикса для скана длинных слов
    FUZZY_LONG_TAIL_SCAN6_MAX_SPAN: 96, // Макс. ширина диапазона 6-буквенного префикса для скана длинных слов
    FUZZY_SPLIT_SHORT4_MAX_KNOWN: 25, // Макс. частота известного 4-буквенного слова для 4-буквенного split
    FUZZY_SPLIT_SHORT4_KNOWN_MIN_PAIR: 100000, // Мин. частота пары для 4-буквенного split поверх известного слова
    FUZZY_SPLIT_SHORT4_KNOWN_RATIO: 5000, // Кратность частоты пары для 4-буквенного split поверх известного слова
    FUZZY_SPLIT_SHORT4_K1_F1_MIN: 50000, // Мин. частота 1-буквенной головы 4-буквенного split
    FUZZY_SPLIT_SHORT4_K1_F2_MIN: 15000, // Мин. частота 3-буквенного хвоста 4-буквенного split
    FUZZY_SPLIT_SHORT4_K2_MIN: 10000, // Мин. частота половин 2+2 split
    FUZZY_SPLIT_SINGLE_TAIL_F1_MIN: 15000, // Мин. частота левой части при 1-буквенном хвосте склейки
    FUZZY_SPLIT_HEAD_BONUS: 0.65, // Бонус частого начального слова в скоре склейки
    FUZZY_SPLIT_PREV_CTX_BONUS: 1.15, // Бонус биграммы prevWord -> leftWord в скоре склейки
    FUZZY_SPLIT_BASE_BONUS: 0.55, // Базовый сдвиг скора обычной склейки
    FUZZY_SPLIT_PENALTY_STRONG: 0.25, // Штраф за разделение склейки с сильным сигналом (биграмма/морфо)
    FUZZY_SPLIT_PENALTY_SINGLE_HEAD: 0.90, // Штраф за разделение 1-буквенной головы без сильного сигнала
    FUZZY_SPLIT_PENALTY_PLAIN: 0.50, // Штраф за обычное разделение склейки без биграммы
    FUZZY_SPLIT_COMPETE_E1_MAX_COST: 0.80, // Порог стоимости сильного 1-edit слова, блокирующего split
    FUZZY_SPLIT_COMPETE_E1_MIN_FREQ: 500, // Порог частоты сильного 1-edit слова, блокирующего split
    FUZZY_SPLIT_CTX_MULT_BG: 20, // Множитель contextFreq для биграммного/морфо-разделения склейки
    FUZZY_SPLIT_CTX_MULT_PLAIN: 2, // Множитель contextFreq для обычного разделения склейки
    FUSED_TRIPLE_MIN_TOKEN_FREQ: 100, // Мин. частота каждого токена при разборе слитной фразы из 3 слов
    FUSED_TRIPLE_SCORE_BASE: 0.15, // Базовый бонус кандидата разбора слитной фразы из 3 слов
    FUSED_TRIPLE_CTX_MULT: 20, // Множитель contextFreq для разбора слитной фразы из 3 слов
    FUZZY_SPACEMISS_COMPETE_E1_COST: 0.90, // Порог стоимости 1-edit слова, блокирующего spacebar-miss split
    FUZZY_SPACEMISS_MORPH_K1_F1_MIN: 50000, // Мин. f1 для 1-буквенной головы морфо-spacebar-miss
    FUZZY_SPACEMISS_MORPH_K1_F2_MIN: 10000, // Мин. f2 для 1-буквенной головы морфо-spacebar-miss
    FUZZY_SPACEMISS_MORPH_K2_F1_MIN: 15000, // Мин. f1 для >=2-буквенной головы морфо-spacebar-miss
    FUZZY_SPACEMISS_MORPH_K2_F2_MIN: 5000, // Мин. f2 для >=2-буквенной головы морфо-spacebar-miss
    FUZZY_SPACEMISS_K1_F1_MIN: 50000, // Мин. f1 для 1-буквенной головы spacebar-miss
    FUZZY_SPACEMISS_K1_F2_STRONG: 10000, // Мин. f2 для 1-буквенной головы сильного spacebar-miss
    FUZZY_SPACEMISS_K1_F2_PLAIN: 30000, // Мин. f2 для 1-буквенной головы корпусного spacebar-miss
    FUZZY_SPACEMISS_K2_MIN_STRONG: 500, // Мин. частота половин для сильного spacebar-miss (k>=2)
    FUZZY_SPACEMISS_K2_MIN_MORPH: 5000, // Мин. частота половин для морфо-spacebar-miss (k>=2)
    FUZZY_SPACEMISS_K2_MIN_PLAIN: 2500, // Мин. частота половин для корпусного spacebar-miss (k>=2)
    FUZZY_SPACEMISS_CURATED_BONUS: 2.5, // Бонус курируемой склейки в spacebar-miss
    FUZZY_SPACEMISS_BASE_BONUS: 0.45, // Базовый сдвиг скора spacebar-miss
    FUZZY_SPACEMISS_PENALTY: 0.55, // Штраф edit-стоимости spacebar-miss
    FUZZY_SPACEMISS_CTX_MULT: 20, // Множитель contextFreq для spacebar-miss
    FUZZY_SESSION_TYPO_MAX_COST: 0.65, // Макс. стоимость 1-edit исправления в термин Session Vocabulary
    FUZZY_SESSION_TYPO_FREQ: 180000, // Условная частота термина Session Vocabulary в fuzzy-автокоррекции
    FUZZY_SESSION_TYPO_CTX_FREQ: 360000, // Условный contextFreq термина Session Vocabulary
    FUZZY_SESSION_TYPO_BONUS: 0.85, // Лог-бонус термина Session Vocabulary в fuzzy-скоре
    FUZZY_LAYOUT_VS_FUZZY_RATIO: 0.25, // Мин. доля частоты layout-кандидата от лучшего fuzzy для победы раскладки
    FUZZY_LAYOUT_EXACT_MIN_FREQ: 500, // Мин. частота точного layout-слова для приоритета над fuzzy-опечаткой
    FUZZY_LAYOUT_EXACT_VS_FUZZY_RATIO: 0.0001, // Доля частоты точного layout-слова от fuzzy при OOV-исходнике
    FUZZY_MISSING_LAST_MIN_FREQ: 10000, // Мин. частота слова при дописывании пропущенной последней буквы
    FUZZY_MISSING_LAST_HIGH_FREQ: 30000, // Порог высокой частоты для мягкого фактора доминирования последней буквы
    FUZZY_MISSING_LAST_DOM_HIGH: 1.35, // Фактор доминирования над префиксом для частой пропущенной последней буквы
    FUZZY_MISSING_LAST_DOM_MID: 2.5, // Фактор доминирования над префиксом для средней пропущенной последней буквы

    // === 7. 06_query_and_autocorrect: склейка пробела, lookback, fast-path, транслит ===
    JOIN_OOV_HALF_MIN_FREQ: 250, // Мин. частота склеенного слова, если одна из половин не в словаре
    JOIN_RARE_HALF_MAX_FREQ: 150, // Макс. частота редкой половины для склейки разорванного слова
    JOIN_RARE_HALF_MIN_JOINED: 15000, // Мин. частота склеенного слова при редкой половине
    JOIN_RARE_HALF_RATIO: 250, // Кратность частоты склеенного слова над редкой половиной
    JOIN_MORPH_INCOMPAT_MAX_AGREE: 0.45, // Макс. морфо-согласование для признания RU-пары разорванным словом
    JOIN_MORPH_MIN_JOINED_FREQ: 2000, // Мин. частота склеенного слова при морфологической несовместимости
    JOIN_MORPH_VERB_RATIO: 0.8, // Мин. отношение fJoined/minHalfFreq, когда предлог блокирует глагол
    JOIN_MORPH_NOUN_MAX_HALF_FREQ: 1500, // Макс. частота половины для неглагольной морфо-склейки
    JOIN_MORPH_NOUN_RATIO: 6, // Кратность частоты для неглагольной морфо-склейки
    LOOKBACK_EN_ART_MIN_FREQ: 100, // Мин. частота текущего EN-слова для ретроактивной правки a <-> an
    LOOKBACK_RU_LAYOUT_MIN_FREQ_BOS: 100, // Мин. частота RU-слова для 1-буквенного lookback-переключения раскладки в начале фразы
    LOOKBACK_RU_LAYOUT_MIN_FREQ: 20, // Мин. частота RU-слова для lookback-переключения короткой раскладки
    LOOKBACK_TECH_PROPER_MAX_FREQ: 5000, // Макс. частота слова для признания его редким тех.-термином (PostgreSQL b ClickHouse)
    LOOKBACK_REALWORD_MAX_PREV_FREQ: 2000, // Макс. частота предыдущего слова для 1-edit ретроактивной правки
    LOOKBACK_REALWORD_MAX_COST: 0.55, // Макс. edit-стоимость 1-edit ретроактивной правки предыдущего слова
    LOOKBACK_REALWORD_MIN_RATIO: 50, // Кратность частоты кандидата над предыдущим словом в lookback
    LOOKBACK_REALWORD_MIN_CAND_FREQ: 50000, // Мин. частота кандидата в 1-edit lookback
    QUERY_FAST_SKIP_KNOWN_FREQ: 30000, // Порог частоты валидного слова для быстрого пропуска fuzzy-поиска
    QUERY_FUZZY_PREFIX_BEST_FREQ_MAX: 5000, // Макс. bestFreq точного префикса для запуска collectFuzzyPrefixMatches
    QUERY_FUZZY_PREFIX_KNOWN_FREQ_MAX: 500, // Макс. частота известного слова для запуска collectFuzzyPrefixMatches
    QUERY_SHORTHAND_DEMOTE_MULT_MAX: 0.5, // Порог dismissal-множителя для понижения сленгового сокращения
    QUERY_TRANSLIT_SKIP_EN_FREQ: 1000, // Частота валидного EN-слова, отменяющая подсказку транслита
    QUERY_TRANSLIT_SKIP_EN3_FREQ: 200, // Частота 3-буквенного EN-слова, отменяющая подсказку транслита
    QUERY_TRANSLIT_SKIP_PREFIX_FREQ: 50000, // Частота сильного EN-префикса (<=4), отменяющая подсказку транслита
    QUERY_TRANSLIT_MIN_RU_LEN3: 10000, // Мин. частота RU-транслита для 3-буквенного ввода
    QUERY_TRANSLIT_MIN_RU_LEN4: 1500, // Мин. частота RU-транслита для 4-буквенного ввода
    QUERY_TRANSLIT_MIN_RU_LONG: 50, // Мин. частота RU-транслита для >=5-буквенного ввода
    QUERY_TRANSLIT_RU_EN_RATIO: 10, // Мин. превосходство частоты RU-транслита над EN-словом
    QUERY_TRANSLIT_EARLY_EN_MAX: 200, // Макс. EN-частота для ранней вставки транслита в начало списка
    QUERY_TRANSLIT_EARLY_PREFIX_MAX: 15000, // Макс. bestFreq префикса для ранней вставки транслита

    // === 8. background/05_queries_and_learning: queryNextWordSuggestions ===
    NEXT_COMBINE_SECONDARY_WEIGHT: 0.28, // Доля меньшего источника при объединении оценок одного next-word кандидата
    NEXT_RECENCY_HALF_LIFE_DAYS: 30, // Период полураспада свежести пользовательских N-грамм в next-word (дни)
    NEXT_RECENCY_FLOOR: 0.45, // Нижняя граница свежести пользовательских N-грамм в next-word
    NEXT_USER_TRI_BASE: 1250, // Базовый вес пользовательской триграммы в next-word
    NEXT_USER_TRI_LOG2: 320, // Коэффициент log2(count+1) пользовательской триграммы в next-word
    NEXT_PAIR_PHRASE_BASE: 1600, // Базовый вес устойчивой фразы по 2 предыдущим словам (выше суммы tri+bi фрагмента)
    NEXT_PAIR_PHRASE_STEP: 35, // Шаг убывания веса по рангу устойчивой фразы (pairPhrases)
    NEXT_PAIR_PHRASE_FLOOR: 900, // Нижний предел веса устойчивой фразы (pairPhrases)
    NEXT_STARTER_TRI_BASE: 960, // Базовый вес стартовой триграммы в next-word
    NEXT_STARTER_TRI_STEP: 30, // Шаг убывания веса стартовой триграммы по позиции
    NEXT_STARTER_TRI_FLOOR: 780, // Нижний предел веса стартовой триграммы в next-word
    NEXT_CORPUS_TRI_BASE: 460, // Базовый вес корпусной триграммы в next-word
    NEXT_CORPUS_TRI_LOG10: 285, // Коэффициент log10(freq+1) корпусной триграммы в next-word
    NEXT_CORPUS_TRI_CAP: 600, // Потолок добавки корпусной триграммы от частоты
    NEXT_USER_BI_REPEAT_BASE: 780, // Базовый вес повторяющейся (>=2) пользовательской биграммы в next-word
    NEXT_USER_BI_SINGLE_BASE: 585, // Базовый вес однократной пользовательской биграммы в next-word (выше starter+corpus, при stale ниже фразы)
    NEXT_USER_BI_LOG2: 210, // Коэффициент log2(cnt+1) пользовательской биграммы в next-word
    NEXT_USER_BI_STRONG_RECENCY: 0.6, // Мин. свежесть повторяющейся пользовательской биграммы для защиты от переранжирования
    NEXT_PREV_PHRASE_BASE: 950, // Базовый вес фразового продолжения после 1-го слова (prevPhrases, выше corpus_bi*morph, ниже starter_tri и repeat user_bi)
    NEXT_PREV_PHRASE_STEP: 30, // Шаг убывания веса prevPhrases по позиции
    NEXT_PREV_PHRASE_FLOOR: 540, // Нижний предел веса prevPhrases
    NEXT_STARTER_BI_BASE: 720, // Базовый вес стартовой биграммы в next-word
    NEXT_STARTER_BI_STEP: 25, // Шаг убывания веса стартовой биграммы по позиции
    NEXT_STARTER_BI_FLOOR: 420, // Нижний предел веса стартовой биграммы в next-word
    NEXT_CORPUS_BI_BASE: 420, // Базовый вес корпусной биграммы в next-word
    NEXT_CORPUS_BI_LOG10: 90, // Коэффициент log10(freq+1) корпусной биграммы в next-word
    NEXT_CORPUS_BI_CAP: 230, // Потолок добавки корпусной биграммы от частоты (ниже #1 стартовой биграммы)
    NEXT_CORPUS_BI_STARTER_BLEND: 0.12, // Доля совмещения корпусной биграммы со стартовой биграммой
    NEXT_SEM_COS_MIN: 0.22, // Мин. косинусная близость для семантического множителя next-word
    NEXT_SEM_COS_KNEE: 0.78, // Точка перелома кусочно-линейного семантического множителя next-word
    NEXT_SEM_MID_GAIN: 0.9, // Прирост множителя на основном участке [0.22..0.78]
    NEXT_SEM_MID_SPAN: 0.56, // Ширина основного участка (0.78 - 0.22)
    NEXT_SEM_HIGH_BASE: 1.9, // База множителя выше точки перелома 0.78
    NEXT_SEM_HIGH_SLOPE: 1.4, // Наклон множителя выше точки перелома 0.78
    NEXT_SKIP_EN_GRAMMAR_MIN: 0.5, // Мин. EN-грамматика для подкачки skip-биграммы от prev2
    NEXT_SKIP_EN_SEM_MIN: 1.28, // Мин. семантический множитель для подкачки EN skip-биграммы
    NEXT_SKIP_EN_SCORE_BASE: 440, // Базовый вес подкачанной EN skip-биграммы
    NEXT_SKIP_EN_SCORE_SLOPE: 380, // Наклон добавки от избытка семантики для EN skip-биграммы
    NEXT_SKIP_EN_SCORE_CAP: 200, // Потолок добавки для EN skip-биграммы
    NEXT_SEM_ATTESTED_NUM_MIN: 1.55, // Порог подтверждённого семантического хита при числительном слоте
    NEXT_SEM_ATTESTED_PREV2_MIN: 1.48, // Порог подтверждённого семантического хита при наличии prev2
    NEXT_SEM_ATTESTED_SINGLE_MIN: 1.28, // Порог подтверждённого семантического хита при 1-словном контексте
    NEXT_RU_GRAMMAR_INJECT_MIN: 0.7, // Мин. русская грамматика для семантической/нейро-подкачки next-word
    NEXT_EN_GRAMMAR_INJECT_MIN: 0.5, // Мин. EN-грамматика для семантической/нейро-подкачки next-word
    NEXT_SEM_ATTESTED_TRACK_MIN: 1.36, // Мин. семантический множитель для учёта в потолке minAttestedSemFinal
    NEXT_SEM_LIMIT_RU_SLOT: 32, // Лимит семантических next-word кандидатов для русского слота
    NEXT_SEM_LIMIT_DEFAULT: 20, // Лимит семантических next-word кандидатов по умолчанию
    NEXT_SEM_SCAN_RU_DEEP: 7500, // Глубина скана канонических RU-лемм neural_lm для intersect / verb+prep (~22к сырых строк)
    NEXT_SEM_SCAN_DEFAULT: 3500, // Стандартная глубина скана эмбеддингов в next-word (канонические RU-леммы / EN)
    NEXT_SEM_SCAN_RU_RETRY: 12000, // Повторная глубина скана канонических RU-лемм при пустой RU-подкачке
    NEXT_SEM_EN_FREQ_PRIOR: 0.045, // Вес частотного априори по номеру строки при сортировке EN-кандидатов
    NEXT_SEM_RU_FREQ_PRIOR: 0.04, // Вес частотного априори по рангу канонической леммы при сортировке RU-кандидатов
    NEXT_SEM_INJECT_COS_OFFSET: 0.44, // Базовый сдвиг косинуса при расчёте веса подкачанных слов
    NEXT_SEM_INJECT_STRONG_BASE: 410, // Базовый вес просклонённой RU-подкачки в сильном слоте
    NEXT_SEM_INJECT_STRONG_SLOPE: 740, // Наклон косинуса для просклонённой RU-подкачки в сильном слоте
    NEXT_SEM_INJECT_STRONG_CAP: 265, // Потолок добавки просклонённой RU-подкачки в сильном слоте
    NEXT_SEM_INJECT_SOFT_BASE: 350, // Базовый вес просклонённой RU-подкачки в обычном слоте
    NEXT_SEM_INJECT_SOFT_SLOPE: 420, // Наклон косинуса для просклонённой RU-подкачки в обычном слоте
    NEXT_SEM_INJECT_SOFT_CAP: 150, // Потолок добавки просклонённой RU-подкачки в обычном слоте
    NEXT_SEM_INJECT_OPEN_RU_COS: 0.70, // Порог высокого косинуса для открытой RU-позиции без слота
    NEXT_SEM_INJECT_OPEN_RU_BASE: 420, // Базовый вес прямой RU-подкачки при высоком косинусе
    NEXT_SEM_INJECT_OPEN_RU_SLOPE: 720, // Наклон косинуса прямой RU-подкачки при высоком косинусе
    NEXT_SEM_INJECT_OPEN_RU_CAP: 250, // Потолок добавки прямой RU-подкачки при высоком косинусе
    NEXT_SEM_INJECT_PLAIN_BASE: 370, // Базовый вес обычной прямой семантической подкачки next-word
    NEXT_SEM_INJECT_PLAIN_SLOPE: 580, // Наклон косинуса обычной прямой семантической подкачки next-word
    NEXT_SEM_INJECT_PLAIN_CAP: 210, // Потолок добавки обычной прямой семантической подкачки next-word
    NEXT_GLUE_MIN_TOP1_FREQ: 25, // Мин. частота top-1 корпусной биграммы для PMI-защиты связки
    NEXT_GLUE_MIN_RATIO: 2.1, // Мин. отношение top1/top2 биграмм для PMI-защиты связки
    NEXT_GLUE_MIN_SHARE: 0.44, // Мин. доля top1 от суммы биграмм для PMI-защиты связки
    NEXT_TOPIC_NO_SEM_MULT: 1.45, // Множитель прямого совпадения с темой в next-word при выключенной семантике
    NEXT_SKIP_PREV2_MULT: 1.58, // Множитель подтверждения skip-биграммой от prev2 в next-word
    NEXT_RU_GRAMMAR_STRONG_W: 0.38, // Вес положительной русской грамматики в next-word при сильном слоте
    NEXT_RU_GRAMMAR_NORMAL_W: 0.22, // Вес положительной русской грамматики в next-word при обычном слоте
    NEXT_RU_GRAMMAR_NEG_FLOOR: 0.32, // Нижний предел штрафа русской грамматики в next-word
    NEXT_EN_GRAMMAR_POS_W: 0.45, // Вес положительной EN-грамматики в next-word
    NEXT_EN_GRAMMAR_NEG_FLOOR: 0.18, // Нижний предел штрафа EN-грамматики в next-word
    NEXT_SEM_PERSONAL_TRI_DAMP: 0.25, // Смягчение семантики для персональных триграмм в next-word
    NEXT_SEM_GLUE_DAMP: 0.38, // Смягчение семантики для конкурентов защищённой грамматической связки
    NEXT_SEM_CORPUS_TRI_BASE_W: 0.78, // Базовый вес семантики поверх корпусной триграммы в next-word
    NEXT_SEM_CORPUS_TRI_LOG10_DEC: 0.07, // Снижение веса семантики с ростом log10(triFreq+1)
    NEXT_SEM_CORPUS_TRI_MIN_W: 0.55, // Минимальный вес семантики поверх корпусной триграммы
    NEXT_SEM_INJECT_CMP_CAP: 1.9, // Потолок сравнения семантического множителя при проверке обхода подтверждённых слов
    NEXT_SEM_OVERRIDE_SLOT_MIN: 1.85, // Мин. семантика подкачки для обхода подтверждённых в сильном слоте
    NEXT_SEM_OVERRIDE_SLOT_MARGIN: 0.20, // Мин. отрыв подкачки от лучшего подтверждённого в сильном слоте
    NEXT_SEM_OVERRIDE_VERB_MIN: 1.75, // Мин. семантика подкачки для обхода подтверждённых после глагола/без слота
    NEXT_SEM_OVERRIDE_VERB_MARGIN: 0.25, // Мин. отрыв подкачки после глагола/без слота
    NEXT_SEM_INJECT_CAP_MARGIN: 0.35, // Отрыв, ниже которого подкачка ограничивается потолком minAttestedSemFinal
    NEXT_SEM_INJECT_CAP_RATIO: 0.94, // Доля minAttestedSemFinal для ограничения семантической подкачки
    NEXT_PHRASE_SEM_PERSONAL_DAMP: 0.25, // Смягчение фразовой семантики для персональных триграмм
    NEXT_PHRASE_SEM_PLAIN_DAMP: 0.20, // Смягчение фразовой семантики для обычных многословных кандидатов
    NEXT_NEURAL_INJECT_CAND_LIMIT: 10, // Число запрашиваемых нейро-кандидатов следующего слова
    NEXT_NEURAL_INJECT_VOCAB_SCAN: 4500, // Глубина скана словаря нейросети для подкачки следующего слова
    NEXT_NEURAL_INJECT_FALLBACK_TOP: 500, // Базовая опорная оценка, если ranked пуст при нейро-подкачке
    NEXT_NEURAL_INJECT_REF_FALLBACK: 0.80, // Доля existingTop в качестве existingRef при <3 кандидатах
    NEXT_NEURAL_INJECT_MAX_RICH: 5, // Макс. число подкачиваемых нейро-кандидатов при богатом контексте (3+ слов)
    NEXT_NEURAL_INJECT_MAX_SHORT: 2, // Макс. число подкачиваемых нейро-кандидатов при 2-словном контексте
    NEXT_NEURAL_INJECT_TOPIC_SEM_MIN: 1.24, // Мин. семантика нейро-подкачки при 2-словном контексте и наличии темы
    NEXT_NEURAL_INJECT_CONFIDENT_DROP: 0.35, // Макс. просадка логита от top-1 для обхода строгого тематического фильтра при нейро-подкачке
    NEXT_NEURAL_INJECT_RICH_FLOOR: 430, // Минимальный вес нейро-подкачки при богатом контексте
    NEXT_NEURAL_INJECT_RICH_REF_MULT: 1.04, // Опорный множитель existingRef для нейро-подкачки при богатом контексте
    NEXT_NEURAL_INJECT_RICH_DROP_CAP: 0.24, // Потолок снижения веса от просадки логита (богатый контекст)
    NEXT_NEURAL_INJECT_SHORT_FLOOR: 420, // Минимальный вес нейро-подкачки при 2-словном контексте
    NEXT_NEURAL_INJECT_SHORT_REF_MULT: 0.98, // Опорный множитель existingRef для нейро-подкачки (2-словный контекст)
    NEXT_NEURAL_INJECT_SHORT_DROP_CAP: 0.22, // Потолок снижения веса от просадки логита (2-словный контекст)
    NEXT_NEURAL_INJECT_DROP_SLOPE: 0.07, // Наклон снижения веса от просадки логита относительно topLogit
    NEXT_NEURAL_INJECT_SEM_BLEND: 0.50, // Доля семантического множителя поверх веса нейро-подкачки
    NEXT_NEURAL_INJECT_CAP_RICH: 0.94, // Потолок веса нейро-подкачки от existingTop (богатый контекст)
    NEXT_NEURAL_INJECT_CAP_SHORT: 0.86, // Потолок веса нейро-подкачки от existingTop (2-словный контекст)
    NEXT_NEURAL_RERANK_K: 24, // Число верхних next-word кандидатов, переранжируемых нейросетью
    NEXT_NEURAL_TEMPERATURE: 1.0, // Температура логитов нейросети в next-word реранкинге
    NEXT_NEURAL_SINGLE_MAX_BOOST: 1.18, // Макс. нейромножитель next-word при 1-словном контексте
    NEXT_NEURAL_SINGLE_MIN_PEN: 0.90, // Мин. штрафной нейромножитель next-word при 1-словном контексте
    NEXT_NEURAL_SINGLE_ZGAIN: 0.75, // Чувствительность z-score next-word при 1-словном контексте
    NEXT_NEURAL_MID_MAX_BOOST: 1.85, // Макс. нейромножитель next-word при 2-словном контексте
    NEXT_NEURAL_MID_MIN_PEN: 0.72, // Мин. штрафной нейромножитель next-word при 2-словном контексте
    NEXT_NEURAL_MID_ZGAIN: 0.90, // Чувствительность z-score next-word при 2-словном контексте
    NEXT_NEURAL_RICH_MAX_BOOST: 2.65, // Макс. нейромножитель next-word при богатом контексте (3+ слов)
    NEXT_NEURAL_RICH_MIN_PEN: 0.52, // Мин. штрафной нейромножитель next-word при богатом контексте (3+ слов)
    NEXT_NEURAL_RICH_ZGAIN: 1.10, // Чувствительность z-score next-word при богатом контексте (3+ слов)
    NEXT_NEURAL_TOP_PROTECTED_CAP: 0.96, // Потолок доли topScore0, если лидер #1 защищён фразой/персональной N-граммой
    NEXT_NEURAL_PERSONAL_POS_DAMP: 0.15, // Смягчение положительного нейромножителя для персональных N-грамм
    NEXT_NEURAL_SINGLE_STARTER_MIN: 0.98, // Нижний зажим нейромножителя стартовой биграммы при 1-словном контексте
    NEXT_NEURAL_SINGLE_STARTER_MAX: 1.12, // Верхний зажим нейромножителя стартовой биграммы при 1-словном контексте
    NEXT_NEURAL_SINGLE_OTHER_DAMP: 0.25, // Смягчение нейро-буста прочих слов при наличии стартовых биграмм (1 слово)
    NEXT_NEURAL_INJECTED_POS_DAMP: 0.35, // Смягчение повторного нейро-буста для уже подкачанных нейро-кандидатов
    NEXT_NEURAL_GLUE_OTHER_DAMP: 0.35, // Смягчение нейро-буста конкурентов защищённой грамматической связки
    NEXT_NEURAL_GLUE_TOP1_PEN_FLOOR: 0.88, // Нижний предел нейро-штрафа для лидера защищённой связки
    NEXT_NEURAL_RU_MORPH_BLOCK_BELOW: 0.55, // Порог русской морфологии, ниже которого нейро-буст в next-word обнуляется
    NEXT_NEURAL_RU_MORPH_PROTECT_AT: 1.65, // Порог сильной русской морфологии для защиты от нейро-штрафа в next-word
    NEXT_NEURAL_RU_MORPH_PEN_FLOOR: 0.86, // Нижний предел нейро-штрафа для морфологически сильного кандидата в next-word
    NEXT_NEURAL_SEM_PROTECT_AT: 1.40, // Порог сильной семантики для защиты от нейро-штрафа в next-word
    NEXT_NEURAL_SEM_STRONG_AT: 1.65, // Порог очень сильной семантики для повышенной защиты от нейро-штрафа
    NEXT_NEURAL_SEM_PEN_FLOOR_STRONG: 0.96, // Нижний предел нейро-штрафа при очень сильной семантике (>=1.65)
    NEXT_NEURAL_SEM_PEN_FLOOR_NORMAL: 0.90, // Нижний предел нейро-штрафа при сильной семантике (>=1.40)
    NEXT_NEURAL_SOURCE_MIN_MULT: 1.05, // Порог нейромножителя для пометки источника 'neural' в next-word
    NEXT_MORPH_SOURCE_MIN_MULT: 1.05, // Порог русской морфологии для пометки источника 'morph' в next-word
    NEXT_NEURAL_LEADER_RU_GRAMMAR_MIN: 0.65, // Мин. русская морфология для выбора нейро-лидера в next-word
    NEXT_NEURAL_SEM_UNBLOCK_GAP: 2.40, // Отрыв логита для обхода очень сильного семантического лидера в next-word
    NEXT_NEURAL_OVERRIDE_MARGIN_RICH: 1.05, // Мин. отрыв top-1 от top-2 нейро-логита при богатом контексте (next-word)
    NEXT_NEURAL_OVERRIDE_MARGIN_MID: 1.45, // Мин. отрыв top-1 от top-2 нейро-логита при 2-словном контексте (next-word)
    NEXT_NEURAL_OVERRIDE_GAP_RICH: 1.55, // Мин. отрыв нейро-лидера от #1 при богатом контексте (next-word)
    NEXT_NEURAL_OVERRIDE_GAP_MID: 2.15, // Мин. отрыв нейро-лидера от #1 при 2-словном контексте (next-word)
    NEXT_NEURAL_OVERRIDE_POST_GAP: 1.10, // Мин. отрыв нейро-лидера от пост-лидера для floor в next-word
    NEXT_NEURAL_OVERRIDE_STRONG_LEAD: 2.40, // Порог сильного отрыва нейро-лидера для повышенного floor в next-word
    NEXT_NEURAL_OVERRIDE_FLOOR_STRONG: 1.12, // Множитель floor при сильном отрыве нейро-лидера в next-word
    NEXT_NEURAL_OVERRIDE_FLOOR_NORMAL: 1.03, // Множитель floor при обычном отрыве нейро-лидера в next-word
    NEXT_POST_COMMA_NEURAL_MAX_BOOST: 1.55, // Макс. нейромножитель для пост-запятного next-word
    NEXT_POST_COMMA_NEURAL_MIN_PEN: 0.78, // Мин. штрафной нейромножитель для пост-запятного next-word
    NEXT_POST_COMMA_NEURAL_ZGAIN: 0.75, // Чувствительность z-score для пост-запятного next-word
    NEXT_POST_COMMA_VOCAB_SCAN: 3000, // Глубина скана словаря нейросети после запятой
    NEXT_POST_COMMA_REL_PROTECT: 1.25, // Защитный множитель для согласованного относительного местоимения после запятой

    // === 9. Ghost Compose (2-словное продолжение), адаптация стиля под сайт и синергия Session/userDict ===
    GHOST_COMPOSE_STEP1_MIN_MARGIN: 0.45, // Мин. отрыв логита на шаге 1 для 2-словного Ghost Compose в next-word
    GHOST_COMPOSE_STEP2_MIN_LOGIT: 4.2, // Мин. логит 2-го слова для показа 2-словного Ghost Compose
    GHOST_COMPOSE_STEP2_MIN_MARGIN: 0.95, // Мин. отрыв логита 2-го слова от альтернативы в Ghost Compose
    GHOST_COMPOSE_NGRAM_CONFIRM_DISCOUNT: 0.42, // Скидка порога отрыва шага 2 при подтверждении N-граммой
    GHOST_COMPOSE_VOCAB_SCAN: 2200, // Глубина скана словаря нейросети на 2-м шаге Ghost Compose
    GHOST_COMPOSE_MAX_PHRASE_LEN: 28, // Макс. длина 2-словной фразы Ghost Compose в символах
    GHOST_COMPOSE_RU_GRAMMAR_MIN: 0.85, // Мин. согласование русской грамматики для 2-го слова Ghost Compose
    GHOST_COMPOSE_EN_GRAMMAR_MIN: 0.85, // Мин. согласование EN-грамматики для 2-го слова Ghost Compose
    DOMAIN_STYLE_COS_MIN: 0.26, // Мин. косинусная близость к прототипу стиля домена (tech/work/chat)
    DOMAIN_STYLE_LOGIT_SLOPE: 1.65, // Наклон сдвига нейро-логита от избытка косинуса к стилю домена
    DOMAIN_STYLE_MAX_LOGIT_BIAS: 0.65, // Макс. сдвиг нейро-логита от локальной адаптации стиля домена
    DOMAIN_STYLE_ANCHOR_MIN_BIAS: 0.38, // Минимальный сдвиг нейро-логита для якорного слова профиля домена
    NEXT_SESSION_MAX_WORDS: 8, // Макс. число терминов Session Vocabulary, проверяемых в next-word
    NEXT_SESSION_MAX_INJECT: 2, // Макс. число подкачиваемых терминов Session Vocabulary в next-word
    NEXT_SESSION_BASE_SCORE: 640, // Базовый вес термина Session Vocabulary в next-word
    NEXT_SESSION_COUNT_STEP: 28, // Прибавка веса термина Session Vocabulary в next-word за каждое упоминание
    NEXT_SESSION_COUNT_CAP: 110, // Потолок прибавки веса Session Vocabulary от частоты в next-word
    NEXT_SESSION_PROPER_BONUS: 85, // Бонус имени собственного / CamelCase из Session Vocabulary в next-word
    NEXT_SESSION_INFLECT_MULT: 1.32, // Множитель просклонённой RU-формы из Session Vocabulary в next-word
    NEXT_SESSION_CAP_RATIO: 1.05, // Потолок доли лидера #1 для подкачанного термина Session Vocabulary в next-word
    NEXT_USER_DICT_MAX_INJECT: 2, // Макс. число подкачиваемых слов userDict в next-word
    NEXT_USER_DICT_BASE_SCORE: 620, // Базовый вес слова из userDict в next-word
    NEXT_USER_DICT_TOPIC_BONUS: 120, // Бонус слова из userDict, совпавшего с темой контекста в next-word
    NEXT_USER_DICT_CAP_RATIO: 1.02, // Потолок доли лидера #1 для подкачанного слова из userDict в next-word

    // === 8. Унифицированный тематический канал (поверх neural_lm) и Verb->Object skip-биграммы ===
    SEMANTIC_COS_THRESHOLD: 0.22, // Порог косинуса для включения тематического буста
    SEMANTIC_COS_SPAN: 0.56, // Диапазон косинуса от порога до потолка тематического буста
    SEMANTIC_MAX_BOOST: 1.9, // Максимальный множитель тематического буста
    SEMANTIC_MAX_CONTEXT_WORDS: 20, // Макс. число тематических слов для построения контекстного вектора
    SEMANTIC_PHRASE_BOOST_DAMP: 0.85, // Смягчение фразового тематического буста
    SEMANTIC_PREFIX1_MIN_COS: 0.44, // Мин. косинус для семантических кандидатов 1-буквенного префикса
    SEMANTIC_PREFIX2_MIN_COS: 0.30, // Мин. косинус для семантических кандидатов 2-буквенного префикса (калибровано под 4-слойное пространство neural_lm v2)
    SEMANTIC_PREFIX2_RU_NUMERAL_MIN_COS: 0.18, // Порог отбора перед проверкой согласования с русским числительным
    SEMANTIC_PREFIX1_MAX_SCAN: 140, // Макс. глубина скана бакета 1-буквенного семантического поиска
    SEMANTIC_PREFIX2_MAX_SCAN: 384, // Макс. глубина скана бакета 2-буквенного семантического поиска
    SEMANTIC_NEXT_MIN_COS: 0.44, // Мин. косинус для семантической подкачки следующего слова
    PREFIX_VO_SKIP_MIN_STRENGTH: 0.28, // Мин. PMI-сила Verb->Object skip-биграммы для прямого допуска без семантики
    PREFIX_VO_SKIP_BONUS_SCALE: 0.25, // Добавка к множителю prefix.skip_governor пропорционально PMI-силе Verb->Object
    NEXT_VO_SKIP_MIN_STRENGTH: 0.20 // Мин. PMI-сила Verb->Object skip-биграммы для добавления в skipPrev2Set next-word
  });
  function createFlatDelMap(initialPow2, initialPoolCap) {
    let cap = 1 << (initialPow2 || 19);
    let mask = cap - 1;
    let keys = new Int32Array(cap);
    keys.fill(EMPTY_DEL_KEY);
    let vals = new Int32Array(cap);
    let counts = new Uint8Array(cap);

    let poolCap = Math.max(initialPoolCap || 65536, 1024);
    let poolVal = new Int32Array(poolCap);
    let poolNext = new Int32Array(poolCap);
    let poolLen = 0;
    let tableSize = 0;

    function allocNode(val, next) {
      if (poolLen >= poolCap) {
        const nextCap = poolCap * 2;
        const nv = new Int32Array(nextCap);
        nv.set(poolVal);
        const nn = new Int32Array(nextCap);
        nn.set(poolNext);
        poolVal = nv;
        poolNext = nn;
        poolCap = nextCap;
      }
      const id = poolLen;
      poolLen += 1;
      poolVal[id] = val;
      poolNext[id] = next;
      return id;
    }

    function growTable() {
      const oldKeys = keys;
      const oldVals = vals;
      const oldCounts = counts;
      cap <<= 1;
      mask = cap - 1;
      keys = new Int32Array(cap);
      keys.fill(EMPTY_DEL_KEY);
      vals = new Int32Array(cap);
      counts = new Uint8Array(cap);
      for (let i = 0; i < oldKeys.length; i += 1) {
        const k = oldKeys[i];
        if (k === EMPTY_DEL_KEY) continue;
        let slot = k & mask;
        while (keys[slot] !== EMPTY_DEL_KEY) slot = (slot + 1) & mask;
        keys[slot] = k;
        vals[slot] = oldVals[i];
        counts[slot] = oldCounts[i];
      }
    }

    return {
      get size() {
        return tableSize;
      },
      add(key, idx) {
        if (tableSize * 10 >= cap * 7) growTable();
        let slot = key & mask;
        while (true) {
          const k = keys[slot];
          if (k === EMPTY_DEL_KEY) {
            keys[slot] = key;
            vals[slot] = idx;
            counts[slot] = 1;
            tableSize += 1;
            return;
          }
          if (k === key) {
            const cnt = counts[slot];
            if (cnt >= MAX_DEL_BUCKET) return;
            const cur = vals[slot];
            if (cnt === 1) {
              if (cur === idx) return;
              const n1 = allocNode(cur, -1);
              const n2 = allocNode(idx, n1);
              vals[slot] = ~n2;
              counts[slot] = 2;
            } else {
              const head = ~cur;
              if (poolVal[head] === idx) return;
              const n = allocNode(idx, head);
              vals[slot] = ~n;
              counts[slot] = cnt + 1;
            }
            return;
          }
          slot = (slot + 1) & mask;
        }
      },
      getInto(key, outBuf) {
        let slot = key & mask;
        while (true) {
          const k = keys[slot];
          if (k === EMPTY_DEL_KEY) return 0;
          if (k === key) {
            const cnt = counts[slot];
            const v = vals[slot];
            if (cnt === 1) {
              outBuf[0] = v;
              return 1;
            }
            let p = ~v;
            for (let i = cnt - 1; i >= 0; i -= 1) {
              outBuf[i] = poolVal[p];
              p = poolNext[p];
            }
            return cnt;
          }
          slot = (slot + 1) & mask;
        }
      },
      get(key) {
        let slot = key & mask;
        while (true) {
          const k = keys[slot];
          if (k === EMPTY_DEL_KEY) return undefined;
          if (k === key) {
            const cnt = counts[slot];
            const v = vals[slot];
            if (cnt === 1) return v;
            const arr = new Array(cnt);
            let p = ~v;
            for (let i = cnt - 1; i >= 0; i -= 1) {
              arr[i] = poolVal[p];
              p = poolNext[p];
            }
            return arr;
          }
          slot = (slot + 1) & mask;
        }
      }
    };
  }

  function addToDelMap(delMap, key, idx) {
    if (typeof delMap.add === 'function') {
      delMap.add(key, idx);
      return;
    }
    const existing = delMap.get(key);
    if (existing === undefined) {
      delMap.set(key, idx);
    } else if (typeof existing === 'number') {
      if (existing !== idx) {
        delMap.set(key, [existing, idx]);
      }
    } else if (existing.length < MAX_DEL_BUCKET && existing[existing.length - 1] !== idx) {
      existing.push(idx);
    }
  }

  function addToIndexMap(map, key, idx) {
    const existing = map.get(key);
    if (existing === undefined) {
      map.set(key, idx);
    } else if (typeof existing === 'number') {
      if (existing !== idx) {
        map.set(key, [existing, idx]);
      }
    } else if (existing[existing.length - 1] !== idx) {
      existing.push(idx);
    }
  }

  function getWordLangId(index, idx) {
    const langPos = index.wordLangIdx[idx];
    return langPos < index.activeLangs.length ? index.activeLangs[langPos].id : '';
  }

  function findExactNormRange(norms, sortedIndices, norm) {
    let lo = 0;
    let hi = sortedIndices.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (norms[sortedIndices[mid]] < norm) lo = mid + 1;
      else hi = mid;
    }
    const start = lo;
    let end = start;
    while (end < sortedIndices.length && norms[sortedIndices[end]] === norm) {
      end += 1;
    }
    return { start, end };
  }

  function findExactWordIndexInArrays(words, norms, sortedIndices, lowerWord, normWord) {
    let lo = 0;
    let hi = sortedIndices.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (norms[sortedIndices[mid]] < normWord) lo = mid + 1;
      else hi = mid;
    }
    while (lo < sortedIndices.length) {
      const idx = sortedIndices[lo];
      if (norms[idx] !== normWord) break;
      if (words[idx] === lowerWord) return idx;
      lo += 1;
    }
    return -1;
  }

  function findExactWordIndexByNorm(index, lowerWord, normWord) {
    return findExactWordIndexInArrays(index.words, index.norms, index.sortedIndices, lowerWord, normWord);
  }

  function lookupNormIndices(index, norm) {
    const alias = index.foldAliasMap.get(norm);
    if (alias !== undefined) {
      return typeof alias === 'number' ? [alias] : alias;
    }
    const exactIdx = findExactWordIndexByNorm(index, norm, norm);
    return exactIdx !== -1 ? [exactIdx] : null;
  }

  function findPrefixRange(norms, sortedIndices, normPrefix) {
    let lo = 0;
    let hi = sortedIndices.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (norms[sortedIndices[mid]] < normPrefix) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const start = lo;

    const lastCharCode = normPrefix.charCodeAt(normPrefix.length - 1);
    const hiKey = normPrefix.slice(0, -1) + String.fromCharCode(lastCharCode + 1);
    lo = start;
    hi = sortedIndices.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (norms[sortedIndices[mid]] < hiKey) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return { start, end: lo };
  }

  /**
   * Компактный плоский сборщик словарных записей (без обёрточных объектов и двойных Map).
   */
  function createDictionaryCollector(activeLangs) {
    const langIdToSlot = Object.create(null);
    const counts = new Int32Array(activeLangs.length);
    for (let i = 0; i < activeLangs.length; i += 1) {
      langIdToSlot[activeLangs[i].id] = i;
    }
    return {
      _isCollector: true,
      words: [],
      freqs: [],
      langSlots: [],
      wordToSlot: new Map(),
      langIdToSlot,
      counts,
      get size() {
        return this.words.length;
      }
    };
  }

  function sortOrderByFreqDesc(freqs, n) {
    const order = new Int32Array(n);
    for (let i = 0; i < n; i += 1) order[i] = i;
    if (n <= 1) return order;

    // Быстрое выявление монотонно убывающих отрезков (O(N) слияние для отсортированных словарей).
    const runs = [0];
    for (let i = 1; i < n; i += 1) {
      if (freqs[i] > freqs[i - 1]) {
        runs.push(i);
      }
    }
    runs.push(n);

    if (runs.length <= 8) {
      let src = order;
      let dst = new Int32Array(n);
      let currentRuns = runs;
      while (currentRuns.length > 2) {
        const nextRuns = [0];
        for (let r = 0; r < currentRuns.length - 1; r += 2) {
          const leftStart = currentRuns[r];
          const mid = currentRuns[r + 1];
          if (r + 2 >= currentRuns.length) {
            for (let k = leftStart; k < mid; k += 1) dst[k] = src[k];
            nextRuns.push(mid);
          } else {
            const rightEnd = currentRuns[r + 2];
            let li = leftStart;
            let ri = mid;
            let out = leftStart;
            while (li < mid && ri < rightEnd) {
              if (freqs[src[li]] >= freqs[src[ri]]) {
                dst[out++] = src[li++];
              } else {
                dst[out++] = src[ri++];
              }
            }
            while (li < mid) dst[out++] = src[li++];
            while (ri < rightEnd) dst[out++] = src[ri++];
            nextRuns.push(rightEnd);
          }
        }
        const tmp = src;
        src = dst;
        dst = tmp;
        currentRuns = nextRuns;
      }
      return src;
    }

    // Универсальный bottom-up merge sort без пересечения JS<->C++ колбэка в Int32Array.sort.
    let src = order;
    let dst = new Int32Array(n);
    for (let width = 1; width < n; width <<= 1) {
      for (let left = 0; left < n; left += width << 1) {
        const mid = Math.min(left + width, n);
        const right = Math.min(left + (width << 1), n);
        let li = left;
        let ri = mid;
        let out = left;
        while (li < mid && ri < right) {
          if (freqs[src[li]] >= freqs[src[ri]]) {
            dst[out++] = src[li++];
          } else {
            dst[out++] = src[ri++];
          }
        }
        while (li < mid) dst[out++] = src[li++];
        while (ri < right) dst[out++] = src[ri++];
      }
      const tmp = src;
      src = dst;
      dst = tmp;
    }
    return src;
  }

  function parseDictionaryText(text, pattern, targetStore, langId, wordLangMap, options) {
    const textLen = text ? text.length : 0;
    const isCollector = Boolean(targetStore && targetStore._isCollector);
    const trustedClean = Boolean(isCollector && options && options.trustedClean);
    const overlayMap = trustedClean && options.overlayMap ? options.overlayMap : null;
    const langSlot =
      isCollector && langId && Object.prototype.hasOwnProperty.call(targetStore.langIdToSlot, langId)
        ? targetStore.langIdToSlot[langId]
        : 255;

    let pos = 0;
    while (pos < textLen) {
      let nl = text.indexOf('\n', pos);
      if (nl === -1) nl = textLen;
      let end = nl;
      while (end > pos && text.charCodeAt(end - 1) <= 32) end -= 1;
      while (pos < end && text.charCodeAt(pos) <= 32) pos += 1;
      const lineStart = pos;
      pos = nl + 1;
      if (lineStart >= end) continue;

      let sepIdx = text.lastIndexOf(' ', end - 1);
      if (sepIdx <= lineStart) continue;

      let freq = 0;
      let validDigits = true;
      for (let k = sepIdx + 1; k < end; k += 1) {
        const d = text.charCodeAt(k) - 48;
        if (d < 0 || d > 9) {
          validDigits = false;
          break;
        }
        freq = freq * 10 + d;
      }
      if (!validDigits) {
        freq = Number(text.slice(sepIdx + 1, end));
      }
      if (!Number.isFinite(freq) || freq <= 0) continue;

      while (sepIdx > lineStart && text.charCodeAt(sepIdx - 1) <= 32) sepIdx -= 1;
      if (sepIdx <= lineStart) continue;

      let word = text.slice(lineStart, sepIdx);
      let hasUpper = false;
      for (let k = 0; k < word.length; k += 1) {
        const c = word.charCodeAt(k);
        if ((c >= 65 && c <= 90) || (c >= 1040 && c <= 1071) || c === 1025) {
          hasUpper = true;
          break;
        }
      }
      if (hasUpper) word = word.toLowerCase();

      if (trustedClean) {
        if (overlayMap) {
          const ovFreq = overlayMap.get(word);
          if (ovFreq !== undefined) {
            if (ovFreq > freq) freq = ovFreq;
            overlayMap.delete(word);
          }
        }
        targetStore.words.push(word);
        targetStore.freqs.push(freq);
        targetStore.langSlots.push(langSlot);
        if (langSlot !== 255) targetStore.counts[langSlot] += 1;
        continue;
      }

      if (!pattern.test(word)) continue;

      if (isCollector) {
        const existingSlot = targetStore.wordToSlot.get(word);
        if (existingSlot === undefined) {
          const slot = targetStore.words.length;
          targetStore.wordToSlot.set(word, slot);
          targetStore.words.push(word);
          targetStore.freqs.push(freq);
          targetStore.langSlots.push(langSlot);
          if (langSlot !== 255) targetStore.counts[langSlot] += 1;
        } else if (freq > targetStore.freqs[existingSlot]) {
          targetStore.freqs[existingSlot] = freq;
          if (langSlot !== 255) {
            const oldSlot = targetStore.langSlots[existingSlot];
            if (oldSlot !== langSlot) {
              if (oldSlot !== 255) targetStore.counts[oldSlot] -= 1;
              targetStore.counts[langSlot] += 1;
              targetStore.langSlots[existingSlot] = langSlot;
            }
          }
        }
      } else {
        const prevFreq = targetStore.get(word);
        if (prevFreq === undefined || freq > prevFreq) {
          targetStore.set(word, freq);
          if (wordLangMap && langId) {
            wordLangMap.set(word, langId);
          }
        }
      }
    }
  }

  function indexSymSpellWord(index, i, del1Quotas, del2Quotas, symCounts) {
    const langSlot = index.wordLangIdx[i];
    if (langSlot === 255 || symCounts[langSlot] >= del1Quotas[langSlot]) return false;

    const count = (symCounts[langSlot] += 1);
    const norm = index.norms[i];
    const wLen = norm.length;
    if (wLen < 2) return true;

    const delMap = index.delMap;
    // Префиксный SymSpell (prefixLength = 7): удаления генерируются строго по первым 7 символам.
    const pLen = wLen > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : wLen;
    for (let c = 0; c < pLen; c += 1) {
      CODE_BUF_A[c] = norm.charCodeAt(c);
    }

    if (wLen > SYMSPELL_PREFIX_LEN) {
      addToDelMap(delMap, hashCodesSkip(CODE_BUF_A, pLen, -1, -1), i);
    }

    const allowD2 =
      count <= del2Quotas[langSlot] && (wLen >= 5 || (wLen >= 3 && index.freqs[i] >= 2500));

    for (let j = 0; j < pLen; j += 1) {
      if (j > 0 && CODE_BUF_A[j] === CODE_BUF_A[j - 1]) continue;
      addToDelMap(delMap, hashCodesSkip(CODE_BUF_A, pLen, j, -1), i);
      if (allowD2) {
        for (let k = j + 1; k < pLen; k += 1) {
          if (k > j + 1 && CODE_BUF_A[k] === CODE_BUF_A[k - 1]) continue;
          addToDelMap(delMap, hashCodesSkip(CODE_BUF_A, pLen, j, k), i);
        }
      }
    }
    return true;
  }

  function runSymSpellChunked(index, activeLangs, chunkSize, onComplete, hotEnabled) {
    const del1Quotas = new Int32Array(activeLangs.length);
    const del2Quotas = new Int32Array(activeLangs.length);
    const hotQuotas = new Int32Array(activeLangs.length);
    const symCounts = new Int32Array(activeLangs.length);
    for (let l = 0; l < activeLangs.length; l += 1) {
      const id = activeLangs[l].id;
      del1Quotas[l] = SYMSPELL_DEL1_QUOTA[id] || 40000;
      del2Quotas[l] = SYMSPELL_DEL2_QUOTA[id] || 20000;
      hotQuotas[l] = hotEnabled ? Math.min(SYMSPELL_HOT_QUOTA[id] || 1500, del1Quotas[l]) : 0;
    }

    const totalWords = index.totalWords;
    let totalQuota = 0;
    let totalHotTarget = 0;
    for (let l = 0; l < del1Quotas.length; l += 1) {
      totalQuota += del1Quotas[l];
      totalHotTarget += hotQuotas[l];
    }

    let cursor = 0;
    let totalIndexed = 0;
    let cpuMs = 0;
    const wallStart = performance.now();

    // Горячее ядро: синхронно индексируем топ ~5000 частых слов (~25-40 мс),
    // чтобы популярные опечатки исправлялись мгновенно с 1-й миллисекунды старта SW.
    if (totalHotTarget > 0 && totalWords > 0) {
      const hotStart = performance.now();
      let hotDone = 0;
      while (cursor < totalWords && hotDone < totalHotTarget) {
        const langSlot = index.wordLangIdx[cursor];
        if (langSlot !== 255 && symCounts[langSlot] < hotQuotas[langSlot]) {
          if (indexSymSpellWord(index, cursor, del1Quotas, del2Quotas, symCounts)) {
            hotDone += 1;
            totalIndexed += 1;
          }
          cursor += 1;
        } else {
          // Если один из языков уже заполнил горячую квоту, останавливаемся на первом
          // неиндексированном слове, чтобы чанковый проход не пропустил его.
          break;
        }
      }
      cpuMs += performance.now() - hotStart;
      index.symSpellHotReady = true;
      index.symSpellProgress = totalQuota > 0 ? Math.min(1, totalIndexed / totalQuota) : 1;
      index.symSpellCpuMs = cpuMs;
      index.symSpellTimeMs = cpuMs;
      index.symSpellWallMs = performance.now() - wallStart;
    }

    if (cursor >= totalWords || totalIndexed >= totalQuota) {
      index.symSpellHotReady = true;
      index.symSpellReady = true;
      index.symSpellProgress = 1;
      if (typeof onComplete === 'function') {
        onComplete(index);
      }
      index.symSpellPromise = Promise.resolve(index);
      return index.symSpellPromise;
    }

    index.symSpellPromise = new Promise((resolve) => {
      function step() {
        if (index._cancelled) {
          resolve(index);
          return;
        }
        const t0 = performance.now();
        let inChunk = 0;
        let scanned = 0;
        const maxScan = chunkSize * 4;

        while (cursor < totalWords && inChunk < chunkSize && scanned < maxScan) {
          if (indexSymSpellWord(index, cursor, del1Quotas, del2Quotas, symCounts)) {
            inChunk += 1;
            totalIndexed += 1;
          }
          cursor += 1;
          scanned += 1;
          if (totalIndexed >= totalQuota) break;
        }

        cpuMs += performance.now() - t0;
        index.symSpellProgress = totalQuota > 0 ? Math.min(1, totalIndexed / totalQuota) : 1;
        index.symSpellCpuMs = cpuMs;
        index.symSpellTimeMs = cpuMs;
        index.symSpellWallMs = performance.now() - wallStart;

        if (cursor >= totalWords || totalIndexed >= totalQuota) {
          index.symSpellReady = true;
          index.symSpellProgress = 1;
          if (typeof onComplete === 'function') {
            onComplete(index);
          }
          resolve(index);
          return;
        }

        setTimeout(step, 0);
      }

      setTimeout(step, 0);
    });

    return index.symSpellPromise;
  }

  function buildSearchIndex(source, activeLangs, wordLangMap, foldCfg, opts) {
    const coreStart = performance.now();
    const cfg = foldCfg || buildFoldConfig();
    const options = opts || {};
    const chunkSize = Math.max(Number(options.symSpellChunkSize) || SYMSPELL_CHUNK_SIZE, 250);
    const asyncSymSpell = Boolean(options.asyncSymSpell);

    let totalWords = 0;
    let words;
    let norms;
    let freqs;
    let wordLangIdx;
    let preSortedIndices = null;
    let hasPrecomputedNorms = false;

    if (source && source._isSnapshot) {
      // Быстрое восстановление из IndexedDB-кэша без повторного парсинга и сортировок.
      words = source.words;
      norms = source.norms;
      freqs = source.freqs instanceof Int32Array ? source.freqs : new Int32Array(source.freqs);
      wordLangIdx =
        source.wordLangIdx instanceof Uint8Array ? source.wordLangIdx : new Uint8Array(source.wordLangIdx);
      preSortedIndices =
        source.sortedIndices instanceof Int32Array ? source.sortedIndices : new Int32Array(source.sortedIndices);
      totalWords = words.length;
      hasPrecomputedNorms = Array.isArray(norms) && norms.length === totalWords;
      if (!hasPrecomputedNorms) {
        norms = new Array(totalWords);
      }
    } else if (source && source._isCollector) {
      totalWords = source.words.length;
      const rawWords = source.words;
      const rawFreqs = source.freqs;
      const rawSlots = source.langSlots;
      source.wordToSlot = null;

      const order = sortOrderByFreqDesc(rawFreqs, totalWords);

      words = new Array(totalWords);
      norms = new Array(totalWords);
      freqs = new Int32Array(totalWords);
      wordLangIdx = new Uint8Array(totalWords);

      for (let i = 0; i < totalWords; i += 1) {
        const srcIdx = order[i];
        words[i] = rawWords[srcIdx];
        freqs[i] = rawFreqs[srcIdx];
        wordLangIdx[i] = rawSlots[srcIdx];
      }
    } else {
      // Обратная совместимость при передаче обычного Map.
      const mapKeys = Array.from(source.keys());
      totalWords = mapKeys.length;
      const tmpFreqs = new Float64Array(totalWords);
      for (let i = 0; i < totalWords; i += 1) {
        tmpFreqs[i] = source.get(mapKeys[i]);
      }
      const order = sortOrderByFreqDesc(tmpFreqs, totalWords);

      const langIdToSlot = Object.create(null);
      for (let l = 0; l < activeLangs.length; l += 1) {
        langIdToSlot[activeLangs[l].id] = l;
      }

      words = new Array(totalWords);
      norms = new Array(totalWords);
      freqs = new Int32Array(totalWords);
      wordLangIdx = new Uint8Array(totalWords);
      for (let i = 0; i < totalWords; i += 1) {
        const w = mapKeys[order[i]];
        words[i] = w;
        freqs[i] = tmpFreqs[order[i]];
        const lid = wordLangMap ? (wordLangMap.get(w) || '') : '';
        wordLangIdx[i] = lid && Object.prototype.hasOwnProperty.call(langIdToSlot, lid) ? langIdToSlot[lid] : 255;
      }
    }

    let ruSlot = -1;
    let ruPhoneticCount = 0;
    for (let l = 0; l < activeLangs.length; l += 1) {
      if (activeLangs[l].id === 'ru') {
        ruSlot = l;
        break;
      }
    }

    let totalQuota = 0;
    for (let l = 0; l < activeLangs.length; l += 1) {
      totalQuota += SYMSPELL_DEL1_QUOTA[activeLangs[l].id] || 40000;
    }
    const delPow2 = totalQuota <= 35000 ? 18 : totalQuota <= 70000 ? 19 : 20;
    const delPoolCap = totalQuota <= 35000 ? 65536 : 262144;

    const foldAliasMap = new Map();
    const hotShortBuckets = new Map();
    const delMap = createFlatDelMap(delPow2, delPoolCap);
    const ruPhoneticMap = new Map();
    const strictYoMap = new Map();
    const byPrefix2 = preSortedIndices ? null : new Map();
    const yoIndices = [];

    const langsWithFold = (activeLangs || []).filter((lang) => lang.foldRe);
    const ambiguousSet = new Set();
    for (let l = 0; l < langsWithFold.length; l += 1) {
      for (const form of langsWithFold[l].ambiguousFoldSet) {
        ambiguousSet.add(form);
      }
    }

    for (let i = 0; i < totalWords; i += 1) {
      const word = words[i];
      const norm = hasPrecomputedNorms ? norms[i] : normalizeWithFold(word, cfg);
      if (!hasPrecomputedNorms) {
        norms[i] = norm;
      }
      if (word !== norm) {
        yoIndices.push(i);
      }

      const p2Key = norm.length >= 2 ? norm.slice(0, 2) : norm;
      if (byPrefix2) {
        let p2List = byPrefix2.get(p2Key);
        if (!p2List) {
          p2List = [];
          byPrefix2.set(p2Key, p2List);
        }
        p2List.push(i);
      }

      const p1 = norm[0];
      let b1 = hotShortBuckets.get(p1);
      if (!b1) {
        b1 = [];
        hotShortBuckets.set(p1, b1);
      }
      if (b1.length < SHORT_BUCKET_CAP) {
        b1.push(i);
      }

      if (norm.length >= 2) {
        let b2 = hotShortBuckets.get(p2Key);
        if (!b2) {
          b2 = [];
          hotShortBuckets.set(p2Key, b2);
        }
        if (b2.length < SHORT_BUCKET_CAP) {
          b2.push(i);
        }
      }

      if (wordLangIdx[i] === ruSlot && ruPhoneticCount < PHONETIC_INDEX_QUOTA && norm.length >= 3) {
        ruPhoneticCount += 1;
        const pk = ruPhoneticKey(norm);
        if (pk && pk.length >= 2) {
          addToIndexMap(ruPhoneticMap, pk, i);
        }
      }
    }

    // Плоский отсортированный Int32Array индексов без дублирующего строкового массива sortedNorms.
    let sortedIndices = preSortedIndices;
    if (!sortedIndices) {
      const p2Keys = Array.from(byPrefix2.keys()).sort();
      sortedIndices = new Int32Array(totalWords);
      let cursor = 0;
      for (let g = 0; g < p2Keys.length; g += 1) {
        const group = byPrefix2.get(p2Keys[g]);
        group.sort((a, b) => (norms[a] < norms[b] ? -1 : norms[a] > norms[b] ? 1 : a - b));
        for (let m = 0; m < group.length; m += 1) {
          sortedIndices[cursor] = group[m];
          cursor += 1;
        }
      }
      byPrefix2.clear();
    }

    for (let y = 0; y < yoIndices.length; y += 1) {
      const i = yoIndices[y];
      const word = words[i];
      const norm = norms[i];
      if (!foldAliasMap.has(norm)) {
        const range = findExactNormRange(norms, sortedIndices, norm);
        if (range.end - range.start === 1) {
          foldAliasMap.set(norm, sortedIndices[range.start]);
        } else if (range.end > range.start) {
          const list = new Array(range.end - range.start);
          for (let r = range.start; r < range.end; r += 1) {
            list[r - range.start] = sortedIndices[r];
          }
          foldAliasMap.set(norm, list);
        }
      }
      if (langsWithFold.length > 0 && !ambiguousSet.has(norm) && !strictYoMap.has(norm)) {
        const eIdx = findExactWordIndexInArrays(words, norms, sortedIndices, norm, norm);
        const eFreq = eIdx !== -1 ? freqs[eIdx] : 0;
        if (eFreq === 0 || freqs[i] >= eFreq * 0.25) {
          strictYoMap.set(norm, word);
        }
      }
    }

    for (let l = 0; l < langsWithFold.length; l += 1) {
      const curated = langsWithFold[l].curatedStrictFoldForms || [];
      for (let i = 0; i < curated.length; i += 1) {
        const strictWord = curated[i];
        const baseForm = normalizeWithFold(strictWord, cfg);
        if (!ambiguousSet.has(baseForm)) {
          strictYoMap.set(baseForm, strictWord);
        }
      }
    }

    const index = {
      totalWords,
      words,
      norms,
      freqs,
      wordLangIdx,
      foldAliasMap,
      hotShortBuckets,
      sortedIndices,
      delMap,
      ruPhoneticMap,
      strictYoMap,
      activeLangs,
      coreTimeMs: performance.now() - coreStart,
      symSpellHotReady: !asyncSymSpell,
      symSpellReady: !asyncSymSpell,
      symSpellProgress: asyncSymSpell ? 0 : 1,
      symSpellTimeMs: 0,
      symSpellCpuMs: 0,
      symSpellWallMs: 0,
      symSpellPromise: null,
      _cancelled: false
    };

    if (asyncSymSpell) {
      runSymSpellChunked(
        index,
        activeLangs,
        chunkSize,
        options.onSymSpellComplete,
        options.hotSymSpell !== false
      );
    } else {
      const symStart = performance.now();
      const del1Quotas = new Int32Array(activeLangs.length);
      const del2Quotas = new Int32Array(activeLangs.length);
      const symCounts = new Int32Array(activeLangs.length);
      for (let l = 0; l < activeLangs.length; l += 1) {
        const id = activeLangs[l].id;
        del1Quotas[l] = SYMSPELL_DEL1_QUOTA[id] || 40000;
        del2Quotas[l] = SYMSPELL_DEL2_QUOTA[id] || 20000;
      }
      for (let i = 0; i < totalWords; i += 1) {
        indexSymSpellWord(index, i, del1Quotas, del2Quotas, symCounts);
      }
      index.symSpellTimeMs = performance.now() - symStart;
      index.symSpellCpuMs = index.symSpellTimeMs;
      index.symSpellWallMs = index.symSpellTimeMs;
      index.symSpellPromise = Promise.resolve(index);
    }

    return index;
  }
  /**
   * Компактный O(1) LRU-кеш результатов поиска/автокоррекции.
   */
  function createQueryCache(maxSize) {
    const cap = Math.max(Number(maxSize) || DEFAULT_LRU_CAPACITY, 50);
    const map = new Map();
    let hits = 0;
    let misses = 0;

    return {
      capacity: cap,
      get(key) {
        if (!map.has(key)) {
          misses += 1;
          return null;
        }
        const val = map.get(key);
        map.delete(key);
        map.set(key, val);
        hits += 1;
        return val;
      },
      set(key, value) {
        if (map.has(key)) {
          map.delete(key);
        } else if (map.size >= cap) {
          const oldestKey = map.keys().next().value;
          map.delete(oldestKey);
        }
        map.set(key, value);
      },
      clear() {
        map.clear();
      },
      deleteWhere(predicate) {
        if (typeof predicate !== 'function' || map.size === 0) return 0;
        let removed = 0;
        for (const k of map.keys()) {
          if (predicate(k)) {
            map.delete(k);
            removed += 1;
          }
        }
        return removed;
      },
      getStats() {
        const total = hits + misses;
        return {
          size: map.size,
          capacity: cap,
          hits,
          misses,
          hitRate: total > 0 ? (hits / total) * 100 : 0
        };
      },
      resetStats() {
        hits = 0;
        misses = 0;
      }
    };
  }

  function buildCacheKey(kind, lowerOrRaw, prevWord, limit, opts, settings, index, personalKeyVersion, nowMs) {
    const agg = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const yo = opts.yoMode || settings.yoMode || 'force';
    const langsKey = index && index.activeLangIds ? index.activeLangIds.join(',') : '';
    const adaptiveEnabled =
      opts.adaptiveAutocorrect !== undefined
        ? opts.adaptiveAutocorrect !== false
        : settings.adaptiveAutocorrect !== false;
    const flags =
      (opts.allowAutocorrect !== false ? 1 : 0) |
      (opts.allowTypos !== false ? 2 : 0) |
      (opts.allowLayout !== false ? 4 : 0) |
      ((opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false) ? 8 : 0) |
      ((opts.keyboardProximity !== undefined ? opts.keyboardProximity !== false : settings.keyboardProximity !== false) ? 16 : 0) |
      ((opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false) ? 32 : 0) |
      ((opts.protectSlang !== undefined ? opts.protectSlang !== false : settings.protectSlang !== false) ? 64 : 0) |
      ((opts.translitSuggestions !== undefined ? opts.translitSuggestions !== false : settings.translitSuggestions !== false) ? 128 : 0) |
      (adaptiveEnabled ? 256 : 0) |
      ((opts.semanticRerank !== undefined ? opts.semanticRerank !== false : settings.semanticRerank !== false) ? 512 : 0) |
      (opts.isBOS ? 1024 : 0) |
      ((opts.neuralRerank !== undefined ? opts.neuralRerank !== false : settings.neuralRerank !== false) ? 2048 : 0) |
      (opts.ghostCompose ? 4096 : 0) |
      ((opts.siteStyleAdaptation !== undefined ? opts.siteStyleAdaptation !== false : settings.siteStyleAdaptation !== false) ? 8192 : 0) |
      (opts.autoYo !== false ? 16384 : 0);
    const minLen = Math.min(Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2), 5);
    const prio = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const dir = opts.layoutDirection || settings.layoutDirection || 'both';
    const pkVer = adaptiveEnabled ? (Number(personalKeyVersion) || 0) : 0;
    const domainTag =
      (opts.siteStyleAdaptation !== undefined ? opts.siteStyleAdaptation !== false : settings.siteStyleAdaptation !== false) &&
      opts.siteHost &&
      typeof classifySiteDomain === 'function'
        ? classifySiteDomain(opts.siteHost)
        : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const prev3Lower = opts.prev3Word ? String(opts.prev3Word).trim().toLowerCase() : '';
    const prev4Lower = opts.prev4Word ? String(opts.prev4Word).trim().toLowerCase() : '';
    const prevPunct = opts.prevPunct ? String(opts.prevPunct).trim() : '';
    const prevClauseLower = opts.prevClauseWord ? String(opts.prevClauseWord).trim().toLowerCase() : '';
    let leftCtxHash = 0;
    const leftCtx = opts.leftContext;
    if (Array.isArray(leftCtx) && leftCtx.length > 0) {
      leftCtxHash = 2166136261 | 0;
      const capL = Math.min(leftCtx.length, 10);
      for (let i = 0; i < capL; i += 1) {
        const w = String(leftCtx[i] || '').toLowerCase();
        for (let c = 0; c < w.length; c += 1) {
          leftCtxHash = Math.imul(leftCtxHash ^ w.charCodeAt(c), 16777619);
        }
        leftCtxHash = Math.imul(leftCtxHash ^ 13, 16777619);
      }
    }
    let topicHash = 0;
    const topicWords = opts.topicWords;
    if (Array.isArray(topicWords) && topicWords.length > 0) {
      topicHash = 2166136261 | 0;
      const cap = Math.min(topicWords.length, 32);
      for (let i = 0; i < cap; i += 1) {
        const w = String(topicWords[i] || '');
        for (let c = 0; c < w.length; c += 1) {
          topicHash = Math.imul(topicHash ^ w.charCodeAt(c), 16777619);
        }
        topicHash = Math.imul(topicHash ^ 9, 16777619);
      }
    }
    let sessionHash = 0;
    const sessionWords = opts.sessionWords;
    if (Array.isArray(sessionWords) && sessionWords.length > 0) {
      sessionHash = 2166136261 | 0;
      const capS = Math.min(sessionWords.length, 24);
      for (let i = 0; i < capS; i += 1) {
        const item = sessionWords[i];
        const word = typeof item === 'string' ? item : (item && item.word ? String(item.word) : '');
        const count = Number(item && item.count) || 1;
        const proper = item && item.isProper !== undefined ? Boolean(item.isProper) : /^[А-ЯЁA-Z]/.test(word.trim());
        const w = JSON.stringify([word, count, proper]);
        for (let c = 0; c < w.length; c += 1) {
          sessionHash = Math.imul(sessionHash ^ w.charCodeAt(c), 16777619);
        }
        sessionHash = Math.imul(sessionHash ^ 11, 16777619);
      }
    }
    const extraCtxTag =
      prev3Lower || prev4Lower || prevPunct || prevClauseLower
        ? `|x${prev4Lower}\t${prev3Lower}\t${prevPunct}\t${prevClauseLower}`
        : '';
    const leftCtxTag = leftCtxHash !== 0 ? `|l${leftCtxHash >>> 0}` : '';
    const sessTag = sessionHash !== 0 ? `|s${sessionHash >>> 0}` : '';
    const domTag = domainTag ? `|d${domainTag}` : '';
    const nowTag = Number.isFinite(nowMs) ? `|n${nowMs}` : '';
    // Keep normalized fields for pair invalidation, preserve case for lookback rules.
    const rawPrev = JSON.stringify([opts.prevWord || '', opts.prev2Word || '']);
    return `${kind}|${lowerOrRaw}|${prev2Lower}|${prevWord}|${agg}|${yo}|${langsKey}|${limit}|${flags}|${minLen}|${prio}|${dir}|t${topicHash >>> 0}|pk${pkVer}${extraCtxTag}${leftCtxTag}${sessTag}${domTag}${nowTag}|r${rawPrev}`;
  }

  function isRussianSilentInsert(target, pos) {
    const ch = target[pos];
    const prev = pos > 0 ? target[pos - 1] : '';
    const next = pos + 1 < target.length ? target[pos + 1] : '';
    const next2 = pos + 2 < target.length ? target[pos + 2] : '';
    if (ch === 'ь' && (prev === 'т' || next === 'с')) return true;
    if (ch === 'д' && (next === 'ц' || (prev === 'з' && next === 'н'))) return true;
    if (ch === 'т' && prev === 'с' && next === 'н') return true;
    if (ch === 'л' && next === 'н' && next2 === 'ц') return true;
    if (ch === 'в' && (next === 'с' || prev === 'а') && (next === 'с' || next2 === 'т')) return true;
    if (ch === 'й' && /[аеёиоуыэюя]/.test(prev) && next !== '') return true;
    return false;
  }

  // The keyboard geometry is fixed per registry layout. Quantize once,
  // outside the word-pair DP. Never cache query text or personal discounts.
  const keyCostTables = new WeakMap();
  function getKeyCostTable(lang) {
    const positions = lang.keyPositions;
    if (!positions) return null;
    let table = keyCostTables.get(positions);
    if (table) return table;
    table = Object.create(null);
    const keys = Object.keys(positions);
    for (const a of keys) {
      const row = table[a] = Object.create(null);
      for (const b of keys) {
        const d = getKeyDistance(a, b, lang);
        row[b] = d <= 1.45 ? 0.35 : d <= 2.35 ? 0.75 : 1.20;
      }
    }
    keyCostTables.set(positions, table);
    return table;
  }

  function computeWeightedDamerauLevenshtein(query, target, lang, keyboardProximity, maxEdits, personalKeyDiscounts) {
    const m = query.length;
    const n = target.length;
    if (m === 0 || n === 0 || m > MAX_DP_LEN || n > MAX_DP_LEN || Math.abs(m - n) > maxEdits) {
      return { cost: 99, edits: 99 };
    }

    const isRu = Boolean(lang && lang.id === 'ru');
    const keyCosts = keyboardProximity && lang ? getKeyCostTable(lang) : null;
    const fallbackCost = keyboardProximity && lang ? 1.20 : 0.75;
    const personalOmitRow = personalKeyDiscounts ? personalKeyDiscounts._omit : null;
    const costBuf = DP_COST_BUF;
    const editBuf = DP_EDIT_BUF;
    const stride = DP_STRIDE;

    costBuf[0] = 0;
    editBuf[0] = 0;
    for (let i = 1; i <= m; i += 1) {
      const qChar = query[i - 1];
      const stepCost = i >= 2 && qChar === query[i - 2] ? 0.42 : 0.80;
      costBuf[i * stride] = costBuf[(i - 1) * stride] + stepCost;
      editBuf[i * stride] = i;
    }
    for (let j = 1; j <= n; j += 1) {
      const tChar = target[j - 1];
      let stepCost = 0.65;
      if (tChar === "'") stepCost = 0.20;
      else if (tChar === '-') stepCost = 0.25;
      else if (j >= 2 && tChar === target[j - 2]) stepCost = 0.42;
      else if (isRu && isRussianSilentInsert(target, j - 1)) stepCost = 0.35;
      if (personalOmitRow && stepCost > PERSONAL_OMIT_MIN_INS_COST) {
        const rawOmit = personalOmitRow[tChar];
        if (rawOmit > 0) {
          const clampedOmit = rawOmit > PERSONAL_OMIT_MAX_DISCOUNT ? PERSONAL_OMIT_MAX_DISCOUNT : rawOmit;
          stepCost = Math.max(PERSONAL_OMIT_MIN_INS_COST, stepCost - clampedOmit);
        }
      }
      costBuf[j] = costBuf[j - 1] + stepCost;
      editBuf[j] = j;
    }

    for (let i = 1; i <= m; i += 1) {
      const qChar = query[i - 1];
      const qPrev = i >= 2 ? query[i - 2] : '';
      const qNext = i < m ? query[i] : '';
      const keyRow = keyCosts && keyCosts[qChar];
      const personalRow = personalKeyDiscounts ? personalKeyDiscounts[qChar] : null;
      const rowOff = i * stride;
      const prevRowOff = (i - 1) * stride;

      let delCost = 0.85;
      if (qChar === qPrev || qChar === qNext) {
        delCost = 0.42;
      } else if (isRu && (qChar === 'ь' || qChar === 'ъ') && qPrev === 'т') {
        delCost = 0.32;
      } else if (keyRow && (keyRow[qPrev] === 0.35 || keyRow[qNext] === 0.35)) {
        delCost = 0.60;
      }

      for (let j = 1; j <= n; j += 1) {
        const tChar = target[j - 1];
        let subStepCost = 0;
        let subEdits = 0;
        if (qChar !== tChar) {
          subEdits = 1;
          const keyCost = keyRow?.[tChar] ?? fallbackCost;
          if (isRu) {
            const subRow = RU_SUB_COST_MAP[qChar];
            const phonCost = (subRow && subRow[tChar]) || 99;
            subStepCost = Math.min(keyCost, phonCost);
          } else {
            subStepCost = keyCost;
          }
          if (personalRow) {
            const rawDisc = personalRow[tChar];
            if (rawDisc > 0) {
              const clampedDisc = rawDisc > PERSONAL_KEY_MAX_DISCOUNT ? PERSONAL_KEY_MAX_DISCOUNT : rawDisc;
              subStepCost = Math.max(PERSONAL_KEY_MIN_SUB_COST, subStepCost - clampedDisc);
            }
          }
        }

        let bestCost = costBuf[prevRowOff + (j - 1)] + subStepCost;
        let bestEdits = editBuf[prevRowOff + (j - 1)] + subEdits;

        const dCost = costBuf[prevRowOff + j] + delCost;
        const dEdits = editBuf[prevRowOff + j] + 1;
        if (dCost < bestCost || (dCost === bestCost && dEdits < bestEdits)) {
          bestCost = dCost;
          bestEdits = dEdits;
        }

        let insStepCost = 0.65;
        if (tChar === "'") insStepCost = 0.20;
        else if (tChar === '-') insStepCost = 0.25;
        else if ((j >= 2 && tChar === target[j - 2]) || (j < n && tChar === target[j])) insStepCost = 0.42;
        else if (isRu && isRussianSilentInsert(target, j - 1)) insStepCost = 0.35;
        if (personalOmitRow && insStepCost > PERSONAL_OMIT_MIN_INS_COST) {
          const rawOmit = personalOmitRow[tChar];
          if (rawOmit > 0) {
            const clampedOmit = rawOmit > PERSONAL_OMIT_MAX_DISCOUNT ? PERSONAL_OMIT_MAX_DISCOUNT : rawOmit;
            insStepCost = Math.max(PERSONAL_OMIT_MIN_INS_COST, insStepCost - clampedOmit);
          }
        }

        const iCost = costBuf[rowOff + (j - 1)] + insStepCost;
        const iEdits = editBuf[rowOff + (j - 1)] + 1;
        if (iCost < bestCost || (iCost === bestCost && iEdits < bestEdits)) {
          bestCost = iCost;
          bestEdits = iEdits;
        }

        if (i >= 2 && j >= 2 && qChar === target[j - 2] && qPrev === tChar && qChar !== qPrev) {
          const tCost = costBuf[(i - 2) * stride + (j - 2)] + 0.40;
          const tEdits = editBuf[(i - 2) * stride + (j - 2)] + 1;
          if (tCost < bestCost || (tCost === bestCost && tEdits < bestEdits)) {
            bestCost = tCost;
            bestEdits = tEdits;
          }
        }

        costBuf[rowOff + j] = bestCost;
        editBuf[rowOff + j] = bestEdits;
      }
    }

    return {
      cost: costBuf[m * stride + n],
      edits: editBuf[m * stride + n]
    };
  }

  function computePersonalAdjacentTieBonus(query, target, lang, keyboardProximity, personalKeyDiscounts) {
    if (!personalKeyDiscounts || !query || !target || query.length !== target.length) {
      return 0;
    }
    let diffIdx = -1;
    for (let k = 0; k < query.length; k += 1) {
      if (query[k] !== target[k]) {
        if (diffIdx !== -1) return 0;
        diffIdx = k;
      }
    }
    if (diffIdx === -1) return 0;

    const qChar = query[diffIdx];
    const tChar = target[diffIdx];
    const row = personalKeyDiscounts[qChar];
    const rawDisc = row ? row[tChar] : 0;
    if (!(rawDisc > 0)) return 0;

    const clampedDisc = rawDisc > PERSONAL_KEY_MAX_DISCOUNT ? PERSONAL_KEY_MAX_DISCOUNT : rawDisc;
    let keyCost = 0.75;
    if (keyboardProximity && lang) {
      const dist = getKeyDistance(qChar, tChar, lang);
      if (dist <= 1.45) keyCost = 0.35;
      else if (dist <= 2.35) keyCost = 0.75;
      else keyCost = 1.20;
    }
    let baseSubCost = keyCost;
    if (lang && lang.id === 'ru') {
      const subRow = RU_SUB_COST_MAP[qChar];
      const phonCost = (subRow && subRow[tChar]) || 99;
      baseSubCost = Math.min(keyCost, phonCost);
    }

    const appliedInCost = baseSubCost - Math.max(PERSONAL_KEY_MIN_SUB_COST, baseSubCost - clampedDisc);
    const unusedDisc = clampedDisc - appliedInCost;
    if (unusedDisc <= 1e-9) return 0;
    return Math.min(PERSONAL_ADJ_MAX_BONUS, Math.round(unusedDisc * 1.35 * 1000) / 1000);
  }

  function isOneCharShift2(a, b) {
    if (a.length !== b.length || a.length < 4) return false;
    const len = a.length;
    let l = 0;
    while (l < len && a[l] === b[l]) l += 1;
    let r = len - 1;
    while (r >= 0 && a[r] === b[r]) r -= 1;
    if (r - l !== 2) return false;
    return (
      (a[l] === b[l + 1] && a[l + 1] === b[l + 2] && a[l + 2] === b[l]) ||
      (a[l] === b[l + 2] && a[l + 1] === b[l] && a[l + 2] === b[l + 1])
    );
  }

  function isIgnored(word, ignoredWordsSet) {
    if (!word || !ignoredWordsSet || ignoredWordsSet.size === 0) return false;
    return ignoredWordsSet.has(String(word).trim().toLowerCase());
  }

  function resolveWordLangPriorityWeight(wordLang, priorityLang) {
    if (!priorityLang || priorityLang === 'auto' || !wordLang) return 1;
    return wordLang === priorityLang ? 1.85 : 1;
  }

  function computeRecencyDecay(updatedAt, halfLifeDays, floor, nowMs) {
    if (!updatedAt || updatedAt <= 0) return 1;
    const now = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
    const ageDays = Math.max(0, (now - updatedAt) / 86400000);
    if (ageDays <= 0.01) return 1;
    return floor + (1 - floor) * Math.pow(0.5, ageDays / halfLifeDays);
  }

  function computeDismissalMultiplier(dismissalRec, nowMs) {
    if (!dismissalRec || !(dismissalRec.count > 0)) return 1;
    const count = Number(dismissalRec.count) || 0;
    const targetMult = count === 1 ? 0.55 : count === 2 ? 0.25 : 0.14;
    const recency = computeRecencyDecay(dismissalRec.updatedAt, 14, 0, nowMs);
    if (recency <= 0.02) return 1;
    return 1 - (1 - targetMult) * recency;
  }

  function computeEffectiveBoostScore(boostCount, updatedAt, nowMs) {
    if (!boostCount || boostCount <= 0) return 0;
    const raw = Math.min(450000, Math.round(95000 * Math.log2(boostCount + 1)));
    return Math.round(raw * computeRecencyDecay(updatedAt, 30, 0.35, nowMs));
  }

  function computeUserDictScore(entryCount, addedAt, nowMs) {
    const cnt = Math.max(1, Number(entryCount) || 1);
    const raw = Math.min(350000, Math.round(65000 + 85000 * Math.log2(cnt + 1)));
    return Math.round(raw * computeRecencyDecay(addedAt, 45, 0.55, nowMs));
  }

  function detectWordLangIdForUserEntry(word, registry, foldCfg) {
    const reg = getRegistry(registry);
    const norm = normalizeWithFold(word, foldCfg);
    for (let i = 0; i < reg.languages.length; i += 1) {
      if (reg.languages[i].singleLangLowerRe.test(norm)) {
        return reg.languages[i].id;
      }
    }
    return '';
  }

  function detectQueryLanguage(normQuery, langList) {
    const langs = Array.isArray(langList) ? langList : [];
    for (let i = 0; i < langs.length; i += 1) {
      if (langs[i].singleLangLowerRe.test(normQuery)) {
        return langs[i];
      }
    }
    return null;
  }

  function isLayoutDirectionAllowed(fromId, toId, direction) {
    if (!fromId || !toId) return false;
    if (direction === 'en_to_ru') return fromId === 'en' && toId === 'ru';
    if (direction === 'ru_to_en') return fromId === 'ru' && toId === 'en';
    return true;
  }

  function detectLayoutSourceLanguage(rawToken, lowerQuery, langList) {
    const sample = rawToken || lowerQuery;
    if (!sample) return null;
    const langs = Array.isArray(langList) ? langList : [];
    for (let i = 0; i < langs.length; i += 1) {
      const lang = langs[i];
      if (!lang.layoutSwitchTarget || !lang.layoutLowerMap) continue;
      const lowerMap = lang.layoutLowerMap;
      const upperMap = lang.layoutUpperMap;
      let allMapped = true;
      let hasNonHyphen = false;
      for (let c = 0; c < sample.length; c += 1) {
        const ch = sample[c];
        if (ch === '-') continue;
        if (lowerMap[ch] || (upperMap && upperMap[ch])) {
          hasNonHyphen = true;
        } else {
          allMapped = false;
          break;
        }
      }
      if (allMapped && hasNonHyphen) {
        return lang;
      }
    }
    return null;
  }

  function convertLayoutCaseAware(rawToken, lowerQuery, lang, reg) {
    if (!lang || !lang.layoutLowerMap) return null;
    const src = rawToken || lowerQuery;
    if (!src) return null;
    const lowerMap = lang.layoutLowerMap;
    const upperMap = lang.layoutUpperMap;
    let out = '';
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (ch === '-') {
        out += '-';
        continue;
      }
      const mapped = (upperMap && upperMap[ch]) || lowerMap[ch];
      if (!mapped) {
        return reg && typeof reg.convertByLanguageMap === 'function'
          ? reg.convertByLanguageMap(lowerQuery, lowerMap)
          : null;
      }
      out += mapped;
    }
    return out.toLowerCase();
  }

  function pickBestIndexedWordForLang(
    index,
    targetNorm,
    langId,
    strictYoEnabled,
    yoMode,
    ignoredWordsSet,
    hyphenSupport,
    foldCfg,
    userDict
  ) {
    const idxs = lookupNormIndices(index, targetNorm);
    if (!idxs || idxs.length === 0) return null;
    let bestWord = null;
    let bestFreq = 0;
    for (let i = 0; i < idxs.length; i += 1) {
      const idx = idxs[i];
      if (langId && getWordLangId(index, idx) !== langId) continue;
      let w = index.words[idx];
      if (yoMode === 'off' && w !== targetNorm) continue;
      if (!hyphenSupport && w.indexOf('-') !== -1) continue;
      if (
        strictYoEnabled &&
        normalizeWithFold(w, foldCfg) === w &&
        (!userDict || !Object.prototype.hasOwnProperty.call(userDict, w))
      ) {
        const yoV = index.strictYoMap.get(targetNorm);
        if (yoV) w = yoV;
      }
      if (isIgnored(w, ignoredWordsSet)) continue;
      const f = index.freqs[idx];
      if (!bestWord || f > bestFreq) {
        bestWord = w;
        bestFreq = f;
      }
    }
    return bestWord ? { word: bestWord, freq: bestFreq } : null;
  }

  // Scratch matrices and candidate indices can retain the last query even
  // though they are not caches. No result depends on their previous contents.
  function clearQueryScratch() {
    DP_COST_BUF.fill(0);
    DP_EDIT_BUF.fill(0);
    DEL_BUCKET_BUF.fill(0);
    CODE_BUF_A.fill(0);
  }
  const RU_PREPOSITION_CASE = Object.freeze({
    без: 'gen', для: 'gen', до: 'gen', из: 'gen', изо: 'gen', от: 'gen', ото: 'gen',
    после: 'gen', около: 'gen', кроме: 'gen', вместо: 'gen', насчёт: 'gen', насчет: 'gen',
    ради: 'gen', среди: 'gen', вокруг: 'gen', мимо: 'gen', против: 'gen', у: 'gen',
    ввиду: 'gen', вследствие: 'gen', вдоль: 'gen', возле: 'gen', внутри: 'gen', вне: 'gen',
    напротив: 'gen', поверх: 'gen', посреди: 'gen', сверх: 'gen', путём: 'gen', путем: 'gen',
    посредством: 'gen',
    к: 'dat', ко: 'dat', благодаря: 'dat', вопреки: 'dat', согласно: 'dat',
    навстречу: 'dat', подобно: 'dat', наперекор: 'dat',
    по: 'dat_pre',
    о: 'pre', об: 'pre', обо: 'pre', при: 'pre',
    с: 'ins', со: 'ins', над: 'ins', надо: 'ins', под: 'ins', подо: 'ins',
    перед: 'ins', передо: 'ins', между: 'ins',
    за: 'ins_acc',
    в: 'loc_acc', во: 'loc_acc', на: 'loc_acc', через: 'loc_acc', про: 'loc_acc', сквозь: 'loc_acc'
  });

  const RU_GOVERNING_WORD_CASE = Object.freeze({
    нет: 'gen', мало: 'gen', много: 'gen', сколько: 'gen', несколько: 'gen',
    больше: 'gen', меньше: 'gen', хватает: 'gen', недостаточно: 'gen',
    достичь: 'gen', избежать: 'gen', бояться: 'gen', ждать: 'gen', требовать: 'gen',
    помочь: 'dat', помогать: 'dat', позвонить: 'dat', написать: 'dat', ответить: 'dat',
    сказать: 'dat', передать: 'dat', отправить: 'dat', показать: 'dat', посоветовать: 'dat',
    нужен: 'dat', нужна: 'dat', нужно: 'dat', нужны: 'dat', рад: 'dat', рада: 'dat',
    благодарен: 'dat', благодарна: 'dat',
    заниматься: 'ins', пользоваться: 'ins', управлять: 'ins', владеть: 'ins',
    интересоваться: 'ins', гордиться: 'ins', являться: 'ins', стать: 'ins', становиться: 'ins',
    доволен: 'ins', довольна: 'ins', связан: 'ins', связана: 'ins', связано: 'ins',
    люблю: 'acc', любить: 'acc', вижу: 'acc', видеть: 'acc', знаю: 'acc', знать: 'acc',
    хочу: 'acc', читать: 'acc', смотреть: 'acc', слушать: 'acc', купить: 'acc',
    взять: 'acc', получить: 'acc', сделать: 'acc', выполнить: 'acc', проверить: 'acc',
    открыть: 'acc', закрыть: 'acc', удалить: 'acc', добавить: 'acc', найти: 'acc',
    понять: 'acc', обсудить: 'acc', решить: 'acc'
  });

  const RU_CASE_NOUN_EXCEPTIONS = new Set([
    'кровать', 'память', 'часть', 'область', 'власть', 'новость', 'радость', 'скорость',
    'возможность', 'необходимость', 'способность', 'стоимость', 'опасность', 'помощь',
    'ночь', 'вещь', 'печать', 'сеть', 'путь', 'жизнь', 'смерть', 'честь', 'месть',
    'шерсть', 'нефть', 'мать', 'дочь', 'зять', 'тесть', 'плоть', 'клеть', 'плеть',
    'нить', 'суть', 'жуть', 'муть', 'ртуть', 'грусть', 'пасть', 'масть', 'горсть', 'кость'
  ]);

  const RU_VERB_INF_RE = /(?:ать|ять|еть|ить|ыть|уть|оть|ться|ти)$/;
  const RU_VERB_FINITE_RE = /(?:ешь|ёшь|ишь|ете|ёте|ите|ут|ют|ят|ал|ала|али|или|ели|оли|ает|яет|ует|юет|айте|яйте|аю|яю|аем|яем)$/;
  const RU_GEN_END_RE = /(?:ов|ев|ей|ого|его|ых|их|ости|ести|ения|ания|ия)$/;
  const RU_DAT_END_RE = /(?:ому|ему|ам|ям|ым|им|у|ю|ости|ести|[^аеёиоуыэюя]е)$/;
  const RU_PRE_END_RE = /(?:ах|ях|ом|ем|ости|ести|ении|ании|ии|де)$/;
  const RU_POST_PRE_NOUN_RE = /(?:ах|ях|ости|ести|ении|ании|ии|тии|де)$/;
  const RU_INS_END_RE = /(?:ами|ями|ыми|ими|ом|ем|ём|ой|ей|ою|ею|ью)$/;
  const RU_LOC_ACC_END_RE = /(?:ах|ях|е|у|ю|ости|ести|ении|ании|ию)$/;
  const RU_ACC_END_RE = /(?:у|ю|а|я|ость|есть)$/;

  const RU_INFINITIVE_TRIGGERS = new Set([
    'хочу', 'хочет', 'хотим', 'хотите', 'хотят', 'хотел', 'хотела', 'хотели',
    'могу', 'может', 'можем', 'можете', 'могут', 'смогу', 'сможет', 'сможем', 'сможете',
    'нужно', 'надо', 'необходимо', 'стоит', 'можно', 'нельзя',
    'должен', 'должна', 'должны', 'готов', 'готова', 'готовы',
    'буду', 'будет', 'будем', 'будете', 'будут',
    'стал', 'стала', 'стали', 'начал', 'начала', 'начали',
    'успел', 'успела', 'успели', 'забыл', 'забыла', 'забыли',
    'решил', 'решила', 'решили', 'попробуй', 'попробую', 'постараюсь',
    'планирую', 'собираюсь', 'придётся', 'придется', 'пришлось',
    'удалось', 'получилось', 'пора', 'лучше', 'проще', 'сложно', 'трудно', 'важно', 'интересно', 'приятно',
    'люблю', 'любит', 'любим', 'любите', 'любят',
    'умею', 'умеет', 'умеем', 'умеете', 'умеют',
    'начинаю', 'продолжаю', 'перестал', 'перестала', 'перестали'
  ]);

  function getRuAdjectiveCaseAgreementMultiplier(prev2Lower, prevLower, rawWord) {
    if (!prevLower || prevLower.length < 4 || !rawWord || rawWord.length < 4) return 1;
    if (RU_PREPOSITION_CASE[prevLower] || RU_GOVERNING_WORD_CASE[prevLower]) return 1;
    if (!/[а-яё]/.test(prevLower) || !/[а-яё]/.test(rawWord)) return 1;

    const prev2Case = prev2Lower ? RU_PREPOSITION_CASE[prev2Lower] || RU_GOVERNING_WORD_CASE[prev2Lower] || '' : '';

    if (/(?:ого|его)$/.test(prevLower)) {
      return /(?:а|я|и|ы|ов|ев|ей|ения|ания|ия)$/.test(rawWord) ? 2.2 : 1;
    }
    if (/(?:ому|ему)$/.test(prevLower)) {
      return /(?:у|ю|и|е|ам|ям)$/.test(rawWord) ? 2.5 : 1;
    }
    if (/(?:ом|ем)$/.test(prevLower) && (prev2Case === 'pre' || prev2Case === 'loc_acc')) {
      return /(?:е|и|у|ю|ии|ении|ании)$/.test(rawWord) ? 2.2 : 1;
    }
    if (/(?:ым|им)$/.test(prevLower)) {
      if (prev2Case === 'ins' || prev2Case === 'ins_acc') {
        return RU_INS_END_RE.test(rawWord) ? 2.6 : 1;
      }
      if (prev2Case === 'dat' || prev2Case === 'dat_pre') {
        return /(?:ам|ям)$/.test(rawWord) ? 2.5 : 1;
      }
      return /(?:ом|ем|ём|ам|ям|ью)$/.test(rawWord) ? 2.0 : 1;
    }
    if (/(?:ыми|ими)$/.test(prevLower)) {
      return /(?:ами|ями|ьми)$/.test(rawWord) ? 2.6 : 1;
    }
    if (/(?:ых|их)$/.test(prevLower)) {
      if (prev2Case === 'pre' || prev2Case === 'loc_acc') {
        return /(?:ах|ях)$/.test(rawWord) ? 2.5 : 1;
      }
      return /(?:ов|ев|ей|ий|ин|ок)$/.test(rawWord) ? 2.6 : 1;
    }
    if (/(?:ую|юю)$/.test(prevLower)) {
      return /(?:у|ю|ь)$/.test(rawWord) ? 2.2 : 1;
    }
    if (/(?:ой|ей)$/.test(prevLower)) {
      if (prev2Case === 'gen') {
        return /(?:ы|и|ой|ей)$/.test(rawWord) ? 2.0 : 1;
      }
      if (prev2Case === 'ins' || prev2Case === 'ins_acc') {
        return /(?:ой|ей|ою|ею|ью)$/.test(rawWord) ? 2.4 : 1;
      }
      if (prev2Case === 'pre' || prev2Case === 'loc_acc' || prev2Case === 'dat' || prev2Case === 'dat_pre') {
        return /(?:е|и|ии)$/.test(rawWord) ? 2.2 : 1;
      }
    }
    return 1;
  }

  function getRuGrammarCaseMultiplier(prev2Lower, prevLower, rawWord) {
    if (!prevLower || !rawWord || rawWord.length < 4) return 1;
    const w = rawWord.toLowerCase();
    if (!/[а-яё]/.test(w)) return 1;

    const prepCase = RU_PREPOSITION_CASE[prevLower];
    const govCase = !prepCase ? RU_GOVERNING_WORD_CASE[prevLower] : '';
    const isInfTrigger = !prepCase && RU_INFINITIVE_TRIGGERS.has(prevLower);
    const reqCase = prepCase || govCase;

    let mult = 1;
    if (isInfTrigger && w.length >= 4 && !RU_CASE_NOUN_EXCEPTIONS.has(w) && !/(?:ость|есть)$/.test(w) && RU_VERB_INF_RE.test(w)) {
      mult = govCase ? 2.3 : 2.4;
    } else if (reqCase) {
      if (
        prepCase &&
        w.length >= 5 &&
        !RU_CASE_NOUN_EXCEPTIONS.has(w) &&
        !/(?:ость|есть)$/.test(w) &&
        (RU_VERB_INF_RE.test(w) || RU_VERB_FINITE_RE.test(w))
      ) {
        return 0.25;
      }

      if (reqCase === 'gen') {
        mult = RU_GEN_END_RE.test(w) ? 2.2 : govCase ? 0.85 : 1;
      } else if (reqCase === 'dat') {
        mult = RU_DAT_END_RE.test(w) ? (govCase ? 5.2 : 2.1) : govCase ? 0.72 : 1;
      } else if (reqCase === 'dat_pre') {
        mult = RU_POST_PRE_NOUN_RE.test(w)
          ? 6.8
          : /(?:ому|ему|ам|ям|ым|им|у|ю|ости|ести)$/.test(w)
            ? 5.2
            : /[^аеёиоуыэюя]е$/.test(w)
              ? 2.4
              : 1;
      } else if (reqCase === 'pre') {
        mult = RU_PRE_END_RE.test(w) ? 2.2 : 1;
      } else if (reqCase === 'ins') {
        mult = RU_INS_END_RE.test(w) ? (govCase ? 2.8 : 2.1) : govCase ? 0.78 : 1;
      } else if (reqCase === 'ins_acc') {
        mult = RU_INS_END_RE.test(w) || /(?:у|ю)$/.test(w) ? 1.7 : 1;
      } else if (reqCase === 'loc_acc') {
        mult = RU_LOC_ACC_END_RE.test(w) ? 1.45 : 1;
      } else if (reqCase === 'acc') {
        mult = RU_ACC_END_RE.test(w) ? 1.55 : 1;
      }
    }

    mult *= getRuAdjectiveCaseAgreementMultiplier(prev2Lower, prevLower, w);
    return mult;
  }

  const EN_DETERMINERS = new Set([
    'the', 'a', 'an', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'these', 'those'
  ]);
  const EN_INFINITIVE_MODALS = new Set([
    'can', 'will', 'should', 'would', 'must', 'could', 'may', 'might', 'shall',
    "don't", "doesn't", "didn't", "won't", "can't", "couldn't", "wouldn't", "shouldn't", "let's"
  ]);
  const EN_TO_PREP_PREV2 = new Set([
    'go', 'went', 'going', 'gone', 'come', 'came', 'coming', 'taken', 'take', 'sent', 'send',
    'walked', 'walk', 'drove', 'drive', 'flew', 'fly', 'moved', 'move', 'returned', 'return',
    'back', 'close', 'next', 'welcome', 'due', 'according', 'thanks', 'listen', 'listening',
    'belong', 'belongs', 'refer', 'similar', 'married', 'addicted', 'used'
  ]);
  const EN_NON_NOUN_AFTER_DET = new Set([
    'but', 'and', 'or', 'if', 'because', 'although', 'though', 'unless', 'whereas', 'whether', 'while',
    'when', 'where', 'why', 'how', 'who', 'whom', 'which', 'what', 'yet', 'nor', 'so',
    'into', 'onto', 'from', 'with', 'without', 'for', 'of', 'at', 'by', 'to', 'in', 'on', 'down',
    'about', 'after', 'before', 'between', 'during', 'through', 'under', 'over', 'above', 'below',
    'against', 'among', 'around', 'behind', 'beside', 'beyond', 'despite', 'except', 'off', 'since',
    'than', 'till', 'toward', 'towards', 'until', 'upon', 'via', 'within',
    'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'doing',
    'have', 'has', 'had', 'having', 'can', 'will', 'could', 'would', 'shall', 'should', 'might', 'must',
    'come', 'came', 'coming', 'went', 'gone', 'see', 'saw', 'seen', 'get', 'got', 'gotten', 'say',
    'said', 'tell', 'told', 'know', 'knew', 'known', 'want', 'wanted', 'take', 'took', 'taken',
    'give', 'gave', 'given', 'make', 'made', 'keep', 'kept', 'seem', 'seemed', 'become', 'became',
    'bring', 'brought', 'send', 'sent', 'meet', 'met', 'meant', 'remember', 'forget', 'forgot',
    'forgotten', 'hear', 'heard', 'believe', 'understand', 'understood', 'happen', 'happened',
    'agree', 'decide', 'expect', 'trying', 'tried', 'wrote', 'spoke', 'spoken', 'bought', 'sold',
    'relax', 'enjoy', 'prefer', 'arrive', 'appear', 'exist', 'depend', 'contain', 'include',
    'require', 'suggest', 'explain', 'describe', 'achieve', 'receive', 'provide', 'develop',
    'improve', 'confirm', 'prepare', 'prevent', 'protect', 'succeed', 'survive',
    'ate', 'eaten', 'drank', 'die', 'died', 'dying', 'killed', 'won', 'lost', 'felt', 'sat', 'stood', 'ran',
    'never', 'always', 'often', 'usually', 'sometimes', 'really', 'already', 'ever', 'here', 'there',
    'now', 'then', 'well', 'however', 'therefore', 'maybe', 'perhaps', 'probably', 'actually',
    'basically', 'seriously', 'definitely', 'certainly', 'obviously', 'especially', 'recently',
    'finally', 'suddenly', 'quickly', 'slowly', 'again', 'away', 'together', 'almost', 'enough',
    'quite', 'rather', 'also', 'too', 'yes', 'no', 'not', 'sorry', 'please', 'hello', 'hi', 'hey',
    'thanks', 'bye', 'okay', 'ok', 'some', 'someone', 'somebody', 'something', 'anyone', 'anybody',
    'anything', 'everyone', 'everybody', 'everything', 'nobody', 'nothing',
    'i', 'you', 'we', 'they', 'he', 'she', 'it', 'me', 'him', 'us', 'them',
    'myself', 'yourself', 'himself', 'herself', 'itself', 'ourselves', 'themselves',
    'mean', 'soon', 'inside'
  ]);
  const EN_ATTRIBUTIVE_ADJS = new Set([
    'new', 'good', 'great', 'best', 'hot', 'cold', 'warm', 'fresh', 'clean', 'big', 'small', 'large',
    'old', 'fast', 'slow', 'free', 'full', 'empty', 'weekly', 'daily', 'monthly', 'local', 'main',
    'public', 'private', 'mechanical', 'broken', 'cracked', 'nice', 'bad', 'high', 'low', 'long',
    'short', 'important', 'different', 'special', 'simple', 'quick', 'heavy', 'light', 'dark', 'red',
    'blue', 'green', 'white', 'black', 'smart', 'strong', 'weak', 'early', 'late', 'real', 'true',
    'safe', 'ready', 'extra', 'additional', 'final', 'current', 'recent', 'previous', 'next', 'last',
    'first', 'other', 'favorite', 'favourite', 'personal', 'digital', 'wireless', 'portable'
  ]);
  const EN_PURE_ATTRIBUTIVE_ADJS = new Set([
    'new', 'good', 'great', 'best', 'hot', 'cold', 'fresh', 'big', 'small', 'large', 'old', 'fast',
    'slow', 'weekly', 'daily', 'monthly', 'local', 'main', 'public', 'private', 'mechanical', 'broken',
    'cracked', 'nice', 'bad', 'high', 'low', 'long', 'short', 'important', 'different', 'special',
    'simple', 'quick', 'heavy', 'dark', 'smart', 'strong', 'weak', 'recent', 'previous', 'favorite',
    'favourite', 'personal', 'digital', 'wireless', 'portable'
  ]);
  const EN_NOUN_MODIFIERS = new Set([
    'team', 'laptop', 'server', 'project', 'company', 'morning', 'evening', 'office', 'mobile',
    'client', 'user', 'system', 'network', 'software', 'database', 'kitchen', 'airport', 'hotel',
    'flight', 'bank', 'car', 'email', 'phone', 'account', 'meeting', 'calendar', 'security', 'backup',
    'cloud', 'web', 'code', 'product', 'service', 'customer', 'business', 'data', 'file', 'page',
    'browser', 'home', 'work', 'school', 'family', 'travel', 'credit', 'debit', 'coffee', 'dinner',
    'lunch', 'breakfast'
  ]);
  const EN_TRANSITIVE_VERBS = new Set([
    'fix', 'check', 'deploy', 'book', 'need', 'needs', 'open', 'close', 'buy', 'get', 'find', 'send',
    'write', 'read', 'install', 'update', 'restart', 'clean', 'cook', 'drink', 'eat', 'pack', 'bring',
    'schedule', 'finish', 'sign', 'pay', 'visit', 'review', 'follow', 'create', 'build', 'run',
    'start', 'use', 'make', 'take', 'have', 'want', 'forgot', 'missed', 'cracked', 'bought', 'sent',
    'wrote', 'found', 'opened', 'closed', 'fixed', 'booked', 'packed', 'scheduled', 'finished',
    'signed', 'paid', 'visited', 'checked', 'order', 'cancel', 'confirm', 'edit', 'save', 'delete',
    'remove', 'add', 'share', 'print', 'download', 'upload', 'search', 'test', 'debug', 'commit',
    'push', 'merge', 'replace', 'repair', 'restore', 'reset', 'submit', 'plan', 'prepare', 'manage',
    'solve', 'discuss', 'watch', 'play', 'see', 'hear', 'love', 'like', 'enjoy', 'keep', 'hold',
    'carry', 'cut', 'break', 'choose', 'select', 'change', 'improve', 'protect', 'support', 'join'
  ]);
  const EN_NON_NOUN_AFTER_MOD = new Set([
    'the', 'a', 'an', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'these',
    'those', 'up', 'out', 'off', 'down', 'in', 'on', 'at', 'to', 'of', 'for', 'with', 'from', 'by',
    'about', 'into', 'onto', 'and', 'or', 'but', 'if', 'because', 'as', 'than', 'is', 'are', 'was',
    'were', 'be', 'been', 'being', 'am', 'has', 'have', 'had', 'do', 'does', 'did', 'will', 'would',
    'can', 'could', 'should', 'must', 'may', 'might', 'won', 'lost', 'went', 'came', 'it', 'i', 'you',
    'he', 'she', 'we', 'they', 'me', 'him', 'us', 'them', 'here', 'there', 'now', 'then', 'today',
    'yesterday', 'tomorrow'
  ]);
  const EN_FINITE_AUX_ONLY = new Set([
    'is', 'are', 'was', 'were', 'am', 'has', 'have', 'had', 'does', 'did', 'will', 'would', 'can',
    'could', 'should', 'must', 'may', 'might'
  ]);
  const EN_COMMON_BASE_VERBS = new Set([
    'be', 'have', 'do', 'go', 'get', 'make', 'take', 'see', 'come', 'know', 'think', 'say', 'tell',
    'give', 'find', 'use', 'work', 'call', 'try', 'ask', 'need', 'feel', 'become', 'leave', 'put',
    'mean', 'keep', 'let', 'begin', 'seem', 'help', 'talk', 'turn', 'start', 'show', 'hear', 'play',
    'run', 'move', 'live', 'believe', 'hold', 'bring', 'happen', 'write', 'provide', 'sit', 'stand',
    'lose', 'pay', 'meet', 'include', 'continue', 'set', 'learn', 'change', 'lead', 'understand',
    'watch', 'follow', 'stop', 'create', 'speak', 'read', 'allow', 'add', 'spend', 'grow', 'open',
    'walk', 'win', 'offer', 'remember', 'love', 'consider', 'buy', 'wait', 'serve', 'send',
    'expect', 'build', 'stay', 'fall', 'cut', 'reach', 'remain', 'suggest', 'raise', 'pass', 'sell',
    'require', 'report', 'decide', 'return', 'explain', 'hope', 'develop', 'carry', 'break',
    'receive', 'agree', 'support', 'produce', 'eat', 'cover', 'catch', 'draw', 'choose', 'check',
    'fix', 'deploy', 'install', 'update', 'delete', 'remove', 'save', 'load', 'close', 'restart',
    'connect', 'download', 'upload', 'search', 'review', 'edit', 'share', 'print', 'clean', 'cook',
    'drink', 'book', 'pack', 'schedule', 'finish', 'sign', 'visit', 'drive', 'fly', 'sleep',
    'confirm', 'verify', 'test', 'debug', 'commit', 'push', 'merge', 'sync', 'configure', 'enable',
    'disable', 'join', 'reply', 'discuss', 'solve', 'manage', 'prepare', 'plan', 'improve',
    'protect', 'replace', 'repair', 'restore', 'reset', 'submit', 'register', 'contact',
    'collaborate', 'answer', 'study', 'forget', 'accept', 'reject', 'approve', 'cancel', 'order'
  ]);
  const EN_MODAL_INCOMPAT_WORDS = new Set([
    'the', 'a', 'an', 'to', 'of', 'in', 'on', 'for', 'with', 'was', 'were', 'is', 'are', 'am',
    'did', 'does', 'has', 'had', 'went', 'came', 'saw', 'said', 'got', 'made', 'took', 'gave',
    'found', 'knew', 'told', 'bought', 'wrote', 'spoke', 'kept', 'sent', 'met', 'built', 'paid',
    'held', 'heard', 'felt', 'left', 'lost', 'ran', 'sat', 'stood', 'done', 'gone', 'seen', 'been'
  ]);
  const EN_CONTRACTION_TAIL_RE = /(?:n't|'re|'ve|'ll|'m|'d)$/;
  const EN_CONTRACTION_S_RE = /^(?:it|he|she|that|there|what|who|let|here)'s$/;
  const EN_VERB_SUFFIX_RE = /(?:ize|ise|ify)$/;
  const EN_VOWEL_H_RE = /^(?:hour|honest|honor|honour|heir)/;
  const EN_CONSONANT_U_RE = /^(?:user|use[dfgl]|usag|usab|usual|usurp|unit|unio|uniq|unif|univ|unicor|unilat|unison|unanim|utens|util|utop|uter|ukule|uran|urol|eu|ewe)/;
  const EN_CONSONANT_ONE_RE = /^(?:one(?:s|-|$)|once$)/;
  const EN_PLURAL_EXCEPT_RE = /(?:ss|us|is|ous|ics|news|series|species|lens|bus|gas|plus|basis|crisis|thesis|status|campus|bonus|virus|focus|atlas|canvas|chaos)$/;
  const EN_IRREGULAR_PLURALS = new Set([
    'men', 'women', 'people', 'children', 'feet', 'teeth', 'mice', 'geese', 'oxen', 'lice', 'dice', 'criteria', 'phenomena'
  ]);
  const EN_PREDICATE_ONLY_ADJS = new Set(['ready', 'tired', 'afraid', 'asleep', 'awake', 'alive', 'alone', 'glad', 'unable']);

  function startsWithEnVowelSound(w) {
    if (!w) return false;
    if (EN_VOWEL_H_RE.test(w)) return true;
    if (EN_CONSONANT_U_RE.test(w) || EN_CONSONANT_ONE_RE.test(w)) return false;
    return /^[aeiou]/.test(w);
  }

  function isEnBaseVerb(w) {
    if (EN_COMMON_BASE_VERBS.has(w)) return true;
    return w.length >= 5 && EN_VERB_SUFFIX_RE.test(w);
  }

  function getEnGrammarMultiplier(prev2Lower, prevLower, candidateWord) {
    if (!prevLower || !candidateWord) return 1;
    const pc0 = prevLower.charCodeAt(0);
    const cc0 = candidateWord.charCodeAt(0);
    if (pc0 > 122 || cc0 > 122) return 1;
    if (!/^[a-z']/.test(prevLower) || !/^[a-zA-Z']/.test(candidateWord)) return 1;
    const w = candidateWord.toLowerCase();

    if (EN_DETERMINERS.has(prevLower)) {
      let mult = 1;
      if (EN_CONTRACTION_TAIL_RE.test(w) || EN_CONTRACTION_S_RE.test(w)) {
        mult = 0.06;
      } else if (EN_NON_NOUN_AFTER_DET.has(w)) {
        mult = 0.06;
      }
      if (prevLower === 'a') {
        if (startsWithEnVowelSound(w)) {
          mult *= 0.25;
        } else if (mult === 1) {
          mult *= 1.12;
        }
      } else if (prevLower === 'an') {
        if (startsWithEnVowelSound(w)) {
          if (mult === 1) mult *= 1.45;
        } else {
          mult *= 0.22;
        }
      }
      if ((prevLower === 'a' || prevLower === 'an') && EN_IRREGULAR_PLURALS.has(w)) {
        mult *= 0.08;
      } else if ((prevLower === 'a' || prevLower === 'an') && mult >= 1 && w.length >= 5 && w.endsWith('s') && !EN_PLURAL_EXCEPT_RE.test(w)) {
        mult *= 0.42;
      }
      if (mult >= 1 && prev2Lower && EN_TRANSITIVE_VERBS.has(prev2Lower) && EN_PREDICATE_ONLY_ADJS.has(w)) {
        mult *= 0.42;
      }
      return mult;
    }

    if (prev2Lower && EN_TRANSITIVE_VERBS.has(prev2Lower)) {
      if (EN_ATTRIBUTIVE_ADJS.has(prevLower) || EN_NOUN_MODIFIERS.has(prevLower)) {
        if (
          EN_NON_NOUN_AFTER_MOD.has(w) ||
          EN_CONTRACTION_TAIL_RE.test(w) ||
          EN_CONTRACTION_S_RE.test(w)
        ) {
          return 0.08;
        }
      }
    } else if (EN_PURE_ATTRIBUTIVE_ADJS.has(prevLower)) {
      if (
        EN_FINITE_AUX_ONLY.has(w) ||
        EN_CONTRACTION_TAIL_RE.test(w) ||
        EN_CONTRACTION_S_RE.test(w)
      ) {
        return 0.12;
      }
    }

    if (prevLower === 'to') {
      if (!EN_TO_PREP_PREV2.has(prev2Lower) && isEnBaseVerb(w)) {
        return 1.35;
      }
      return 1;
    }

    if (EN_INFINITIVE_MODALS.has(prevLower)) {
      if (isEnBaseVerb(w)) return 1.45;
      if (EN_MODAL_INCOMPAT_WORDS.has(w)) return 0.25;
    }

    if (EN_SINGULAR_3P_SUBJECTS.has(prevLower)) {
      if (EN_COMMON_3SG_VERBS.has(w)) return 1.35;
      if (w === "don't" || w === 'are' || w === 'were' || w === 'have') return 0.3;
    } else if (EN_PLURAL_SUBJECTS.has(prevLower)) {
      if (w === "doesn't" || w === 'is' || w === 'has') return 0.3;
      if (prevLower !== 'i' && w === 'was') return 0.35;
      if (w === 'are' || w === 'have' || w === "don't" || isEnBaseVerb(w)) return 1.18;
    }

    if (EN_PERFECT_AUX.has(prevLower)) {
      if (EN_PARTICIPLE_V3.has(w)) return 1.45;
      if (EN_PAST_ONLY_AFTER_HAVE.has(w)) return 0.22;
    }

    if (EN_PLURAL_DETS.has(prevLower)) {
      if (w.length >= 4 && w.endsWith('s') && !EN_PLURAL_EXCEPT_RE.test(w)) return 1.25;
    }

    return 1;
  }

  const EN_SINGULAR_3P_SUBJECTS = new Set(['he', 'she', 'it']);
  const EN_PLURAL_SUBJECTS = new Set(['we', 'they', 'you', 'i']);
  const EN_PLURAL_DETS = new Set(['these', 'those', 'many', 'several', 'both', 'few']);
  const EN_PERFECT_AUX = new Set(['have', 'has', 'had', "i've", "we've", "they've", "you've"]);
  const EN_COMMON_3SG_VERBS = new Set([
    'is', 'was', 'has', 'does', "doesn't", "isn't", "wasn't", "hasn't",
    'works', 'needs', 'wants', 'knows', 'goes', 'makes', 'takes', 'gets', 'comes', 'looks',
    'seems', 'feels', 'thinks', 'says', 'tells', 'gives', 'keeps', 'means', 'helps', 'uses',
    'runs', 'shows', 'starts', 'stops', 'plays', 'lives', 'loves', 'likes', 'tries', 'calls'
  ]);
  const EN_PARTICIPLE_V3 = new Set([
    'been', 'done', 'gone', 'seen', 'made', 'taken', 'written', 'spoken', 'sent', 'found',
    'known', 'given', 'got', 'gotten', 'had', 'heard', 'left', 'lost', 'met', 'paid', 'put',
    'read', 'run', 'said', 'told', 'tried', 'worked', 'updated', 'fixed', 'checked', 'finished',
    'started', 'received', 'broken', 'chosen', 'driven', 'eaten', 'fallen', 'forgotten', 'come',
    'bought', 'brought', 'built', 'changed', 'created', 'decided', 'expected', 'happened', 'moved',
    'opened', 'passed', 'planned', 'prepared', 'saved', 'shared', 'shown', 'signed', 'stopped', 'used'
  ]);
  const EN_PAST_ONLY_AFTER_HAVE = new Set([
    'went', 'wrote', 'saw', 'did', 'took', 'spoke', 'broke', 'chose', 'drove', 'ate', 'fell',
    'forgot', 'gave', 'knew', 'ran', 'came', 'was', 'were'
  ]);

  const EN_REALWORD_CONTRACTIONS_UNCONDITIONAL = Object.freeze({
    dont: "don't",
    didnt: "didn't",
    isnt: "isn't",
    arent: "aren't",
    wasnt: "wasn't",
    werent: "weren't",
    hasnt: "hasn't",
    havent: "haven't",
    wouldnt: "wouldn't",
    couldnt: "couldn't",
    shouldnt: "shouldn't",
    youre: "you're",
    theyre: "they're",
    thats: "that's",
    whats: "what's",
    whos: "who's",
    heres: "here's",
    theres: "there's"
  });

  const EN_CANT_WONT_PREV = new Set([
    'i', 'you', 'we', 'they', 'he', 'she', 'it', 'who', 'that', 'this',
    'still', 'just', 'really', 'probably', 'definitely', 'simply', 'actually', 'honestly'
  ]);
  const EN_IM_IVE_PREV_OK = new Set([
    '', 'and', 'but', 'so', 'because', 'if', 'that', 'when', 'while', 'since', 'though',
    'although', 'sorry', 'yes', 'no', 'well', 'hi', 'hello', 'hey', 'actually', 'honestly',
    'okay', 'ok', 'sure', 'now', 'today', 'then', 'still'
  ]);
  const EN_LETS_PREV_OK = new Set(['', 'so', 'now', 'and', 'but', 'ok', 'okay', 'sure', 'well', 'hey', 'hi', 'then']);
  const EN_HAVE_V2_TO_V3 = Object.freeze({
    went: 'gone',
    wrote: 'written',
    saw: 'seen',
    did: 'done',
    took: 'taken',
    spoke: 'spoken',
    broke: 'broken',
    chose: 'chosen',
    drove: 'driven',
    ate: 'eaten',
    fell: 'fallen',
    forgot: 'forgotten',
    gave: 'given',
    knew: 'known',
    ran: 'run',
    came: 'come'
  });
  const EN_DO_AUX_TO_BASE = Object.freeze({
    went: 'go',
    came: 'come',
    saw: 'see',
    wrote: 'write',
    took: 'take',
    gave: 'give',
    knew: 'know',
    made: 'make',
    got: 'get',
    found: 'find',
    sent: 'send',
    bought: 'buy',
    thought: 'think',
    works: 'work',
    goes: 'go',
    has: 'have',
    needs: 'need',
    wants: 'want',
    knows: 'know',
    makes: 'make',
    takes: 'take'
  });
  const EN_DO_AUX_SET = new Set(['did', "didn't", 'does', "doesn't"]);

  function canTriggerEnContextualAutocorrectFast(prev2Lower, prevLower, normQuery) {
    if (!normQuery || normQuery.length < 2) return false;
    const c0 = normQuery.charCodeAt(0);
    if (c0 < 97 || c0 > 122) return false;
    if (Object.prototype.hasOwnProperty.call(EN_REALWORD_CONTRACTIONS_UNCONDITIONAL, normQuery)) {
      return true;
    }
    if (
      normQuery === 'cant' ||
      normQuery === 'wont' ||
      normQuery === 'im' ||
      normQuery === 'ive' ||
      normQuery === 'hes' ||
      normQuery === 'shes' ||
      normQuery === 'lets'
    ) {
      return true;
    }
    if (prevLower) {
      if (normQuery === "don't" && EN_SINGULAR_3P_SUBJECTS.has(prevLower)) return true;
      if (normQuery === "doesn't" && EN_PLURAL_SUBJECTS.has(prevLower)) return true;
      if (EN_PERFECT_AUX.has(prevLower) && Object.prototype.hasOwnProperty.call(EN_HAVE_V2_TO_V3, normQuery)) {
        return true;
      }
      if (EN_DO_AUX_SET.has(prevLower) && Object.prototype.hasOwnProperty.call(EN_DO_AUX_TO_BASE, normQuery)) {
        return true;
      }
    }
    return false;
  }

  function getEnContextualAutocorrectCandidate(index, prev2Lower, prevLower, lowerQuery, normQuery, opts, ctx, foldCfg) {
    if (!normQuery || !opts) return null;
    const aggressiveness = opts.aggressiveness || (ctx && ctx.settings && ctx.settings.autocorrectAggressiveness) || 'normal';
    if (aggressiveness === 'soft') return null;
    if (!/^[a-z']+$/.test(normQuery)) return null;
    if (index && index.activeLangSet && !index.activeLangSet.has('en')) return null;

    const rawToken = opts.rawWord ? String(opts.rawWord).trim() : '';
    if (rawToken && isProtectedUppercaseToken(rawToken)) return null;
    const ignoredWordsSet = ctx && ctx.ignoredWordsSet;
    if (isIgnored(lowerQuery, ignoredWordsSet)) return null;
    if (isInUserDict(lowerQuery, normQuery, opts.yoMode || 'force', ctx)) return null;

    let target = null;
    if (Object.prototype.hasOwnProperty.call(EN_REALWORD_CONTRACTIONS_UNCONDITIONAL, normQuery)) {
      target = EN_REALWORD_CONTRACTIONS_UNCONDITIONAL[normQuery];
    } else if (normQuery === 'cant' || normQuery === 'wont') {
      if (!prevLower || EN_CANT_WONT_PREV.has(prevLower) || (opts.prevPunct && opts.prevPunct === ',')) {
        target = normQuery === 'cant' ? "can't" : "won't";
      }
    } else if (normQuery === 'im' || normQuery === 'ive') {
      if (
        (normQuery === 'ive' || Boolean(opts.isCommittedWord)) &&
        (EN_IM_IVE_PREV_OK.has(prevLower) || Boolean(opts.isBOS) || opts.prevPunct === ',') &&
        prevLower !== 'the' &&
        prevLower !== 'a' &&
        prevLower !== 'an'
      ) {
        target = normQuery === 'im' ? "I'm" : "I've";
      }
    } else if (normQuery === 'hes' || normQuery === 'shes') {
      if (!EN_DETERMINERS.has(prevLower)) {
        target = normQuery === 'hes' ? "he's" : "she's";
      }
    } else if (normQuery === 'lets') {
      if ((EN_LETS_PREV_OK.has(prevLower) || Boolean(opts.isBOS) || opts.prevPunct === ',') && !EN_SINGULAR_3P_SUBJECTS.has(prevLower)) {
        target = "let's";
      }
    } else if (prevLower) {
      if (normQuery === "don't" && EN_SINGULAR_3P_SUBJECTS.has(prevLower)) {
        target = "doesn't";
      } else if (normQuery === "doesn't" && EN_PLURAL_SUBJECTS.has(prevLower)) {
        target = "don't";
      } else if (EN_PERFECT_AUX.has(prevLower) && Object.prototype.hasOwnProperty.call(EN_HAVE_V2_TO_V3, normQuery)) {
        target = EN_HAVE_V2_TO_V3[normQuery];
      } else if (EN_DO_AUX_SET.has(prevLower) && Object.prototype.hasOwnProperty.call(EN_DO_AUX_TO_BASE, normQuery)) {
        target = EN_DO_AUX_TO_BASE[normQuery];
      }
    }

    if (!target || target.toLowerCase() === lowerQuery) return null;
    if (isIgnored(target.toLowerCase(), ignoredWordsSet)) return null;
    if (isAutocorrectSuppressed(lowerQuery, target, ctx)) return null;
    return { word: target, reason: 'context', freq: 500000 };
  }

  const RU_POST_COMMA_NEXT = Object.freeze([
    'что', 'но', 'чтобы', 'если', 'а', 'потому что', 'хотя', 'когда', 'где', 'так как'
  ]);
  const EN_POST_COMMA_NEXT = Object.freeze([
    'but', 'and', 'which', 'that', 'so', 'because', 'however', 'while'
  ]);
  const RU_COMMA_GREETINGS = Object.freeze({
    привет: ['как', 'что', 'ты', 'подскажи', 'можешь'],
    здравствуйте: ['подскажите', 'направляю', 'хочу', 'прошу', 'у'],
    здравствуй: ['как', 'что', 'ты', 'подскажи'],
    утро: ['хорошего', 'как', 'сегодня', 'коллеги'],
    день: ['направляю', 'подскажите', 'как', 'хорошего'],
    вечер: ['как', 'хорошего', 'подскажите'],
    суток: ['направляю', 'подскажите', 'пишу', 'хочу']
  });
  const RU_COMMA_INTRO = Object.freeze({
    сожалению: ['я', 'мы', 'не', 'это', 'сегодня'],
    счастью: ['мы', 'я', 'всё', 'это'],
    пожалуйста: ['напиши', 'проверьте', 'подскажите', 'отправьте', 'посмотрите'],
    кстати: ['я', 'мы', 'ты', 'а', 'как'],
    надеюсь: ['у', 'что', 'ты', 'мы', 'всё'],
    конечно: ['я', 'мы', 'это', 'можно', 'нужно'],
    наверное: ['я', 'мы', 'это', 'он'],
    наверно: ['я', 'мы', 'это', 'он'],
    возможно: ['мы', 'я', 'это', 'нужно'],
    впрочем: ['это', 'я', 'мы', 'не'],
    однако: ['мы', 'это', 'я', 'не'],
    помощь: ['очень', 'я', 'вы', 'ты'],
    говоря: ['я', 'мы', 'это', 'не'],
    вообще: ['я', 'мы', 'это', 'не'],
    примеру: ['можно', 'мы', 'я', 'если']
  });
  const EN_COMMA_GREETINGS = Object.freeze({
    hello: ['how', 'i', 'please', 'thanks', 'could'],
    hi: ['how', 'i', 'please', 'thanks', 'could'],
    hey: ['how', 'are', 'do', 'can', 'i']
  });
  const EN_COMMA_INTRO = Object.freeze({
    way: ['did', 'do', 'i', 'we', 'have'],
    delay: ['i', 'we', 'here', 'please'],
    hand: ['this', 'it', 'we', 'i'],
    please: ['let', 'check', 'send', 'review'],
    thanks: ['i', 'we', 'for', 'and'],
    sorry: ['i', 'for', 'about', 'we'],
    however: ['we', 'i', 'this', 'it'],
    actually: ['i', 'we', 'it', 'this'],
    unfortunately: ['we', 'i', 'it', 'this'],
    finally: ['we', 'i', 'this', 'it'],
    meanwhile: ['we', 'i', 'this', 'the']
  });

  function getPostCommaNextSuggestions(prevClauseWord, langId, ruMorph, limit, ignoredWordsSet) {
    const cap = Math.max(1, Math.min(Number(limit) || 5, 10));
    const clause = prevClauseWord ? String(prevClauseWord).trim().toLowerCase() : '';
    const clauseFold = langId === 'ru' && clause.indexOf('ё') !== -1 ? clause.replace(/ё/g, 'е') : clause;
    const out = [];
    const pushList = (list) => {
      if (!list) return;
      for (let i = 0; i < list.length && out.length < cap; i += 1) {
        const w = list[i];
        if (w && (!ignoredWordsSet || !ignoredWordsSet.has(w)) && !out.includes(w)) {
          out.push(w);
        }
      }
    };

    if (langId === 'en') {
      if (clause && Object.prototype.hasOwnProperty.call(EN_COMMA_GREETINGS, clause)) {
        pushList(EN_COMMA_GREETINGS[clause]);
      } else if (clause && Object.prototype.hasOwnProperty.call(EN_COMMA_INTRO, clause)) {
        pushList(EN_COMMA_INTRO[clause]);
      }
      pushList(EN_POST_COMMA_NEXT);
      return out.slice(0, cap);
    }

    if (clauseFold && Object.prototype.hasOwnProperty.call(RU_COMMA_GREETINGS, clauseFold)) {
      pushList(RU_COMMA_GREETINGS[clauseFold]);
    } else if (clauseFold && Object.prototype.hasOwnProperty.call(RU_COMMA_INTRO, clauseFold)) {
      pushList(RU_COMMA_INTRO[clauseFold]);
    } else if (clause && ruMorph && typeof inferRuTargetSlot === 'function') {
      const relSlot = inferRuTargetSlot('', '', ruMorph, { prevPunct: ',', prevClauseWord: clause });
      if (relSlot && relSlot.source === 'rel_clause') {
        let relPron = '';
        if (relSlot.relNumberMask === RU_NUM_PL) relPron = 'которые';
        else if (relSlot.relGenderMask === RU_GENDER_F) relPron = 'которая';
        else if (relSlot.relGenderMask === RU_GENDER_N) relPron = 'которое';
        else if (relSlot.relGenderMask === RU_GENDER_M) relPron = 'который';
        if (relPron && (!ignoredWordsSet || !ignoredWordsSet.has(relPron))) out.push(relPron);
      }
    }
    pushList(RU_POST_COMMA_NEXT);
    return out.slice(0, cap);
  }

  const RU_STRICT_GEN_PREPS = new Set([
    'без', 'для', 'до', 'из', 'изо', 'от', 'ото', 'после', 'около', 'кроме',
    'вместо', 'ради', 'среди', 'вокруг', 'мимо', 'против', 'ввиду', 'вследствие',
    'вдоль', 'возле', 'внутри', 'вне', 'напротив', 'из-за', 'насчёт', 'насчет'
  ]);
  const RU_STRICT_DAT_PREPS = new Set(['к', 'ко', 'благодаря', 'вопреки', 'согласно', 'навстречу']);
  const RU_STRICT_PRE_PREPS = new Set(['при', 'об', 'обо']);
  const RU_O_PREP_PREV2 = new Set([
    'думаю', 'думал', 'думала', 'думаем', 'думать',
    'говорю', 'говорил', 'говорила', 'говорим', 'говорить',
    'рассказать', 'расскажи', 'рассказал', 'рассказала',
    'знаю', 'знал', 'знать', 'помню', 'помнить', 'забыл', 'забыла',
    'слышал', 'слышала', 'мечтаю', 'пишу', 'написал', 'читаю', 'читал',
    'спросил', 'спросила', 'речь', 'вопрос', 'разговор', 'новость',
    'информация', 'данные', 'отчёт', 'отчет', 'забота', 'мнение',
    'сообщил', 'сообщить', 'напомни', 'напомнить', 'переживаю', 'беспокоюсь'
  ]);
  const RU_FEM_SOFT_NOUNS = new Set([
    'помощь', 'жизнь', 'ночь', 'сеть', 'связь', 'память', 'печать', 'дверь',
    'запись', 'подпись', 'мысль', 'цель', 'роль', 'боль', 'часть', 'область',
    'власть', 'вещь', 'смерть', 'честь', 'нефть', 'кровь', 'любовь', 'новость',
    'скорость', 'радость', 'грусть', 'площадь', 'тетрадь', 'очередь'
  ]);
  const RU_NEUTER_O_NOUNS = new Set([
    'начало', 'утро', 'лето', 'дело', 'слово', 'место', 'окно', 'письмо',
    'число', 'правило', 'право', 'лицо', 'молоко', 'масло', 'мясо', 'вино',
    'пиво', 'небо', 'зеркало', 'кресло', 'кольцо', 'тело', 'стекло', 'село', 'крыло'
  ]);
  const RU_FEM_A_GEN_MAP = Object.freeze({
    работа: 'работы', вода: 'воды', встреча: 'встречи', душа: 'души',
    проблема: 'проблемы', погода: 'погоды', голова: 'головы', рука: 'руки',
    нога: 'ноги', цена: 'цены', страна: 'страны', земля: 'земли',
    книга: 'книги', дорога: 'дороги', школа: 'школы', неделя: 'недели',
    минута: 'минуты', секунда: 'секунды', ошибка: 'ошибки', задача: 'задачи',
    система: 'системы', программа: 'программы', компания: 'компании',
    история: 'истории', семья: 'семьи', победа: 'победы', причина: 'причины',
    поддержка: 'поддержки'
  });
  const RU_MASC_GEN_MAP = Object.freeze({
    пример: 'примера', обед: 'обеда', дом: 'дома', город: 'города',
    мир: 'мира', разговор: 'разговора', вопрос: 'вопроса', ответ: 'ответа',
    проект: 'проекта', результат: 'результата', успех: 'успеха', конец: 'конца',
    час: 'часа', год: 'года', месяц: 'месяца', день: 'дня', вечер: 'вечера',
    заказ: 'заказа', сайт: 'сайта', сервер: 'сервера', клиент: 'клиента',
    список: 'списка', текст: 'текста', формат: 'формата', уровень: 'уровня'
  });
  const RU_MASC_DAT_MAP = Object.freeze({
    пример: 'примеру', обед: 'обеду', дом: 'дому', город: 'городу',
    мир: 'миру', разговор: 'разговору', вопрос: 'вопросу', ответ: 'ответу',
    проект: 'проекту', результат: 'результату', успех: 'успеху', конец: 'концу',
    час: 'часу', год: 'году', месяц: 'месяцу', день: 'дню', вечер: 'вечеру',
    заказ: 'заказу', сайт: 'сайту', сервер: 'серверу', клиент: 'клиенту',
    список: 'списку', текст: 'тексту', формат: 'формату', уровень: 'уровню',
    договор: 'договору', закон: 'закону', приказ: 'приказу', план: 'плану',
    совет: 'совету', вывод: 'выводу', итог: 'итогу'
  });
  const RU_MASC_PRE_MAP = Object.freeze({
    пример: 'примере', обед: 'обеде', дом: 'доме', город: 'городе',
    мир: 'мире', разговор: 'разговоре', вопрос: 'вопросе', ответ: 'ответе',
    проект: 'проекте', результат: 'результате', успех: 'успехе', конец: 'конце',
    час: 'часе', год: 'годе', месяц: 'месяце', день: 'дне', вечер: 'вечере',
    заказ: 'заказе', сайт: 'сайте', сервер: 'сервере', клиент: 'клиенте',
    список: 'списке', текст: 'тексте', формат: 'формате', уровень: 'уровне',
    договор: 'договоре', закон: 'законе', приказ: 'приказе', план: 'плане',
    вход: 'входе', выход: 'выходе', запуск: 'запуске', переход: 'переходе',
    выбор: 'выборе', переезд: 'переезде'
  });
  const RU_PREP_PHRASE_FIXES = Object.freeze({
    'в\tотличии': { targetNorm: 'отличие', minFreq: 200, forceOverrideContext: true },
    'во\tизбежании': { targetNorm: 'избежание', minFreq: 100, forceOverrideContext: true },
    'на\tпротяжение': { targetNorm: 'протяжении', minFreq: 100, forceOverrideContext: true },
    'в\tпреддверие': { targetNorm: 'преддверии', minFreq: 50, forceOverrideContext: true },
    'по\tистечению': { targetNorm: 'истечении', minFreq: 50, forceOverrideContext: true }
  });

  function getRuPrepositionalCaseCandidate(prev2Lower, prevLower, normQuery) {
    if (!prevLower || !normQuery || normQuery.length < 4) return null;
    const phraseKey = `${prevLower}\t${normQuery}`;
    if (Object.prototype.hasOwnProperty.call(RU_PREP_PHRASE_FIXES, phraseKey)) {
      return RU_PREP_PHRASE_FIXES[phraseKey];
    }
    let reqCase = '';
    if (RU_STRICT_GEN_PREPS.has(prevLower)) reqCase = 'gen';
    else if (RU_STRICT_DAT_PREPS.has(prevLower)) reqCase = 'dat';
    else if (RU_STRICT_PRE_PREPS.has(prevLower)) reqCase = 'pre';
    else if (prevLower === 'о' && (normQuery.endsWith('ие') || (prev2Lower && RU_O_PREP_PREV2.has(prev2Lower)))) {
      reqCase = 'pre';
    }
    if (!reqCase) return null;

    if (reqCase === 'gen') {
      if (Object.prototype.hasOwnProperty.call(RU_FEM_A_GEN_MAP, normQuery)) {
        return { targetNorm: RU_FEM_A_GEN_MAP[normQuery], minFreq: 200 };
      }
      if (Object.prototype.hasOwnProperty.call(RU_MASC_GEN_MAP, normQuery)) {
        return { targetNorm: RU_MASC_GEN_MAP[normQuery], minFreq: 200 };
      }
    }
    if (reqCase === 'dat') {
      if (Object.prototype.hasOwnProperty.call(RU_MASC_DAT_MAP, normQuery)) {
        return { targetNorm: RU_MASC_DAT_MAP[normQuery], minFreq: 150 };
      }
      if (Object.prototype.hasOwnProperty.call(RU_FEM_A_GEN_MAP, normQuery) && normQuery.endsWith('а')) {
        return { targetNorm: normQuery.slice(0, -1) + 'е', minFreq: 150 };
      }
    }
    if (reqCase === 'pre' && Object.prototype.hasOwnProperty.call(RU_MASC_PRE_MAP, normQuery)) {
      return { targetNorm: RU_MASC_PRE_MAP[normQuery], minFreq: 150 };
    }
    if (normQuery.length >= 6 && normQuery.endsWith('ие')) {
      const stem = normQuery.slice(0, -1);
      if (reqCase === 'gen') return { targetNorm: stem + 'я', minFreq: 100 };
      if (reqCase === 'dat') return { targetNorm: stem + 'ю', minFreq: 100 };
      if (reqCase === 'pre') return { targetNorm: stem + 'и', minFreq: 100 };
    }
    if (normQuery.length >= 6 && normQuery.endsWith('ье')) {
      const stem = normQuery.slice(0, -1);
      if (reqCase === 'dat') return { targetNorm: stem + 'ю', minFreq: 100 };
      if (reqCase === 'gen') return { targetNorm: stem + 'я', minFreq: 100 };
    }
    if (/(?:ость|есть)$/.test(normQuery) || RU_FEM_SOFT_NOUNS.has(normQuery)) {
      return { targetNorm: normQuery.slice(0, -1) + 'и', minFreq: 120 };
    }
    if (RU_NEUTER_O_NOUNS.has(normQuery)) {
      const stem = normQuery.slice(0, -1);
      if (reqCase === 'gen') return { targetNorm: stem + 'а', minFreq: 150 };
      if (reqCase === 'dat') return { targetNorm: stem + 'у', minFreq: 150 };
      if (reqCase === 'pre') return { targetNorm: stem + 'е', minFreq: 150 };
    }
    if (reqCase === 'pre' && normQuery.length >= 5 && /[^аеёиоуыэюя]а$/.test(normQuery)) {
      return { targetNorm: normQuery.slice(0, -1) + 'е', minFreq: 200 };
    }
    return null;
  }

  const RU_PHRASES_BY_PREV = Object.freeze({
    в: [
      'данном случае', 'данный момент', 'первую очередь', 'конце концов', 'свою очередь',
      'настоящее время', 'любом случае', 'течение дня', 'связи с тем', 'ближайшее время',
      'конечном счёте', 'целом всё хорошо', 'полном объёме', 'общем и целом', 'таком случае',
      'ближайшие дни', 'скором времени', 'конце недели'
    ],
    на: [
      'самом деле', 'всякий случай', 'первый взгляд', 'данный момент',
      'сегодняшний день', 'следующей неделе', 'прошлой неделе', 'высшем уровне', 'этой неделе',
      'выходных'
    ],
    по: [
      'крайней мере', 'большому счёту', 'поводу этого', 'возможности быстрее',
      'умолчанию', 'моему мнению', 'сути дела', 'ходу дела', 'всем вопросам',
      'всей видимости'
    ],
    с: [
      'точки зрения', 'уважением', 'другой стороны', 'одной стороны',
      'днём рождения', 'новым годом', 'добрым утром', 'наступающим праздником', 'большим удовольствием'
    ],
    до: [
      'сих пор', 'скорой встречи', 'конца дня', 'конца недели', 'следующей недели', 'завтрашнего дня', 'свидания'
    ],
    к: [
      'сожалению', 'счастью', 'примеру', 'концу дня', 'слову сказать', 'тому же', 'настоящему моменту'
    ],
    от: [
      'всей души', 'чистого сердца', 'лица компании', 'начала до конца'
    ],
    для: [
      'того чтобы', 'начала работы', 'примера', 'решения задачи', 'удобства'
    ],
    без: [
      'всяких сомнений', 'лишних вопросов', 'труда', 'проблем', 'изменений'
    ],
    при: [
      'этом условии', 'всём желании', 'необходимости'
    ],
    тем: ['не менее', 'более что'],
    так: ['или иначе', 'как раз', 'сказать', 'же как'],
    как: ['можно скорее', 'можно быстрее', 'правило', 'минимум', 'максимум', 'раз вовремя', 'ни крути'],
    ни: ['в коем случае', 'при каких обстоятельствах', 'раз'],
    во: ['что бы то ни стало', 'всяком случае', 'избежание ошибок'],
    доброго: ['времени суток', 'утра и хорошего дня', 'дня и хорошего настроения'],
    добро: ['пожаловать'],
    приятного: ['аппетита', 'вечера', 'отдыха', 'просмотра'],
    всего: ['хорошего', 'доброго', 'наилучшего'],
    хорошего: ['дня и настроения', 'вечера', 'настроения'],
    хороших: ['выходных', 'праздников'],
    удачного: ['дня', 'вечера'],
    заранее: ['благодарю за ответ', 'спасибо за помощь', 'благодарен за помощь'],
    несмотря: ['на то что', 'ни на что'],
    независимо: ['от обстоятельств', 'от ситуации'],
    исходя: ['из этого', 'из ситуации'],
    судя: ['по всему'],
    честно: ['говоря'],
    короче: ['говоря'],
    грубо: ['говоря'],
    мягко: ['говоря'],
    кстати: ['говоря'],
    само: ['собой разумеется'],
    ничего: ['страшного'],
    дай: ['знать пожалуйста'],
    дело: ['в том что', 'не в этом'],
    имею: ['в виду'],
    иметь: ['в виду'],
    имей: ['в виду'],
    имеется: ['в виду'],
    после: ['окончания работы', 'того как', 'обеда'],
    между: ['тем', 'прочим', 'делом'],
    прежде: ['всего', 'чем'],
    вместе: ['с тем', 'с вами'],
    'из-за': ['этого', 'того что']
  });

  const RU_NEXT_MULTIWORD_PREV = new Set([
    'доброго', 'добро', 'приятного', 'всего', 'хорошего', 'хороших', 'удачного', 'тем', 'ни', 'во',
    'несмотря', 'независимо', 'исходя', 'судя', 'дело', 'имею', 'иметь', 'имей',
    'имеется', 'вместе', 'из-за', 'заранее', 'честно', 'грубо', 'мягко'
  ]);

  const RU_PHRASES_BY_PAIR = Object.freeze({
    'в\tсвязи': ['с тем', 'с этим'],
    'в\tтом': ['числе', 'случае'],
    'в\tто': ['же время'],
    'ни\tв': ['коем случае'],
    'во\tчто': ['бы то ни стало'],
    'для\tтого': ['чтобы'],
    'по\tмере': ['возможности', 'необходимости'],
    'в\tзависимости': ['от ситуации', 'от того'],
    'в\tсоответствии': ['с правилами', 'с этим'],
    'в\tотличие': ['от других', 'от этого'],
    'несмотря\tна': ['то что', 'это'],
    'как\tможно': ['скорее', 'быстрее', 'лучше'],
    'так\tили': ['иначе'],
    'тем\tне': ['менее'],
    'тем\tболее': ['что'],
    'с\tодной': ['стороны'],
    'с\tдругой': ['стороны'],
    'с\tточки': ['зрения'],
    'до\tсих': ['пор'],
    'до\tскорой': ['встречи'],
    'от\tвсей': ['души'],
    'при\tвсём': ['желании'],
    'при\tвсем': ['желании'],
    'с\tднём': ['рождения'],
    'с\tднем': ['рождения'],
    'с\tновым': ['годом'],
    'с\tдобрым': ['утром'],
    'в\tданном': ['случае'],
    'в\tданный': ['момент'],
    'в\tлюбом': ['случае'],
    'в\tпервую': ['очередь'],
    'в\tближайшее': ['время'],
    'в\tближайшие': ['дни'],
    'в\tконечном': ['счёте', 'итоге'],
    'по\tкрайней': ['мере'],
    'по\tбольшому': ['счёту'],
    'по\tвсей': ['видимости'],
    'на\tвсякий': ['случай'],
    'на\tпервый': ['взгляд'],
    'на\tсегодняшний': ['день'],
    'на\tследующей': ['неделе'],
    'на\tпрошлой': ['неделе'],
    'в\tконце': ['концов', 'дня', 'недели'],
    'в\tсвою': ['очередь'],
    'в\tтечение': ['дня', 'недели'],
    'доброго\tвремени': ['суток'],
    'судя\tпо': ['всему'],
    'как\tни': ['крути'],
    'до\tконца': ['недели', 'дня']
  });

  function formatPhraseForSettings(phrase, yoMode, hyphenSupport, ignoredWordsSet) {
    if (!phrase) return '';
    let out = String(phrase).trim().toLowerCase();
    if (!out) return '';
    if (yoMode === 'off') {
      out = out.replace(/ё/g, 'е');
    }
    if (!hyphenSupport && out.indexOf('-') !== -1) return '';
    if (ignoredWordsSet && ignoredWordsSet.size > 0) {
      if (ignoredWordsSet.has(out)) return '';
      const parts = out.split(/\s+/);
      for (let i = 0; i < parts.length; i += 1) {
        if (ignoredWordsSet.has(parts[i])) return '';
      }
    }
    return out;
  }

  const RU_GEO_PROPER_PHRASE_TAILS = new Set([
    'зеландии', 'зеландия', 'зеландию', 'голландии', 'гвинеи', 'гвинее', 'америки', 'америке',
    'африки', 'африке', 'европы', 'европе', 'россии', 'москвы', 'москве', 'петербурга', 'петербурге',
    'лондона', 'лондоне', 'парижа', 'париже', 'китая', 'китае', 'японии', 'японию', 'индии',
    'канады', 'канаде', 'германии', 'франции', 'италии', 'испании', 'украины', 'украине'
  ]);

  function collectPhraseCompletions(
    prev2Lower,
    prevLower,
    lowerPrefix,
    normPrefix,
    topSingleWords,
    opts,
    context,
    foldCfg,
    activeLangSet
  ) {
    if (!prevLower || !lowerPrefix) return [];
    const ctx = context || {};
    const yoMode = (opts && opts.yoMode) || 'force';
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    const ignoredWordsSet = ctx.ignoredWordsSet;
    const allowRuPhrases = !activeLangSet || activeLangSet.has('ru');
    const allowEnPhrases = !activeLangSet || activeLangSet.has('en');
    const foldEquivalence = yoMode !== 'off';
    const prevNorm = foldEquivalence ? normalizeWithFold(prevLower, foldCfg) : prevLower;
    const prev2Norm = prev2Lower && foldEquivalence ? normalizeWithFold(prev2Lower, foldCfg) : prev2Lower;

    const results = [];
    const seen = new Set();
    const semanticCtxVec = opts && opts.semanticCtxVec ? opts.semanticCtxVec : null;
    const semanticLangId = (opts && opts.semanticLangId) || '';
    const outCuratedFlags = opts && Array.isArray(opts._outCuratedFlags) ? opts._outCuratedFlags : null;
    const topicWordsArr = opts && Array.isArray(opts.topicWords) ? opts.topicWords : null;
    let topicLowerSet = null;
    if (topicWordsArr && topicWordsArr.length > 0) {
      topicLowerSet = new Set();
      for (let i = 0; i < topicWordsArr.length && i < 32; i += 1) {
        const tw = String(topicWordsArr[i] || '').trim().toLowerCase();
        if (tw) topicLowerSet.add(tw);
      }
    }

    const firstNormCh = normPrefix[0];
    const firstLowerCh = lowerPrefix[0];

    function tryAddPhrase(rawPhrase, requireSpace, baseScore, isCurated) {
      if (!rawPhrase || rawPhrase.length <= lowerPrefix.length) return;
      const rc0 = rawPhrase[0];
      if (foldEquivalence) {
        if (rc0 !== firstNormCh && !(firstNormCh === 'е' && rc0 === 'ё')) return;
      } else if (rc0 !== firstLowerCh) {
        return;
      }
      if (requireSpace && rawPhrase.indexOf(' ') === -1) return;
      const phrase = formatPhraseForSettings(rawPhrase, yoMode, hyphenSupport, ignoredWordsSet);
      if (!phrase || (requireSpace && phrase.indexOf(' ') === -1) || seen.has(phrase)) return;
      const matchesPrefix = foldEquivalence
        ? normalizeWithFold(phrase, foldCfg).startsWith(normPrefix)
        : phrase.startsWith(lowerPrefix);
      if (!matchesPrefix || phrase.length <= lowerPrefix.length) return;
      seen.add(phrase);
      let score = baseScore;
      if (semanticCtxVec && ctx.semanticEmbeddings) {
        const pMult = computePhraseSemanticBoost(
          semanticCtxVec,
          phrase,
          ctx.semanticEmbeddings,
          semanticLangId,
          semanticLangId === 'ru' ? ctx.ruMorph : null
        );
        if (pMult > 1) score *= pMult;
      }
      results.push({ phrase, score, isCurated: Boolean(isCurated) });
    }

    if (allowRuPhrases) {
      if (prev2Lower) {
        const pairPhrases =
          RU_PHRASES_BY_PAIR[`${prev2Lower}\t${prevLower}`] ||
          (foldEquivalence ? RU_PHRASES_BY_PAIR[`${prev2Norm}\t${prevNorm}`] : null);
        if (pairPhrases) {
          for (let i = 0; i < pairPhrases.length; i += 1) {
            tryAddPhrase(pairPhrases[i], false, Math.max(100, 220 - i * 8), true);
          }
        }
      }

      const prevPhrases =
        RU_PHRASES_BY_PREV[prevLower] ||
        (foldEquivalence ? RU_PHRASES_BY_PREV[prevNorm] : null);
      if (prevPhrases) {
        for (let i = 0; i < prevPhrases.length; i += 1) {
          tryAddPhrase(prevPhrases[i], true, Math.max(85, 140 - i * 2), true);
        }
      }
    }

    if (allowEnPhrases) {
      if (prev2Lower) {
        const enPairPhrases = EN_PHRASES_BY_PAIR[`${prev2Lower}\t${prevLower}`];
        if (enPairPhrases) {
          for (let i = 0; i < enPairPhrases.length; i += 1) {
            tryAddPhrase(enPairPhrases[i], false, Math.max(100, 220 - i * 8), true);
          }
        }
      }
      const enPrevPhrases = EN_PHRASES_BY_PREV[prevLower];
      if (enPrevPhrases) {
        for (let i = 0; i < enPrevPhrases.length; i += 1) {
          tryAddPhrase(enPrevPhrases[i], true, Math.max(85, 140 - i * 2), true);
        }
      }
    }

    // Динамическая сцепка триграмм (работает на RU и EN при длине префикса >= 2):
    // если prev + w1 уверенно тянет за собой w2 в пользовательских или корпусных триграммах,
    // предлагаем готовую 2-словную связку "w1 w2".
    if (lowerPrefix.length >= 2 && Array.isArray(topSingleWords)) {
      const pairLimit = Math.min(topSingleWords.length, 3);
      for (let i = 0; i < pairLimit; i += 1) {
        const w1 = topSingleWords[i];
        if (!w1 || w1.indexOf(' ') !== -1) continue;
        const w1Lower = w1.toLowerCase();
        const w1Norm = foldEquivalence ? normalizeWithFold(w1Lower, foldCfg) : w1Lower;
        const pairKey = `${prevLower}\t${w1Lower}`;
        const pairNorm = `${prevNorm}\t${w1Norm}`;

        let chainW2 = '';
        let chainIsUser = false;
        if (ctx.trigramsByPair) {
          const uTri = ctx.trigramsByPair.get(pairKey) || (pairNorm !== pairKey ? ctx.trigramsByPair.get(pairNorm) : null);
          if (uTri && uTri.length > 0 && (Number(uTri[0].count) || 0) >= 2) {
            chainW2 = uTri[0].next;
            chainIsUser = true;
          }
        }
        if (!chainW2 && i === 0 && (ctx.corpusNgrams || ctx.corpusTrigramsByPair)) {
          let bestEntry = null;
          let bestScore = -1;
          let bestSemMult = 1;
          let totalFreq = 0;
          const evalCorpusTriEntry = (word, freq, lang) => {
            if (activeLangSet && lang && !activeLangSet.has(lang)) return;
            const f = Number(freq) || 0;
            totalFreq += f;
            if (f < 20) return;
            if (word && RU_GEO_PROPER_PHRASE_TAILS.has(word) && (!topicLowerSet || !topicLowerSet.has(word))) {
              return;
            }
            let s = f;
            let semMult = 1;
            if (semanticCtxVec && ctx.semanticEmbeddings && word) {
              semMult = computePhraseSemanticBoost(
                semanticCtxVec,
                word,
                ctx.semanticEmbeddings,
                semanticLangId,
                semanticLangId === 'ru' ? ctx.ruMorph : null
              );
              if (semMult > 1) s *= semMult;
            }
            if (s > bestScore) {
              bestScore = s;
              bestEntry = { word, freq: f };
              bestSemMult = semMult;
            }
          };

          if (ctx.corpusNgrams && typeof forEachCorpusTrigram === 'function') {
            forEachCorpusTrigram(
              ctx.corpusNgrams,
              prevLower,
              prevNorm,
              w1Lower,
              w1Norm,
              foldEquivalence,
              activeLangSet,
              evalCorpusTriEntry
            );
          } else if (ctx.corpusTrigramsByPair) {
            const cTri =
              ctx.corpusTrigramsByPair.get(pairKey) ||
              (foldEquivalence && ctx.corpusTrigramsByNorm ? ctx.corpusTrigramsByNorm.get(pairNorm) : null);
            if (cTri && cTri.length > 0) {
              for (let j = 0; j < cTri.length; j += 1) {
                const e = cTri[j];
                evalCorpusTriEntry(e.word, e.freq, e.lang);
              }
            }
          }
          const bestFreq = bestEntry ? Number(bestEntry.freq) || 0 : 0;
          const minFreq = bestSemMult >= 1.42 ? 20 : 35;
          const minRatio = bestSemMult >= 1.42 ? 0.38 : 0.55;
          if (bestEntry && totalFreq > 0 && bestFreq >= minFreq && bestFreq / totalFreq >= minRatio) {
            chainW2 = bestEntry.word;
          }
        }
        if (chainW2) {
          tryAddPhrase(`${w1Lower} ${chainW2}`, true, Math.max(80, 125 - i * 10), chainIsUser);
        }
      }
    }

    if (results.length > 1) {
      results.sort((a, b) => (b.isCurated ? 1 : 0) - (a.isCurated ? 1 : 0) || b.score - a.score);
    }
    const out = [];
    for (let i = 0; i < results.length && i < 2; i += 1) {
      out.push(results[i].phrase);
      if (outCuratedFlags) outCuratedFlags.push(results[i].isCurated);
    }
    return out;
  }

  const EN_PHRASES_BY_PREV = Object.freeze({
    looking: ['forward to'],
    thank: ['you so much', 'you very much'],
    as: ['soon as possible', 'well as', 'far as'],
    let: ['me know'],
    feel: ['free to'],
    please: ['let me know'],
    by: ['the way'],
    on: ['the other hand'],
    at: ['the same time', 'the moment'],
    in: ['the meantime', 'this case', 'other words'],
    for: ['a while', 'example']
  });

  const EN_PHRASES_BY_PAIR = Object.freeze({
    'looking\tforward': ['to seeing'],
    'thank\tyou': ['so much', 'very much', 'for your help'],
    'feel\tfree': ['to ask', 'to reach out'],
    'by\tthe': ['way'],
    'on\tthe': ['other hand'],
    'at\tthe': ['same time', 'moment'],
    'in\tcase': ['you need', 'of emergency'],
    'please\tlet': ['me know']
  });

  const EN_NEXT_PAIR_PHRASES = Object.freeze({
    'as\tsoon': ['as possible'],
    'by\tthe': ['way'],
    'on\tthe': ['other hand'],
    'please\tlet': ['me know'],
    'feel\tfree': ['to ask']
  });

  const EN_NEXT_MULTIWORD_PREV = new Set(['looking', 'feel']);

  function getNextPhraseSuggestions(prev2Lower, prevLower, opts, context, activeLangSet) {
    const out = { pairPhrases: [], prevPhrases: [] };
    if (!prevLower) return out;
    const allowRuPhrases = !activeLangSet || activeLangSet.has('ru');
    const allowEnPhrases = !activeLangSet || activeLangSet.has('en');
    if (!allowRuPhrases && !allowEnPhrases) return out;

    const ctx = context || {};
    const foldCfg = ctx.foldCfg || buildFoldConfig(ctx.registry);
    const yoMode = (opts && opts.yoMode) || 'force';
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    const ignoredWordsSet = ctx.ignoredWordsSet;
    const foldEquivalence = yoMode !== 'off';
    const prevNorm = foldEquivalence ? normalizeWithFold(prevLower, foldCfg) : prevLower;
    const prev2Norm = prev2Lower && foldEquivalence ? normalizeWithFold(prev2Lower, foldCfg) : prev2Lower;

    if (prev2Lower) {
      if (allowRuPhrases) {
        const pList =
          RU_PHRASES_BY_PAIR[`${prev2Lower}\t${prevLower}`] ||
          (foldEquivalence ? RU_PHRASES_BY_PAIR[`${prev2Norm}\t${prevNorm}`] : null);
        if (pList) {
          for (let i = 0; i < pList.length; i += 1) {
            const clean = formatPhraseForSettings(pList[i], yoMode, hyphenSupport, ignoredWordsSet);
            if (clean) out.pairPhrases.push(clean);
          }
        }
      }
      if (allowEnPhrases) {
        const enList = EN_NEXT_PAIR_PHRASES[`${prev2Lower}\t${prevLower}`];
        if (enList) {
          for (let i = 0; i < enList.length; i += 1) {
            const clean = formatPhraseForSettings(enList[i], yoMode, hyphenSupport, ignoredWordsSet);
            if (clean) out.pairPhrases.push(clean);
          }
        }
      }
    }

    if (allowRuPhrases && (RU_NEXT_MULTIWORD_PREV.has(prevLower) || (foldEquivalence && RU_NEXT_MULTIWORD_PREV.has(prevNorm)))) {
      const list =
        RU_PHRASES_BY_PREV[prevLower] ||
        (foldEquivalence ? RU_PHRASES_BY_PREV[prevNorm] : null);
      if (list) {
        for (let i = 0; i < list.length; i += 1) {
          const clean = formatPhraseForSettings(list[i], yoMode, hyphenSupport, ignoredWordsSet);
          if (clean) out.prevPhrases.push(clean);
        }
      }
    }

    if (allowEnPhrases && EN_NEXT_MULTIWORD_PREV.has(prevLower)) {
      const enPrevList = EN_PHRASES_BY_PREV[prevLower];
      if (enPrevList) {
        for (let i = 0; i < enPrevList.length; i += 1) {
          const clean = formatPhraseForSettings(enPrevList[i], yoMode, hyphenSupport, ignoredWordsSet);
          if (clean) out.prevPhrases.push(clean);
        }
      }
    }

    return out;
  }

  const SHORTHAND_EXPANSIONS = Object.freeze({
    ru: Object.freeze({
      пжлст: ['пожалуйста'],
      пжл: ['пожалуйста'],
      сгдн: ['сегодня'],
      звтр: ['завтра'],
      сйчс: ['сейчас'],
      здрв: ['здравствуйте', 'здравствуй'],
      здр: ['здравствуйте', 'здравствуй'],
      кст: ['кстати'],
      спсб: ['спасибо'],
      вбщ: ['вообще'],
      тлф: ['телефон'],
      имнн: ['именно'],
      обяз: ['обязательно'],
      сообщ: ['сообщение', 'сообщить'],
      сбщ: ['сообщение'],
      хрш: ['хорошо'],
      нрм: ['нормально'],
      пчм: ['почему'],
      кнчн: ['конечно'],
      врм: ['время'],
      мб: ['может быть']
    }),
    en: Object.freeze({
      pls: ['please'],
      plz: ['please'],
      tmrw: ['tomorrow'],
      tmr: ['tomorrow'],
      msg: ['message'],
      mtg: ['meeting'],
      bc: ['because'],
      bcs: ['because'],
      thx: ['thanks'],
      abt: ['about'],
      smth: ['something'],
      sth: ['something'],
      govt: ['government'],
      mgmt: ['management'],
      dept: ['department']
    })
  });

  function hasActiveShorthand(lowerQuery, activeLangSet) {
    if (!lowerQuery) return false;
    const langIds = Object.keys(SHORTHAND_EXPANSIONS);
    for (let i = 0; i < langIds.length; i += 1) {
      const langId = langIds[i];
      if (activeLangSet && !activeLangSet.has(langId)) continue;
      if (Object.prototype.hasOwnProperty.call(SHORTHAND_EXPANSIONS[langId], lowerQuery)) {
        return true;
      }
    }
    return false;
  }

  function getShorthandSuggestions(lowerQuery, opts, context, activeLangSet) {
    if (!lowerQuery) return [];
    const ctx = context || {};
    const yoMode = (opts && opts.yoMode) || 'force';
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    const ignoredWordsSet = ctx.ignoredWordsSet;
    const out = [];
    const seen = new Set();

    const langIds = Object.keys(SHORTHAND_EXPANSIONS);
    for (let i = 0; i < langIds.length; i += 1) {
      const langId = langIds[i];
      if (activeLangSet && !activeLangSet.has(langId)) continue;
      const map = SHORTHAND_EXPANSIONS[langId];
      if (!Object.prototype.hasOwnProperty.call(map, lowerQuery)) continue;
      const targets = map[lowerQuery];
      for (let j = 0; j < targets.length; j += 1) {
        const clean = formatPhraseForSettings(targets[j], yoMode, hyphenSupport, ignoredWordsSet);
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    }
    return out;
  }

  function buildQueryContextLookup(prev2Lower, prevLower, ctx, foldCfg, activeLangSet) {
    if (!prevLower || !ctx) return null;
    const byNorm = new Map();
    const prevNorm = normalizeWithFold(prevLower, foldCfg);

    function addBucket(list, tier, isCorpus) {
      if (!list || list.length === 0) return;
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (!item) continue;
        if (isCorpus && activeLangSet && item.lang && !activeLangSet.has(item.lang)) continue;
        const w = typeof item === 'string' ? item : item.word || item.next;
        if (!w) continue;
        const wNorm = (typeof item === 'object' && item.norm) ? item.norm : normalizeWithFold(w, foldCfg);
        if (!byNorm.has(wNorm)) {
          byNorm.set(wNorm, {
            tier,
            freq: typeof item === 'string' ? 50 : Number(item.freq || item.count) || 1,
            updatedAt: typeof item === 'object' ? Number(item.updatedAt) || 0 : 0
          });
        }
      }
    }

    if (prev2Lower) {
      const prev2Norm = normalizeWithFold(prev2Lower, foldCfg);
      const pairKey = `${prev2Lower}\t${prevLower}`;
      const pairNorm = `${prev2Norm}\t${prevNorm}`;

      if (ctx.trigramsByPair) {
        addBucket(ctx.trigramsByPair.get(pairKey), 'user_trigram', false);
        if (pairNorm !== pairKey) {
          addBucket(ctx.trigramsByPair.get(pairNorm), 'user_trigram', false);
        }
      }
      if (ctx.starterTrigramsByPair) {
        addBucket(ctx.starterTrigramsByPair.get(pairKey), 'starter_trigram', false);
        if (ctx.starterTrigramsByNorm && pairNorm !== pairKey) {
          addBucket(ctx.starterTrigramsByNorm.get(pairNorm), 'starter_trigram', false);
        }
      }
      if (ctx.corpusNgrams && typeof forEachCorpusTrigram === 'function') {
        forEachCorpusTrigram(
          ctx.corpusNgrams,
          prev2Lower,
          prev2Norm,
          prevLower,
          prevNorm,
          true,
          activeLangSet,
          (w, freq) => {
            const wNorm = normalizeWithFold(w, foldCfg);
            if (!byNorm.has(wNorm)) {
              byNorm.set(wNorm, { tier: 'corpus_trigram', freq: Number(freq) || 1, updatedAt: 0 });
            }
          }
        );
      } else if (ctx.corpusTrigramsByPair) {
        addBucket(ctx.corpusTrigramsByPair.get(pairKey), 'corpus_trigram', true);
        if (ctx.corpusTrigramsByNorm && pairNorm !== pairKey) {
          addBucket(ctx.corpusTrigramsByNorm.get(pairNorm), 'corpus_trigram', true);
        } else if (ctx.corpusTrigramsByNorm && byNorm.size === 0) {
          addBucket(ctx.corpusTrigramsByNorm.get(pairNorm), 'corpus_trigram', true);
        }
      }
    }

    if (ctx.bigramsByPrev) {
      addBucket(ctx.bigramsByPrev.get(prevLower), 'user_bigram', false);
      if (prevNorm !== prevLower) {
        addBucket(ctx.bigramsByPrev.get(prevNorm), 'user_bigram', false);
      }
    }
    if (ctx.starterBigramsByPrev) {
      addBucket(ctx.starterBigramsByPrev.get(prevLower), 'starter_bigram', false);
      if (ctx.starterBigramsByNorm && prevNorm !== prevLower) {
        addBucket(ctx.starterBigramsByNorm.get(prevNorm), 'starter_bigram', false);
      }
    }
    if (ctx.corpusNgrams && typeof forEachCorpusBigram === 'function') {
      forEachCorpusBigram(ctx.corpusNgrams, prevLower, prevNorm, true, activeLangSet, (w, freq) => {
        const wNorm = normalizeWithFold(w, foldCfg);
        if (!byNorm.has(wNorm)) {
          byNorm.set(wNorm, { tier: 'corpus_bigram', freq: Number(freq) || 1, updatedAt: 0 });
        }
      });
    } else if (ctx.corpusBigramsByPrev) {
      addBucket(ctx.corpusBigramsByPrev.get(prevLower), 'corpus_bigram', true);
      if (ctx.corpusBigramsByNorm) {
        addBucket(ctx.corpusBigramsByNorm.get(prevNorm), 'corpus_bigram', true);
      }
    }

    return byNorm.size > 0 ? byNorm : null;
  }

  function lookupContextMatch(ctxLookup, candidateRaw, candidateNorm, foldCfg) {
    if (!ctxLookup || !candidateRaw) return null;
    const candNorm = candidateNorm || normalizeWithFold(candidateRaw.toLowerCase(), foldCfg);
    return ctxLookup.get(candNorm) || null;
  }

  function findWordEntryInList(list, candLower, candNorm, foldCfg, activeLangSet) {
    if (!list) return null;
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!item) continue;
      if (activeLangSet && item.lang && !activeLangSet.has(item.lang)) continue;
      const w = typeof item === 'string' ? item : item.word || item.next;
      if (!w) continue;
      const wNorm = (typeof item === 'object' && item.norm) ? item.norm : normalizeWithFold(w, foldCfg);
      if (w === candLower || (candNorm && wNorm === candNorm)) {
        return typeof item === 'string'
          ? { word: w, freq: 50, updatedAt: 0 }
          : { word: w, freq: Number(item.freq || item.count) || 1, updatedAt: Number(item.updatedAt) || 0 };
      }
    }
    return null;
  }

  function getContextMatchInfo(prev2Lower, prevLower, candidateRaw, candidateNorm, ctx, foldCfg, activeLangSet) {
    if (!prevLower || !ctx) return null;
    const candLower = candidateRaw.toLowerCase();
    const candNorm = candidateNorm || normalizeWithFold(candLower, foldCfg);
    const prevNorm = normalizeWithFold(prevLower, foldCfg);

    if (prev2Lower) {
      const prev2Norm = normalizeWithFold(prev2Lower, foldCfg);
      const pairKey = `${prev2Lower}\t${prevLower}`;
      const pairNorm = `${prev2Norm}\t${prevNorm}`;

      if (ctx.trigramsByPair) {
        const uTri = ctx.trigramsByPair.get(pairKey) || (pairNorm !== pairKey ? ctx.trigramsByPair.get(pairNorm) : null);
        const hit = findWordEntryInList(uTri, candLower, candNorm, foldCfg, null);
        if (hit) return { tier: 'user_trigram', freq: hit.freq, updatedAt: hit.updatedAt };
      }

      if (ctx.starterTrigramsByPair) {
        const sTri =
          ctx.starterTrigramsByPair.get(pairKey) ||
          (ctx.starterTrigramsByNorm ? ctx.starterTrigramsByNorm.get(pairNorm) : null);
        const hit = findWordEntryInList(sTri, candLower, candNorm, foldCfg, null);
        if (hit) return { tier: 'starter_trigram', freq: 60, updatedAt: 0 };
      }

      if (ctx.corpusNgrams && typeof lookupCorpusTrigramMatch === 'function') {
        const hit = lookupCorpusTrigramMatch(
          ctx.corpusNgrams, prev2Lower, prev2Norm, prevLower, prevNorm, candLower, candNorm, true, activeLangSet
        );
        if (hit) return { tier: 'corpus_trigram', freq: hit.freq, updatedAt: 0 };
      } else if (ctx.corpusTrigramsByPair) {
        const cTri =
          ctx.corpusTrigramsByPair.get(pairKey) ||
          (ctx.corpusTrigramsByNorm ? ctx.corpusTrigramsByNorm.get(pairNorm) : null);
        const hit = findWordEntryInList(cTri, candLower, candNorm, foldCfg, activeLangSet);
        if (hit) return { tier: 'corpus_trigram', freq: hit.freq, updatedAt: 0 };
      }
    }

    if (ctx.bigramsByPrev) {
      const uBucket = ctx.bigramsByPrev.get(prevLower) || (prevNorm !== prevLower ? ctx.bigramsByPrev.get(prevNorm) : null);
      const hit = findWordEntryInList(uBucket, candLower, candNorm, foldCfg, null);
      if (hit) return { tier: 'user_bigram', freq: hit.freq, updatedAt: hit.updatedAt };
    }

    if (ctx.starterBigramsByPrev) {
      const sBucket =
        ctx.starterBigramsByPrev.get(prevLower) ||
        (ctx.starterBigramsByNorm ? ctx.starterBigramsByNorm.get(prevNorm) : null);
      const hit = findWordEntryInList(sBucket, candLower, candNorm, foldCfg, null);
      if (hit) return { tier: 'starter_bigram', freq: 50, updatedAt: 0 };
    }

    if (ctx.corpusNgrams && typeof lookupCorpusBigramMatch === 'function') {
      const hit = lookupCorpusBigramMatch(
        ctx.corpusNgrams, prevLower, prevNorm, candLower, candNorm, true, activeLangSet
      );
      if (hit) return { tier: 'corpus_bigram', freq: hit.freq, updatedAt: 0 };
    } else if (ctx.corpusBigramsByPrev) {
      const cBucket =
        ctx.corpusBigramsByPrev.get(prevLower) ||
        (ctx.corpusBigramsByNorm ? ctx.corpusBigramsByNorm.get(prevNorm) : null);
      const hit = findWordEntryInList(cBucket, candLower, candNorm, foldCfg, activeLangSet);
      if (hit) return { tier: 'corpus_bigram', freq: hit.freq, updatedAt: 0 };
    }

    return null;
  }

  function getBigramMatchType(prevLower, candidateRaw, candidateNorm, ctx, foldCfg, activeLangSet) {
    if (!prevLower || !ctx) return null;
    const candLower = candidateRaw.toLowerCase();
    const candNorm = candidateNorm || normalizeWithFold(candLower, foldCfg);
    const prevNorm = normalizeWithFold(prevLower, foldCfg);

    if (ctx.bigramsByPrev) {
      const uBucket = ctx.bigramsByPrev.get(prevLower) || (prevNorm !== prevLower ? ctx.bigramsByPrev.get(prevNorm) : null);
      if (findWordEntryInList(uBucket, candLower, candNorm, foldCfg, null)) return 'user';
    }

    if (ctx.starterBigramsByPrev) {
      const sBucket =
        ctx.starterBigramsByPrev.get(prevLower) ||
        (ctx.starterBigramsByNorm ? ctx.starterBigramsByNorm.get(prevNorm) : null);
      if (findWordEntryInList(sBucket, candLower, candNorm, foldCfg, null)) return 'starter';
    }

    if (ctx.corpusNgrams && typeof lookupCorpusBigramMatch === 'function') {
      if (lookupCorpusBigramMatch(ctx.corpusNgrams, prevLower, prevNorm, candLower, candNorm, true, activeLangSet)) {
        return 'corpus';
      }
    } else if (ctx.corpusBigramsByPrev) {
      const cBucket =
        ctx.corpusBigramsByPrev.get(prevLower) ||
        (ctx.corpusBigramsByNorm ? ctx.corpusBigramsByNorm.get(prevNorm) : null);
      if (findWordEntryInList(cBucket, candLower, candNorm, foldCfg, activeLangSet)) return 'corpus';
    }

    return null;
  }

  function getBestKnownFrequency(index, lowerWord, normWord, yoMode) {
    let bestFreq = 0;
    if (yoMode === 'off') {
      const idx = findExactWordIndexByNorm(index, lowerWord, normWord);
      if (idx !== -1) bestFreq = index.freqs[idx];
    } else {
      const indices = lookupNormIndices(index, normWord);
      if (indices && indices.length > 0) {
        for (let i = 0; i < indices.length; i += 1) {
          const f = index.freqs[indices[i]];
          if (f > bestFreq) bestFreq = f;
        }
      }
    }
    return bestFreq;
  }

  function isInUserDict(lowerWord, normWord, yoMode, ctx) {
    const userDict = (ctx && ctx.userDict) || {};
    if (Object.prototype.hasOwnProperty.call(userDict, lowerWord)) return true;
    if (yoMode !== 'off' && normWord) {
      const bucket = ctx && ctx.userDictByFirstChar ? ctx.userDictByFirstChar.get(normWord[0]) : ctx && ctx.userDictEntries;
      if (Array.isArray(bucket)) {
        for (let i = 0; i < bucket.length; i += 1) {
          if (bucket[i].norm === normWord) return true;
        }
      }
    }
    return false;
  }

  function isKnownWord(index, lowerWord, normWord, yoMode, ctx) {
    if (isInUserDict(lowerWord, normWord, yoMode, ctx)) return true;
    if (yoMode === 'off') {
      return findExactWordIndexByNorm(index, lowerWord, normWord) !== -1;
    }
    return index.foldAliasMap.has(normWord) || findExactWordIndexByNorm(index, normWord, normWord) !== -1;
  }

  function getBaseFrequency(index, lowerWord, foldCfg) {
    const norm = normalizeWithFold(lowerWord, foldCfg);
    const exactIdx = findExactWordIndexByNorm(index, lowerWord, norm);
    if (exactIdx !== -1) {
      return index.freqs[exactIdx];
    }
    const indices = lookupNormIndices(index, norm);
    if (!indices || indices.length === 0) return 0;
    return index.freqs[indices[0]];
  }

  const SEMANTIC_COS_THRESHOLD = T9_WEIGHTS.SEMANTIC_COS_THRESHOLD;
  const SEMANTIC_COS_SPAN = T9_WEIGHTS.SEMANTIC_COS_SPAN;
  const SEMANTIC_MAX_BOOST = T9_WEIGHTS.SEMANTIC_MAX_BOOST;
  const SEMANTIC_MAX_CONTEXT_WORDS = T9_WEIGHTS.SEMANTIC_MAX_CONTEXT_WORDS;
  const SEMANTIC_PHRASE_BOOST_DAMP = T9_WEIGHTS.SEMANTIC_PHRASE_BOOST_DAMP;
  const SEMANTIC_PREFIX1_MIN_COS = T9_WEIGHTS.SEMANTIC_PREFIX1_MIN_COS;
  const SEMANTIC_PREFIX2_MIN_COS = T9_WEIGHTS.SEMANTIC_PREFIX2_MIN_COS;
  const SEMANTIC_PREFIX1_MAX_SCAN = T9_WEIGHTS.SEMANTIC_PREFIX1_MAX_SCAN;
  const SEMANTIC_PREFIX2_MAX_SCAN = T9_WEIGHTS.SEMANTIC_PREFIX2_MAX_SCAN;
  const SEMANTIC_NEXT_MIN_COS = T9_WEIGHTS.SEMANTIC_NEXT_MIN_COS;

  const SEMANTIC_CTX_STOPWORDS = new Set([
    'the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'our', 'their', 'his', 'her', 'its',
    'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'and', 'or', 'but', 'if', 'as', 'so',
    'is', 'are', 'was', 'were', 'be', 'been', 'not', 'no', 'it', 'he', 'she', 'we', 'they', 'you', 'me',
    'в', 'во', 'на', 'с', 'со', 'к', 'ко', 'о', 'об', 'обо', 'у', 'от', 'до', 'из', 'за', 'по', 'при',
    'без', 'для', 'над', 'под', 'про', 'через', 'не', 'ни', 'и', 'а', 'но', 'или', 'что', 'как',
    'это', 'этот', 'эта', 'эти', 'мой', 'моя', 'моё', 'мое', 'свой', 'своя', 'свою', 'наш', 'наша',
    'ваш', 'ваша', 'весь', 'вся', 'все', 'всё', 'очень', 'прямо', 'просто', 'нужно', 'надо', 'можно'
  ]);

  const SEMANTIC_CTX_GENERIC_MODS = new Set([
    'new', 'good', 'great', 'best', 'big', 'small', 'old', 'other', 'more', 'some', 'another', 'last', 'next',
    'новый', 'новая', 'новое', 'новые', 'нового', 'новую', 'новом', 'новой', 'новым', 'новых',
    'хороший', 'хорошая', 'хорошее', 'хорошие', 'хорошего', 'хорошую', 'хорошим', 'хорошей',
    'большой', 'большая', 'большое', 'большие', 'большого', 'большую', 'маленький', 'старый', 'другой',
    'подробный', 'свободный', 'свободная', 'полный', 'чистый', 'чистую', 'красивый', 'красивое',
    'сложный', 'интересный', 'интересную', 'нужный', 'нужное', 'обычный', 'рабочий', 'рабочую'
  ]);

  function lookupSemanticVectorRow(embeddings, langId, rawWord, ruMorph) {
    if (!embeddings || !embeddings.vectors || !rawWord) return -1;
    const map = langId === 'ru' ? embeddings.ruIndexMap : langId === 'en' ? embeddings.enIndexMap : null;
    if (!map || map.size === 0) return -1;
    const lower = String(rawWord).trim().toLowerCase();
    if (!lower) return -1;
    const key = langId === 'ru' && lower.indexOf('ё') !== -1 ? lower.replace(/ё/g, 'е') : lower;

    let rowCache = null;
    let rowCacheKey = key;
    if (langId === 'ru' && ruMorph && ruMorph._semRowCache) {
      if (ruMorph._semRowCacheEmb !== embeddings) {
        ruMorph._semRowCache.clear();
        ruMorph._semRowCacheEmb = embeddings;
      }
      rowCache = ruMorph._semRowCache;
      const cached = rowCache.get(key);
      if (cached !== undefined) return cached;
    } else {
      if (!embeddings._rowCache) embeddings._rowCache = new Map();
      rowCache = embeddings._rowCache;
      rowCacheKey = langId === 'ru' ? key : `\x01${key}`;
      const cached = rowCache.get(rowCacheKey);
      if (cached !== undefined) return cached;
    }

    function storeAndReturn(val) {
      if (rowCache) {
        if (rowCache.size >= 4096) rowCache.clear();
        rowCache.set(rowCacheKey, val);
      }
      return val;
    }

    // В нейро-пространстве словоформ (neuralLm) канонизируем RU существительные/прилагательные к лемме,
    // чтобы косвенные падежи (столе/чашки/большом) сравнивались по чистой теме без смещения падежной оси.
    if (embeddings.isNeuralView && langId === 'ru' && ruMorph && typeof analyzeRuNominalWord === 'function') {
      const analyses = analyzeRuNominalWord(lower, key, ruMorph);
      if (analyses && analyses.length > 0) {
        let adjRow = -1;
        let hasUnindexedAdj = false;
        for (let i = 0; i < analyses.length; i += 1) {
          const an = analyses[i];
          if (an.pos === 'noun' && an.lemmaIdx >= 0) {
            const lem = ruMorph.nounLemmas[an.lemmaIdx];
            const lemRow = lem ? map.get(lem) : undefined;
            if (lemRow !== undefined) return storeAndReturn(lemRow);
          } else if (adjRow === -1 && an.pos === 'adj') {
            if (an.lemmaIdx >= 0) {
              const lem = ruMorph.adjLemmas[an.lemmaIdx];
              const lemRow = lem ? map.get(lem) : undefined;
              if (lemRow !== undefined) adjRow = lemRow;
            } else {
              hasUnindexedAdj = true;
            }
          }
        }
        if (adjRow !== -1) return storeAndReturn(adjRow);
        if (hasUnindexedAdj && key.length >= 6) {
          let adjStem = '';
          const t3 = key.length >= 7 ? key.slice(-3) : '';
          if (t3 === 'ого' || t3 === 'его' || t3 === 'ому' || t3 === 'ему' || t3 === 'ыми' || t3 === 'ими') {
            adjStem = key.slice(0, -3);
          } else {
            const t2 = key.slice(-2);
            if (
              t2 === 'ом' || t2 === 'ем' || t2 === 'ой' || t2 === 'ей' ||
              t2 === 'ым' || t2 === 'им' || t2 === 'ых' || t2 === 'их' ||
              t2 === 'ую' || t2 === 'юю' || t2 === 'ая' || t2 === 'яя' ||
              t2 === 'ое' || t2 === 'ее' || t2 === 'ые' || t2 === 'ие'
            ) {
              adjStem = key.slice(0, -2);
            }
          }
          if (adjStem.length >= 4) {
            const adjSufs = ['ый', 'ий', 'ой'];
            for (let s = 0; s < adjSufs.length; s += 1) {
              const hit = map.get(adjStem + adjSufs[s]);
              if (hit !== undefined) return storeAndReturn(hit);
            }
          }
        }
      }
    }

    let row = map.get(key);
    if (row !== undefined) return storeAndReturn(row);

    function trySuffixList(base, suffixes) {
      if (!base || base.length < 4) return -1;
      for (let i = 0; i < suffixes.length; i += 1) {
        const hit = map.get(suffixes[i] ? base + suffixes[i] : base);
        if (hit !== undefined) return hit;
      }
      return -1;
    }

    if (key.length >= 5) {
      if (langId === 'ru') {
        if (key.length >= 7) {
          const tail3 = key.slice(-3);
          const stem3 = key.slice(0, -3);
          if (tail3 === 'ами' || tail3 === 'ями') {
            row = trySuffixList(stem3, ['', 'а', 'я', 'ь']);
            if (row !== -1) return storeAndReturn(row);
          } else if (
            tail3 === 'ого' ||
            tail3 === 'его' ||
            tail3 === 'ому' ||
            tail3 === 'ему' ||
            tail3 === 'ыми' ||
            tail3 === 'ими'
          ) {
            row = trySuffixList(stem3, ['ый', 'ий', 'ой']);
            if (row !== -1) return storeAndReturn(row);
          }
        }
        if (key.length >= 6) {
          const tail2 = key.slice(-2);
          const stem2 = key.slice(0, -2);
          if (tail2 === 'ом' || tail2 === 'ем') {
            row = trySuffixList(stem2, ['', 'о', 'е', 'ь']);
            if (row !== -1) return storeAndReturn(row);
          } else if (tail2 === 'ой' || tail2 === 'ей' || tail2 === 'ою' || tail2 === 'ею') {
            row = trySuffixList(stem2, ['а', 'я', 'ый', 'ий', 'ь']);
            if (row !== -1) return storeAndReturn(row);
          } else if (
            tail2 === 'ах' ||
            tail2 === 'ях' ||
            tail2 === 'ам' ||
            tail2 === 'ям' ||
            tail2 === 'ов' ||
            tail2 === 'ев'
          ) {
            row = trySuffixList(stem2, ['', 'а', 'я', 'ь']);
            if (row !== -1) return storeAndReturn(row);
          } else if (tail2 === 'ую' || tail2 === 'юю') {
            row = trySuffixList(stem2, ['ый', 'ий', 'ой', 'а', 'я']);
            if (row !== -1) return storeAndReturn(row);
          } else if (tail2 === 'ых' || tail2 === 'их') {
            row = trySuffixList(stem2, ['ый', 'ий', 'ой']);
            if (row !== -1) return storeAndReturn(row);
          } else if (tail2 === 'ии' || tail2 === 'ию' || tail2 === 'ия' || tail2 === 'ие') {
            row = trySuffixList(stem2, ['ие', 'ия']);
            if (row !== -1) return storeAndReturn(row);
          }
        }
        const tail1 = key.slice(-1);
        const stem1 = key.slice(0, -1);
        if (tail1 === 'а' || tail1 === 'у' || tail1 === 'е' || tail1 === 'ы' || tail1 === 'и') {
          row = trySuffixList(stem1, ['', 'а', 'я', 'о', 'ь']);
          if (row !== -1) return storeAndReturn(row);
        }
        if (tail1 === 'ю' || tail1 === 'я') {
          row = trySuffixList(stem1, ['я', 'а', '', 'ь']);
          if (row !== -1) return storeAndReturn(row);
        }
      }

      if (langId === 'en') {
        if (key.length >= 6 && key.endsWith('ies')) {
          return storeAndReturn(trySuffixList(key.slice(0, -3), ['y']));
        }
        if (key.length >= 6 && key.endsWith('ing')) {
          const stem = key.slice(0, -3);
          row = trySuffixList(stem, ['', 'e']);
          if (row !== -1) return storeAndReturn(row);
          if (stem.length >= 5 && stem[stem.length - 1] === stem[stem.length - 2]) {
            return storeAndReturn(trySuffixList(stem.slice(0, -1), ['']));
          }
          return storeAndReturn(-1);
        }
        if (key.endsWith('ed')) {
          const stem = key.slice(0, -2);
          row = trySuffixList(stem, ['', 'e']);
          if (row !== -1) return storeAndReturn(row);
          if (stem.length >= 5 && stem[stem.length - 1] === stem[stem.length - 2]) {
            return storeAndReturn(trySuffixList(stem.slice(0, -1), ['']));
          }
          return storeAndReturn(-1);
        }
        if (key.endsWith('es')) {
          return storeAndReturn(trySuffixList(key.slice(0, -2), ['', 'e']));
        }
        if (key.endsWith('s') && !key.endsWith('ss')) {
          return storeAndReturn(trySuffixList(key.slice(0, -1), ['']));
        }
      }
    }

    if (langId === 'ru' && ruMorph && typeof analyzeRuNominalWord === 'function') {
      const analyses = analyzeRuNominalWord(lower, key, ruMorph);
      if (analyses) {
        for (let i = 0; i < analyses.length; i += 1) {
          if (analyses[i].pos === 'noun' && analyses[i].lemmaIdx >= 0) {
            const lem = ruMorph.nounLemmas[analyses[i].lemmaIdx];
            const lemRow = map.get(lem);
            if (lemRow !== undefined) return storeAndReturn(lemRow);
          }
        }
      }
    }

    // Если RU-лемма отсутствует в словаре neuralLm (напр. «розетка», но есть «розетку»/«розетки»),
    // пробуем её базовые косвенные словоформы для сохранения семантического охвата лексемы.
    if (embeddings.isNeuralView && langId === 'ru' && key.length >= 5) {
      const last = key[key.length - 1];
      if (last === 'а') {
        const hit = trySuffixList(key.slice(0, -1), ['у', 'и', 'ы', 'е', 'ой']);
        if (hit !== -1) return storeAndReturn(hit);
      } else if (last === 'я') {
        const hit = trySuffixList(key.slice(0, -1), ['ю', 'и', 'е', 'ей']);
        if (hit !== -1) return storeAndReturn(hit);
      } else if (last === 'о' || last === 'е') {
        const hit = trySuffixList(key.slice(0, -1), ['а', 'у', 'е', 'ом', 'я', 'ю']);
        if (hit !== -1) return storeAndReturn(hit);
      } else if (last === 'ь') {
        const hit = trySuffixList(key.slice(0, -1), ['и', 'я', 'ю', 'е', 'ем', 'ью']);
        if (hit !== -1) return storeAndReturn(hit);
      } else {
        const hit = trySuffixList(key, ['а', 'у', 'е', 'ом', 'ы', 'и', 'ов']);
        if (hit !== -1) return storeAndReturn(hit);
      }
    }

    return storeAndReturn(-1);
  }

  function buildSemanticContextVector(topicWords, prev2Word, prevWord, embeddings, langId, ruMorph) {
    if (!embeddings || !embeddings.vectors || !(embeddings.dim > 0)) return null;
    if (langId !== 'ru' && langId !== 'en') return null;

    const dim = embeddings.dim;
    const vecs = embeddings.vectors;
    const isNeural = Boolean(embeddings.isNeuralView && typeof ensureNeuralSemanticIso === 'function');
    const iso = isNeural ? ensureNeuralSemanticIso(embeddings, langId) : null;
    if (isNeural && !iso) return null;

    const acc = new Float32Array(dim);
    const seen = new Set();
    const lim4 = dim - 3;
    let hitCount = 0;

    function addContextWord(rawWord, weight) {
      if (!rawWord) return false;
      const lower = String(rawWord).trim().toLowerCase();
      if (!lower || lower.length < 2) return false;
      const key = langId === 'ru' && lower.indexOf('ё') !== -1 ? lower.replace(/ё/g, 'е') : lower;
      if (seen.has(key)) return false;
      seen.add(key);
      const row = lookupSemanticVectorRow(embeddings, langId, key, ruMorph);
      if (row < 0) return false;
      const offset = row * dim;
      if (offset + dim > vecs.length) return false;
      if (iso) {
        const idx = row - iso.start;
        if (idx < 0 || idx >= iso.count) return false;
        const ir = iso.invRaw[idx];
        const wScaled = iso.invCen[idx] * weight;
        const mean = iso.mean;
        let d = 0;
        for (; d < lim4; d += 4) {
          acc[d] += (vecs[offset + d] * ir - mean[d]) * wScaled;
          acc[d + 1] += (vecs[offset + d + 1] * ir - mean[d + 1]) * wScaled;
          acc[d + 2] += (vecs[offset + d + 2] * ir - mean[d + 2]) * wScaled;
          acc[d + 3] += (vecs[offset + d + 3] * ir - mean[d + 3]) * wScaled;
        }
        for (; d < dim; d += 1) {
          acc[d] += (vecs[offset + d] * ir - mean[d]) * wScaled;
        }
      } else {
        let d = 0;
        for (; d < lim4; d += 4) {
          acc[d] += vecs[offset + d] * weight;
          acc[d + 1] += vecs[offset + d + 1] * weight;
          acc[d + 2] += vecs[offset + d + 2] * weight;
          acc[d + 3] += vecs[offset + d + 3] * weight;
        }
        for (; d < dim; d += 1) {
          acc[d] += vecs[offset + d] * weight;
        }
      }
      hitCount += 1;
      return true;
    }

    const prevLowerClean = prevWord ? String(prevWord).trim().toLowerCase() : '';
    const prevFoldedClean =
      langId === 'ru' && prevLowerClean.indexOf('ё') !== -1 ? prevLowerClean.replace(/ё/g, 'е') : prevLowerClean;
    const prevIsStop = !prevFoldedClean || SEMANTIC_CTX_STOPWORDS.has(prevFoldedClean);
    const prevIsGenericMod = !prevIsStop && SEMANTIC_CTX_GENERIC_MODS.has(prevFoldedClean);
    const p2Clean = prev2Word ? String(prev2Word).trim().toLowerCase() : '';
    const p2Fold = langId === 'ru' && p2Clean.indexOf('ё') !== -1 ? p2Clean.replace(/ё/g, 'е') : p2Clean;
    const hasContentPrev2 = Boolean(p2Fold && !SEMANTIC_CTX_STOPWORDS.has(p2Fold));

    if (prevWord && !prevIsStop) {
      addContextWord(prevWord, prevIsGenericMod && hasContentPrev2 ? 0.45 : 1.0);
    }
    if (hasContentPrev2) {
      addContextWord(prev2Word, prevIsStop || prevIsGenericMod ? 0.92 : 0.85);
    }

    if (Array.isArray(topicWords)) {
      let topicIdx = 0;
      for (let i = 0; i < topicWords.length && topicIdx < SEMANTIC_MAX_CONTEXT_WORDS; i += 1) {
        const w = topicWords[i];
        if (!w) continue;
        const wClean = String(w).trim().toLowerCase();
        const wFold = langId === 'ru' && wClean.indexOf('ё') !== -1 ? wClean.replace(/ё/g, 'е') : wClean;
        if (SEMANTIC_CTX_STOPWORDS.has(wFold)) continue;
        const weight = 1 / (1 + topicIdx * 0.14);
        if (addContextWord(w, weight)) {
          topicIdx += 1;
        }
      }
    }

    if (hitCount === 0) return null;

    let normSq = 0;
    for (let d = 0; d < dim; d += 1) {
      normSq += acc[d] * acc[d];
    }
    if (!(normSq > 1e-9)) return null;
    const invNorm = 1 / Math.sqrt(normSq);
    for (let d = 0; d < dim; d += 1) {
      acc[d] *= invNorm;
    }
    if (iso) {
      let qm = 0;
      const mean = iso.mean;
      for (let d = 0; d < dim; d += 1) qm += acc[d] * mean[d];
      acc._meanDot = qm;
      acc._langId = langId;
    }
    return acc;
  }

  function computeWordPairCosSimByRow(headRow, candidateWord, embeddings, langId, ruMorph) {
    if (!(headRow >= 0) || !candidateWord || !embeddings || !embeddings.vectors || !(embeddings.dim > 0)) {
      return 0;
    }
    const candRow = lookupSemanticVectorRow(embeddings, langId, candidateWord, ruMorph);
    if (candRow < 0 || candRow === headRow) return 0;
    const dim = embeddings.dim;
    const vecs = embeddings.vectors;
    const offA = headRow * dim;
    const offB = candRow * dim;
    if (offA + dim > vecs.length || offB + dim > vecs.length) return 0;

    const lim4 = dim - 3;
    if (embeddings.isNeuralView && typeof ensureNeuralSemanticIso === 'function') {
      const iso = ensureNeuralSemanticIso(embeddings, langId);
      if (!iso) return 0;
      const idxA = headRow - iso.start;
      const idxB = candRow - iso.start;
      if (idxA < 0 || idxA >= iso.count || idxB < 0 || idxB >= iso.count) return 0;
      const irA = iso.invRaw[idxA];
      const irB = iso.invRaw[idxB];
      const mean = iso.mean;
      let dot = 0;
      let d = 0;
      for (; d < lim4; d += 4) {
        dot +=
          (vecs[offA + d] * irA - mean[d]) * (vecs[offB + d] * irB - mean[d]) +
          (vecs[offA + d + 1] * irA - mean[d + 1]) * (vecs[offB + d + 1] * irB - mean[d + 1]) +
          (vecs[offA + d + 2] * irA - mean[d + 2]) * (vecs[offB + d + 2] * irB - mean[d + 2]) +
          (vecs[offA + d + 3] * irA - mean[d + 3]) * (vecs[offB + d + 3] * irB - mean[d + 3]);
      }
      for (; d < dim; d += 1) {
        dot += (vecs[offA + d] * irA - mean[d]) * (vecs[offB + d] * irB - mean[d]);
      }
      return dot * iso.invCen[idxA] * iso.invCen[idxB];
    }

    let dot = 0;
    let d = 0;
    for (; d < lim4; d += 4) {
      dot +=
        vecs[offA + d] * vecs[offB + d] +
        vecs[offA + d + 1] * vecs[offB + d + 1] +
        vecs[offA + d + 2] * vecs[offB + d + 2] +
        vecs[offA + d + 3] * vecs[offB + d + 3];
    }
    for (; d < dim; d += 1) {
      dot += vecs[offA + d] * vecs[offB + d];
    }
    return dot / (127 * 127);
  }

  function computeSemanticCosSim(ctxVec, candidateWord, embeddings, langId, ruMorph) {
    if (!ctxVec || !candidateWord || !embeddings || !embeddings.vectors || !(embeddings.dim > 0)) {
      return 0;
    }
    const row = lookupSemanticVectorRow(embeddings, langId, candidateWord, ruMorph);
    if (row < 0) return 0;
    const dim = embeddings.dim;
    const vecs = embeddings.vectors;
    const offset = row * dim;
    if (offset + dim > vecs.length || ctxVec.length !== dim) return 0;

    let dot = 0;
    const lim4 = dim - 3;
    let d = 0;
    for (; d < lim4; d += 4) {
      dot +=
        ctxVec[d] * vecs[offset + d] +
        ctxVec[d + 1] * vecs[offset + d + 1] +
        ctxVec[d + 2] * vecs[offset + d + 2] +
        ctxVec[d + 3] * vecs[offset + d + 3];
    }
    for (; d < dim; d += 1) {
      dot += ctxVec[d] * vecs[offset + d];
    }

    if (embeddings.isNeuralView && typeof ensureNeuralSemanticIso === 'function') {
      const iso = ensureNeuralSemanticIso(embeddings, langId);
      if (!iso) return 0;
      const idx = row - iso.start;
      if (idx < 0 || idx >= iso.count) return 0;
      let qm = ctxVec._langId === langId && ctxVec._meanDot !== undefined ? ctxVec._meanDot : NaN;
      if (!Number.isFinite(qm)) {
        qm = 0;
        const mean = iso.mean;
        for (let k = 0; k < dim; k += 1) qm += ctxVec[k] * mean[k];
      }
      return iso.invCen[idx] * (dot * iso.invRaw[idx] - qm);
    }

    return dot / 127;
  }

  function computeSemanticBoost(ctxVec, candidateWord, embeddings, langId, ruMorph) {
    const cosSim = computeSemanticCosSim(ctxVec, candidateWord, embeddings, langId, ruMorph);
    if (!(cosSim > SEMANTIC_COS_THRESHOLD)) {
      return 1;
    }
    const t = Math.min(1, (cosSim - SEMANTIC_COS_THRESHOLD) / SEMANTIC_COS_SPAN);
    return 1 + (SEMANTIC_MAX_BOOST - 1) * t;
  }

  function computePhraseSemanticBoost(ctxVec, phrase, embeddings, langId, ruMorph) {
    if (!ctxVec || !phrase || !embeddings || !embeddings.vectors) return 1;
    const str = String(phrase);
    let pos = 0;
    const len = str.length;
    let bestBoost = 1;
    while (pos < len) {
      while (pos < len && str.charCodeAt(pos) <= 32) pos += 1;
      if (pos >= len) break;
      let end = str.indexOf(' ', pos);
      if (end === -1) end = len;
      if (end - pos >= 3) {
        const b = computeSemanticBoost(ctxVec, str.slice(pos, end), embeddings, langId, ruMorph);
        if (b > bestBoost) bestBoost = b;
      }
      pos = end + 1;
    }
    return bestBoost > 1 ? 1 + (bestBoost - 1) * SEMANTIC_PHRASE_BOOST_DAMP : 1;
  }

  function isCanonicalRuNeuralSemanticWord(iso, idx, word, ruMorph) {
    if (!iso || !ruMorph || !word || typeof analyzeRuNominalWord !== 'function') return true;
    let mask = iso.ruCanonicalMask;
    if (!mask) {
      mask = new Int8Array(iso.count);
      iso.ruCanonicalMask = mask;
    }
    const cached = mask[idx];
    if (cached !== 0) return cached === 1;

    const analyses = analyzeRuNominalWord(word, word, ruMorph);
    if (!analyses || analyses.length === 0) {
      mask[idx] = 1;
      return true;
    }
    let hasKnownLemma = false;
    for (let i = 0; i < analyses.length; i += 1) {
      const an = analyses[i];
      if (an.pos === 'noun' && an.lemmaIdx >= 0) {
        hasKnownLemma = true;
        if (ruMorph.nounLemmas[an.lemmaIdx] === word) {
          mask[idx] = 1;
          return true;
        }
      } else if (an.pos === 'adj' && an.lemmaIdx >= 0) {
        hasKnownLemma = true;
        if (ruMorph.adjLemmas[an.lemmaIdx] === word) {
          mask[idx] = 1;
          return true;
        }
      }
    }
    mask[idx] = hasKnownLemma ? -1 : 1;
    return !hasKnownLemma;
  }

  function ensureRuCanonicalRows(iso, words, ruMorph) {
    if (iso.canonicalRows && iso.canonicalRowsMorph === ruMorph) {
      return iso.canonicalRows;
    }
    const start = iso.start;
    const count = iso.count;
    const tmp = [];
    for (let idx = 0; idx < count; idx += 1) {
      const w = words[start + idx];
      if (!w || w.length < 3) continue;
      if (isCanonicalRuNeuralSemanticWord(iso, idx, w, ruMorph)) {
        tmp.push(start + idx);
      }
    }
    const out = new Int32Array(tmp.length);
    for (let i = 0; i < tmp.length; i += 1) out[i] = tmp[i];
    iso.canonicalRows = out;
    iso.canonicalRowsMorph = ruMorph;
    return out;
  }

  function findSemanticPrefixCandidates(ctxVec, normPrefix, embeddings, langId, maxResults, ruMorph, isNumeralSlot) {
    if (!ctxVec || !normPrefix || !embeddings || !embeddings.vectors || !embeddings.words) return [];
    if (langId !== 'ru' && langId !== 'en') return [];
    const pLen = normPrefix.length;
    if (pLen !== 1 && pLen !== 2) return [];

    let byPrefix = null;
    if (embeddings.isNeuralView && embeddings.model && typeof neuralBuildPrefixBucketsForLang === 'function') {
      const m = embeddings.model;
      if (langId === 'ru') {
        if (!m.ruByPrefix1) neuralBuildPrefixBucketsForLang(m, 'ru');
        byPrefix = pLen === 1 ? m.ruByPrefix1 : m.ruByPrefix2;
      } else {
        if (!m.enByPrefix1) neuralBuildPrefixBucketsForLang(m, 'en');
        byPrefix = pLen === 1 ? m.enByPrefix1 : m.enByPrefix2;
      }
    } else {
      byPrefix =
        langId === 'ru'
          ? (pLen === 1 ? embeddings.ruByPrefix1 : embeddings.ruByPrefix2)
          : (pLen === 1 ? embeddings.enByPrefix1 : embeddings.enByPrefix2);
    }
    if (!byPrefix || byPrefix.size === 0) return [];

    const cleanPrefix = langId === 'ru' && normPrefix.indexOf('ё') !== -1 ? normPrefix.replace(/ё/g, 'е') : normPrefix;
    const bucket = byPrefix.get(cleanPrefix);
    if (!bucket || bucket.length === 0) return [];

    const dim = embeddings.dim;
    const vecs = embeddings.vectors;
    const words = embeddings.words;
    if (!(dim > 0) || ctxVec.length !== dim) return [];

    const isNeural = Boolean(embeddings.isNeuralView && typeof ensureNeuralSemanticIso === 'function');
    const iso = isNeural ? ensureNeuralSemanticIso(embeddings, langId) : null;
    if (isNeural && !iso) return [];
    let qm = 0;
    if (iso) {
      if (ctxVec._langId === langId && ctxVec._meanDot !== undefined) {
        qm = ctxVec._meanDot;
      } else {
        const mean = iso.mean;
        for (let d = 0; d < dim; d += 1) qm += ctxVec[d] * mean[d];
      }
    }

    let minCos = pLen === 1 ? SEMANTIC_PREFIX1_MIN_COS : SEMANTIC_PREFIX2_MIN_COS;
    if (pLen === 2 && langId === 'ru' && isNumeralSlot) {
      minCos = T9_WEIGHTS.SEMANTIC_PREFIX2_RU_NUMERAL_MIN_COS;
    }
    const maxScan = Math.min(bucket.length, pLen === 1 ? SEMANTIC_PREFIX1_MAX_SCAN : SEMANTIC_PREFIX2_MAX_SCAN);
    const cap = Math.max(1, Math.min(Number(maxResults) || 4, T9_WEIGHTS.PREFIX_SEM_FLOOR_RU_STRONG_SLOT_CAP));
    const lim4 = dim - 3;
    const top = [];

    for (let i = 0; i < maxScan; i += 1) {
      const rowIdx = bucket[i];
      const word = words[rowIdx];
      if (!word || word.length <= pLen) continue;
      const offset = rowIdx * dim;
      if (offset + dim > vecs.length) continue;
      let dot = 0;
      let d = 0;
      for (; d < lim4; d += 4) {
        dot +=
          ctxVec[d] * vecs[offset + d] +
          ctxVec[d + 1] * vecs[offset + d + 1] +
          ctxVec[d + 2] * vecs[offset + d + 2] +
          ctxVec[d + 3] * vecs[offset + d + 3];
      }
      for (; d < dim; d += 1) {
        dot += ctxVec[d] * vecs[offset + d];
      }
      let cosSim;
      if (iso) {
        const idx = rowIdx - iso.start;
        if (idx < 0 || idx >= iso.count) continue;
        cosSim = iso.invCen[idx] * (dot * iso.invRaw[idx] - qm);
      } else {
        cosSim = dot / 127;
      }
      if (!(cosSim >= minCos)) continue;
      if (iso && langId === 'ru' && ruMorph && !isCanonicalRuNeuralSemanticWord(iso, rowIdx - iso.start, word, ruMorph)) {
        continue;
      }

      if (top.length < cap) {
        top.push({ word, cosSim });
        if (top.length === cap) top.sort((a, b) => b.cosSim - a.cosSim);
      } else if (cosSim > top[cap - 1].cosSim) {
        top[cap - 1] = { word, cosSim };
        for (let k = cap - 1; k > 0 && top[k].cosSim > top[k - 1].cosSim; k -= 1) {
          const tmp = top[k - 1];
          top[k - 1] = top[k];
          top[k] = tmp;
        }
      }
    }

    if (top.length > 1 && top.length < cap) {
      top.sort((a, b) => b.cosSim - a.cosSim);
    }
    return top;
  }

  function findSemanticNextWordCandidates(ctxVec, embeddings, langId, maxResults, excludeSet, maxScan, ruMorph, ruTargetSlot) {
    if (!ctxVec || !embeddings || !embeddings.vectors || !embeddings.words) return [];
    if (langId !== 'ru' && langId !== 'en') return [];

    const dim = embeddings.dim;
    const vecs = embeddings.vectors;
    const words = embeddings.words;
    if (!(dim > 0) || ctxVec.length !== dim) return [];

    const isNeural = Boolean(embeddings.isNeuralView && typeof ensureNeuralSemanticIso === 'function');
    const iso = isNeural ? ensureNeuralSemanticIso(embeddings, langId) : null;
    if (isNeural && !iso) return [];

    const start = isNeural
      ? iso.start
      : (langId === 'ru' ? (embeddings.ruStart || 0) : (embeddings.enStart !== undefined ? embeddings.enStart : embeddings.ruCount));
    const langTotal = langId === 'ru' ? embeddings.ruCount : embeddings.enCount;
    if (!(langTotal > 0) || start < 0 || start >= words.length) return [];

    let qm = 0;
    if (iso) {
      if (ctxVec._langId === langId && ctxVec._meanDot !== undefined) {
        qm = ctxVec._meanDot;
      } else {
        const mean = iso.mean;
        for (let d = 0; d < dim; d += 1) qm += ctxVec[d] * mean[d];
      }
    }

    const minCos = SEMANTIC_NEXT_MIN_COS;
    const cap = Math.max(1, Math.min(Number(maxResults) || 6, 36));
    const lim4 = dim - 3;
    const top = [];

    if (iso && langId === 'ru' && ruMorph) {
      const canonicalRows = ensureRuCanonicalRows(iso, words, ruMorph);
      const scanLen = Math.min(canonicalRows.length, Math.max(200, Number(maxScan) || 2500));
      let reqGenderMask = 0;
      if (ruTargetSlot && ruTargetSlot.readings && ruTargetSlot.readings.length > 0 && ruMorph.nounMap && ruMorph.nounMeta) {
        let numUnion = 0;
        let genUnion = 0;
        for (let r = 0; r < ruTargetSlot.readings.length; r += 1) {
          numUnion |= ruTargetSlot.readings[r].numberMask || 0;
          genUnion |= ruTargetSlot.readings[r].genderMask || 0;
        }
        if (numUnion === 1 && genUnion > 0 && genUnion < 7) {
          reqGenderMask = genUnion;
        }
      }
      for (let i = 0; i < scanLen; i += 1) {
        const rowIdx = canonicalRows[i];
        const word = words[rowIdx];
        if (excludeSet && excludeSet.has(word)) continue;
        const offset = rowIdx * dim;
        if (offset + dim > vecs.length) continue;

        let dot = 0;
        let d = 0;
        for (; d < lim4; d += 4) {
          dot +=
            ctxVec[d] * vecs[offset + d] +
            ctxVec[d + 1] * vecs[offset + d + 1] +
            ctxVec[d + 2] * vecs[offset + d + 2] +
            ctxVec[d + 3] * vecs[offset + d + 3];
        }
        for (; d < dim; d += 1) {
          dot += ctxVec[d] * vecs[offset + d];
        }
        const rel = rowIdx - start;
        const cosSim = iso.invCen[rel] * (dot * iso.invRaw[rel] - qm);
        if (!(cosSim >= minCos)) continue;
        if (reqGenderMask !== 0) {
          const nIdx = ruMorph.nounMap.get(word);
          if (nIdx === undefined || ((ruMorph.nounMeta[nIdx] & 7) & reqGenderMask) === 0) continue;
        }

        if (top.length < cap) {
          top.push({ word, cosSim, rowIdx: i });
          if (top.length === cap) top.sort((a, b) => b.cosSim - a.cosSim);
        } else if (cosSim > top[cap - 1].cosSim) {
          top[cap - 1] = { word, cosSim, rowIdx: i };
          for (let k = cap - 1; k > 0 && top[k].cosSim > top[k - 1].cosSim; k -= 1) {
            const tmp = top[k - 1];
            top[k - 1] = top[k];
            top[k] = tmp;
          }
        }
      }
      if (top.length > 1 && top.length < cap) {
        top.sort((a, b) => b.cosSim - a.cosSim);
      }
      return top;
    }

    const scanCount = Math.min(langTotal, Math.max(200, Math.min(Number(maxScan) || 2500, langTotal)));
    const end = start + scanCount;

    for (let rowIdx = start; rowIdx < end; rowIdx += 1) {
      const word = words[rowIdx];
      if (!word || word.length < 3) continue;
      if (excludeSet && excludeSet.has(word)) continue;

      const offset = rowIdx * dim;
      if (offset + dim > vecs.length) continue;

      let dot = 0;
      let d = 0;
      for (; d < lim4; d += 4) {
        dot +=
          ctxVec[d] * vecs[offset + d] +
          ctxVec[d + 1] * vecs[offset + d + 1] +
          ctxVec[d + 2] * vecs[offset + d + 2] +
          ctxVec[d + 3] * vecs[offset + d + 3];
      }
      for (; d < dim; d += 1) {
        dot += ctxVec[d] * vecs[offset + d];
      }
      const cosSim = iso
        ? iso.invCen[rowIdx - start] * (dot * iso.invRaw[rowIdx - start] - qm)
        : dot / 127;
      if (!(cosSim >= minCos)) continue;

      if (top.length < cap) {
        top.push({ word, cosSim, rowIdx: rowIdx - start });
        if (top.length === cap) top.sort((a, b) => b.cosSim - a.cosSim);
      } else if (cosSim > top[cap - 1].cosSim) {
        top[cap - 1] = { word, cosSim, rowIdx: rowIdx - start };
        for (let k = cap - 1; k > 0 && top[k].cosSim > top[k - 1].cosSim; k -= 1) {
          const tmp = top[k - 1];
          top[k - 1] = top[k];
          top[k] = tmp;
        }
      }
    }

    if (top.length > 1 && top.length < cap) {
      top.sort((a, b) => b.cosSim - a.cosSim);
    }
    return top;
  }
  const RU_CASE_NOM = 1;
  const RU_CASE_GEN = 2;
  const RU_CASE_DAT = 4;
  const RU_CASE_ACC = 8;
  const RU_CASE_INS = 16;
  const RU_CASE_PRE = 32;
  const RU_CASE_ALL = 63;

  const RU_GENDER_M = 1;
  const RU_GENDER_F = 2;
  const RU_GENDER_N = 4;
  const RU_GENDER_ALL = 7;

  const RU_NUM_SG = 1;
  const RU_NUM_PL = 2;
  const RU_NUM_ALL = 3;

  const RU_ANIM_INAN = 1;
  const RU_ANIM_ANIM = 2;
  const RU_ANIM_ALL = 3;

  const RU_MORPH_FLAG_MOTION_ACC = 8;
  const RU_MORPH_FLAG_STATIC_LOC = 16;
  const RU_MORPH_FLAG_INS_PREP = 32;
  const RU_MORPH_FLAG_INF_TRIGGER = 64;
  const RU_MORPH_FLAG_REFL_ONLY = 128;

  const RU_VERB_END_INF = 1;
  const RU_VERB_END_PAST = 2;
  const RU_VERB_END_PRES1 = 4;
  const RU_VERB_END_PRES23 = 8;
  const RU_VERB_END_IMP = 16;

  const RU_SLOT_CASE_BITS = [
    RU_CASE_NOM, RU_CASE_GEN, RU_CASE_DAT, RU_CASE_ACC, RU_CASE_INS, RU_CASE_PRE,
    RU_CASE_NOM, RU_CASE_GEN, RU_CASE_DAT, RU_CASE_ACC, RU_CASE_INS, RU_CASE_PRE
  ];
  const RU_SLOT_NUM_BITS = [
    RU_NUM_SG, RU_NUM_SG, RU_NUM_SG, RU_NUM_SG, RU_NUM_SG, RU_NUM_SG,
    RU_NUM_PL, RU_NUM_PL, RU_NUM_PL, RU_NUM_PL, RU_NUM_PL, RU_NUM_PL
  ];
  const RU_CASE_ORDERED = [
    RU_CASE_NOM, RU_CASE_GEN, RU_CASE_DAT, RU_CASE_ACC, RU_CASE_INS, RU_CASE_PRE
  ];

  function foldRuYo(s) {
    return s && s.indexOf('ё') !== -1 ? s.replace(/ё/g, 'е') : s;
  }

  function decodeMorphUtf8Bytes(bytes) {
    if (!bytes || bytes.length === 0) return '';
    if (typeof TextDecoder === 'function') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    const chunks = [];
    const codes = new Array(2048);
    let codeLen = 0;
    let i = 0;
    const len = bytes.length;
    while (i < len) {
      const b0 = bytes[i++];
      if (b0 < 0x80) {
        codes[codeLen++] = b0;
      } else if ((b0 & 0xe0) === 0xc0 && i < len) {
        const b1 = bytes[i++] & 0x3f;
        codes[codeLen++] = ((b0 & 0x1f) << 6) | b1;
      } else if ((b0 & 0xf0) === 0xe0 && i + 1 < len) {
        const b1 = bytes[i++] & 0x3f;
        const b2 = bytes[i++] & 0x3f;
        codes[codeLen++] = ((b0 & 0x0f) << 12) | (b1 << 6) | b2;
      } else if ((b0 & 0xf8) === 0xf0 && i + 2 < len) {
        const b1 = bytes[i++] & 0x3f;
        const b2 = bytes[i++] & 0x3f;
        const b3 = bytes[i++] & 0x3f;
        let cp = ((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3;
        cp -= 0x10000;
        if (codeLen + 2 > 2048) {
          chunks.push(String.fromCharCode.apply(null, codes.slice(0, codeLen)));
          codeLen = 0;
        }
        codes[codeLen++] = 0xd800 + (cp >> 10);
        codes[codeLen++] = 0xdc00 + (cp & 0x3ff);
      }
      if (codeLen >= 2048) {
        chunks.push(String.fromCharCode.apply(null, codes));
        codeLen = 0;
      }
    }
    if (codeLen > 0) {
      chunks.push(String.fromCharCode.apply(null, codes.slice(0, codeLen)));
    }
    return chunks.join('');
  }

  function parseRuMorphBuffer(rawBuf) {
    if (!rawBuf || typeof rawBuf.byteLength !== 'number') return null;
    const hasBacking = rawBuf.buffer && typeof rawBuf.byteOffset === 'number';
    const ab = hasBacking ? rawBuf.buffer : rawBuf;
    const baseOffset = hasBacking ? rawBuf.byteOffset : 0;
    const byteLength = rawBuf.byteLength;
    const HEADER_SIZE = 32;
    if (byteLength < HEADER_SIZE) return null;

    const dv = new DataView(ab, baseOffset, byteLength);
    // Magic: 'T9RM'
    if (
      dv.getUint8(0) !== 84 ||
      dv.getUint8(1) !== 57 ||
      dv.getUint8(2) !== 82 ||
      dv.getUint8(3) !== 77
    ) {
      return null;
    }

    const version = dv.getUint16(4, true);
    const nounParadigmCount = dv.getUint16(6, true);
    const nounLemmaCount = dv.getInt32(8, true);
    const adjLemmaCount = dv.getInt32(12, true);
    const verbStemCount = dv.getInt32(16, true);
    const exactVerbCount = dv.getInt32(20, true);
    const stringsByteLen = dv.getInt32(24, true);

    if (
      version !== 1 ||
      nounParadigmCount <= 0 ||
      nounLemmaCount < 0 ||
      adjLemmaCount < 0 ||
      verbStemCount < 0 ||
      exactVerbCount < 0 ||
      stringsByteLen < 0
    ) {
      return null;
    }

    const expectedTotal =
      HEADER_SIZE +
      stringsByteLen +
      nounLemmaCount * 4 +
      adjLemmaCount +
      verbStemCount * 3 +
      exactVerbCount * 3;
    if (expectedTotal !== byteLength) {
      return null;
    }

    const stringsText = decodeMorphUtf8Bytes(new Uint8Array(ab, baseOffset + HEADER_SIZE, stringsByteLen));
    const sections = stringsText.split('\x00');
    if (sections.length !== 5) return null;

    const rawParadigms = sections[0] ? sections[0].split('\n') : [];
    const nounLemmas = sections[1] ? sections[1].split('\n') : [];
    const adjLemmas = sections[2] ? sections[2].split('\n') : [];
    const verbStems = sections[3] ? sections[3].split('\n') : [];
    const exactVerbs = sections[4] ? sections[4].split('\n') : [];

    if (
      rawParadigms.length !== nounParadigmCount ||
      nounLemmas.length !== nounLemmaCount ||
      adjLemmas.length !== adjLemmaCount ||
      verbStems.length !== verbStemCount ||
      exactVerbs.length !== exactVerbCount
    ) {
      return null;
    }

    const paradigms = new Array(nounParadigmCount);
    const paradigmLemmaSuffixes = new Array(nounParadigmCount);
    for (let i = 0; i < nounParadigmCount; i += 1) {
      const parts = rawParadigms[i].split(',');
      const forms = new Array(12);
      for (let s = 0; s < 12; s += 1) {
        const v = parts[s];
        forms[s] = v && v !== '-' ? v : (v === '' ? '' : null);
      }
      const loc2 = parts.length > 12 && parts[12] !== '-' ? parts[12] : null;
      paradigms[i] = { forms, loc2 };
      paradigmLemmaSuffixes[i] = forms[0] !== null ? forms[0] : (forms[6] !== null ? forms[6] : '');
    }

    let cursor = baseOffset + HEADER_SIZE + stringsByteLen;
    function readU8Slice(len) {
      const out = new Uint8Array(len);
      if (len > 0) {
        out.set(new Uint8Array(ab, cursor, len));
        cursor += len;
      }
      return out;
    }

    const nounStemDeltas = readU8Slice(nounLemmaCount);
    const nounMeta = readU8Slice(nounLemmaCount);
    const nounParadigmIds = new Uint16Array(nounLemmaCount);
    for (let i = 0; i < nounLemmaCount; i += 1) {
      nounParadigmIds[i] = dv.getUint16(cursor - baseOffset, true);
      cursor += 2;
    }
    const adjFlags = readU8Slice(adjLemmaCount);
    const verbStemGovMask = readU8Slice(verbStemCount);
    const verbStemPrimaryAndFlags = readU8Slice(verbStemCount);
    const verbStemEndingMask = readU8Slice(verbStemCount);
    const exactVerbGovMask = readU8Slice(exactVerbCount);
    const exactVerbPrimaryAndFlags = readU8Slice(exactVerbCount);
    const exactVerbNomAgreement = readU8Slice(exactVerbCount);

    const nounMap = new Map();
    for (let i = 0; i < nounLemmaCount; i += 1) {
      nounMap.set(nounLemmas[i], i);
    }

    const adjMap = new Map();
    for (let i = 0; i < adjLemmaCount; i += 1) {
      adjMap.set(adjLemmas[i], i);
    }

    const verbStemMap = new Map();
    for (let i = 0; i < verbStemCount; i += 1) {
      verbStemMap.set(verbStems[i], i);
    }

    const exactVerbMap = new Map();
    for (let i = 0; i < exactVerbCount; i += 1) {
      exactVerbMap.set(exactVerbs[i], i);
    }

    const revTemp = new Map();
    function addRevSuffix(infSuf, lemSuf) {
      if (infSuf === null || infSuf.length > 5) return;
      let set = revTemp.get(infSuf);
      if (!set) {
        set = new Set();
        revTemp.set(infSuf, set);
      }
      set.add(lemSuf);
    }

    for (let pid = 0; pid < nounParadigmCount; pid += 1) {
      const p = paradigms[pid];
      const lemSuf = paradigmLemmaSuffixes[pid];
      if (lemSuf === null || lemSuf.length > 6) continue;
      for (let s = 0; s < 12; s += 1) {
        addRevSuffix(p.forms[s], lemSuf);
      }
      if (p.loc2 !== null) {
        addRevSuffix(p.loc2, lemSuf);
      }
    }

    const reverseSuffixMap = new Map();
    for (const [k, set] of revTemp.entries()) {
      reverseSuffixMap.set(k, Array.from(set));
    }

    const suppletiveFormMap = new Map();
    const suppletiveLemmasSet = new Set();
    for (let i = 0; i < nounLemmaCount; i += 1) {
      const lem = nounLemmas[i];
      if (nounStemDeltas[i] === lem.length) {
        suppletiveLemmasSet.add(lem);
        const p = paradigms[nounParadigmIds[i]];
        if (!p) continue;
        for (let s = 0; s < 12; s += 1) {
          const fw = p.forms[s];
          if (!fw) continue;
          let list = suppletiveFormMap.get(fw);
          if (!list) {
            list = [];
            suppletiveFormMap.set(fw, list);
          }
          list.push({ idx: i, slot: s, isLoc2: false });
        }
        if (p.loc2) {
          let list = suppletiveFormMap.get(p.loc2);
          if (!list) {
            list = [];
            suppletiveFormMap.set(p.loc2, list);
          }
          list.push({ idx: i, slot: 5, isLoc2: true });
        }
      }
    }

    return {
      version,
      nounParadigmCount,
      nounLemmaCount,
      adjLemmaCount,
      verbStemCount,
      exactVerbCount,
      paradigms,
      nounLemmas,
      nounMap,
      nounStemDeltas,
      nounMeta,
      nounParadigmIds,
      adjMap,
      adjFlags,
      verbStemMap,
      verbStemGovMask,
      verbStemPrimaryAndFlags,
      verbStemEndingMask,
      exactVerbMap,
      exactVerbGovMask,
      exactVerbPrimaryAndFlags,
      exactVerbNomAgreement,
      reverseSuffixMap,
      suppletiveFormMap,
      suppletiveLemmasSet,
      _analysisCache: new Map(),
      _slotCache: new Map(),
      _semRowCache: new Map()
    };
  }

  const RU_MORPH_PREPS = Object.freeze({
    без: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    для: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    до: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    из: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    изо: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    от: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    ото: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    после: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    около: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    кроме: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    вместо: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    насчет: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    ради: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    среди: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    вокруг: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    мимо: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    против: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    у: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    ввиду: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    вследствие: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    вдоль: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    возле: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    внутри: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    вне: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    напротив: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    поверх: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    посреди: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    сверх: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    путем: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    посредством: { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    'из-за': { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    'из-под': { caseMask: RU_CASE_GEN, primaryCase: RU_CASE_GEN, kind: 'strict' },
    к: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    ко: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    благодаря: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    вопреки: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    согласно: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    навстречу: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    подобно: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    наперекор: { caseMask: RU_CASE_DAT, primaryCase: RU_CASE_DAT, kind: 'strict' },
    по: { caseMask: RU_CASE_DAT | RU_CASE_PRE, primaryCase: RU_CASE_DAT, kind: 'strict' },
    о: { caseMask: RU_CASE_PRE, primaryCase: RU_CASE_PRE, kind: 'strict' },
    об: { caseMask: RU_CASE_PRE, primaryCase: RU_CASE_PRE, kind: 'strict' },
    обо: { caseMask: RU_CASE_PRE, primaryCase: RU_CASE_PRE, kind: 'strict' },
    при: { caseMask: RU_CASE_PRE, primaryCase: RU_CASE_PRE, kind: 'strict' },
    с: { caseMask: RU_CASE_INS | RU_CASE_GEN, primaryCase: RU_CASE_INS, kind: 'strict' },
    со: { caseMask: RU_CASE_INS | RU_CASE_GEN, primaryCase: RU_CASE_INS, kind: 'strict' },
    над: { caseMask: RU_CASE_INS, primaryCase: RU_CASE_INS, kind: 'strict' },
    надо: { caseMask: RU_CASE_INS, primaryCase: RU_CASE_INS, kind: 'strict' },
    перед: { caseMask: RU_CASE_INS, primaryCase: RU_CASE_INS, kind: 'strict' },
    передо: { caseMask: RU_CASE_INS, primaryCase: RU_CASE_INS, kind: 'strict' },
    между: { caseMask: RU_CASE_INS, primaryCase: RU_CASE_INS, kind: 'strict' },
    про: { caseMask: RU_CASE_ACC, primaryCase: RU_CASE_ACC, kind: 'strict' },
    через: { caseMask: RU_CASE_ACC, primaryCase: RU_CASE_ACC, kind: 'strict' },
    сквозь: { caseMask: RU_CASE_ACC, primaryCase: RU_CASE_ACC, kind: 'strict' },
    в: { caseMask: RU_CASE_PRE | RU_CASE_ACC, primaryCase: RU_CASE_PRE, kind: 'loc_acc' },
    во: { caseMask: RU_CASE_PRE | RU_CASE_ACC, primaryCase: RU_CASE_PRE, kind: 'loc_acc' },
    на: { caseMask: RU_CASE_PRE | RU_CASE_ACC, primaryCase: RU_CASE_PRE, kind: 'loc_acc' },
    за: { caseMask: RU_CASE_ACC | RU_CASE_INS, primaryCase: RU_CASE_ACC, kind: 'ins_acc' },
    под: { caseMask: RU_CASE_ACC | RU_CASE_INS, primaryCase: RU_CASE_INS, kind: 'ins_acc' },
    подо: { caseMask: RU_CASE_ACC | RU_CASE_INS, primaryCase: RU_CASE_INS, kind: 'ins_acc' }
  });

  function mkReading(caseMask, genderMask, numberMask, animMask) {
    return {
      caseMask,
      genderMask: genderMask || RU_GENDER_ALL,
      numberMask: numberMask || RU_NUM_ALL,
      animMask: animMask || RU_ANIM_ALL
    };
  }

  const RU_MORPH_DETERMINERS = Object.create(null);
  (function initRuMorphDeterminers() {
    function addDet(word, readings, weakStandalone) {
      RU_MORPH_DETERMINERS[word] = { readings, weakStandalone: Boolean(weakStandalone) };
    }

    // Личные/притяжательные/указательные (единый шаблон твёрдого и мягкого местоименного склонения)
    const hardPronBases = [
      ['этот', 'эта', 'это', 'эти', 'этого', 'этой', 'это', 'эту', 'этим', 'этом', 'этих', 'этими'],
      ['тот', 'та', 'то', 'те', 'того', 'той', 'то', 'ту', 'тем', 'том', 'тех', 'теми'],
      ['один', 'одна', 'одно', 'одни', 'одного', 'одной', 'одно', 'одну', 'одним', 'одном', 'одних', 'одними'],
      ['сам', 'сама', 'само', 'сами', 'самого', 'самой', 'само', 'саму', 'самим', 'самом', 'самих', 'самими']
    ];
    for (let i = 0; i < hardPronBases.length; i += 1) {
      const b = hardPronBases[i];
      addDet(b[0], [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)], b[0] === 'тот');
      addDet(b[1], [mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(b[2], [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], b[2] === 'это' || b[2] === 'то');
      addDet(b[3], [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_INAN)], false);
      addDet(b[4], [
        mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
      ], false);
      addDet(b[5], [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(b[7], [mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(b[8], [
        mkReading(RU_CASE_INS, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)
      ], false);
      addDet(b[9], [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(b[10], [
        mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
      ], false);
      addDet(b[11], [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], false);
    }

    // Дательный ед.ч. эт-ому/т-ому/одн-ому/сам-ому
    for (const s of ['этому', 'тому', 'одному', 'самому']) {
      addDet(s, [mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
    }

    // весь / вся / всё / все
    addDet('весь', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)], false);
    addDet('вся', [mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
    addDet('всё', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], true);
    addDet('все', [
      mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_INAN),
      mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)
    ], true);
    addDet('всего', [
      mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
      mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
    ], false);
    addDet('всему', [mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
    addDet('всей', [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
    addDet('всю', [mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
    addDet('всем', [
      mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
      mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)
    ], false);
    addDet('всём', [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
    addDet('всех', [
      mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
      mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
    ], false);
    addDet('всеми', [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], false);

    // мой / твой / свой / кой / никой
    for (const stem of ['мо', 'тво', 'сво', 'ко', 'нико']) {
      addDet(stem + 'й', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)], false);
      addDet(stem + 'я', [mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ё', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'е', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'и', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_INAN)], false);
      addDet(stem + 'его', [
        mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
      ], false);
      addDet(stem + 'ему', [mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ей', [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ю', [mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'им', [
        mkReading(RU_CASE_INS, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)
      ], false);
      addDet(stem + 'ём', [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ем', [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'их', [
        mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
      ], false);
      addDet(stem + 'ими', [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], false);
    }

    // некий / некая / некое / некие (допустимы краткие и полные косвенные формы)
    addDet('некий', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)], false);
    addDet('некая', [mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
    addDet('некое', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
    addDet('некие', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_INAN)], false);
    for (const w of ['некого', 'некоего']) {
      addDet(w, [
        mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
      ], false);
    }
    addDet('некоему', [mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
    for (const w of ['неким', 'некоим']) {
      addDet(w, [
        mkReading(RU_CASE_INS, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)
      ], false);
    }
    for (const w of ['неком', 'некоем']) {
      addDet(w, [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
    }
    addDet('некую', [mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
    for (const w of ['некой', 'некоей']) {
      addDet(w, [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
    }
    for (const w of ['неких', 'некоих']) {
      addDet(w, [
        mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
      ], false);
    }
    for (const w of ['некими', 'некоими']) {
      addDet(w, [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], false);
    }

    // наш / ваш
    for (const stem of ['наш', 'ваш']) {
      addDet(stem, [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)], false);
      addDet(stem + 'а', [mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'е', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'и', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_INAN)], false);
      addDet(stem + 'его', [
        mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
      ], false);
      addDet(stem + 'ему', [mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ей', [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'у', [mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'им', [
        mkReading(RU_CASE_INS, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)
      ], false);
      addDet(stem + 'ем', [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'их', [
        mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
      ], false);
      addDet(stem + 'ими', [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], false);
    }

    // Какой/такой/который/каждый/любой/другой/всякий/некоторый/иной
    const adjLikeProns = [
      ['как', true], ['так', true], ['котор', false], ['кажд', false], ['люб', true],
      ['друг', true], ['всяк', false], ['некотор', false], ['ин', true]
    ];
    for (let i = 0; i < adjLikeProns.length; i += 1) {
      const stem = adjLikeProns[i][0];
      const isOx = adjLikeProns[i][1];
      const isSoftK = stem === 'всяк';
      const mascEnd = isOx ? 'ой' : (isSoftK ? 'ий' : 'ый');
      addDet(
        stem + mascEnd,
        isOx
          ? [
              mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN),
              mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)
            ]
          : [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)],
        false
      );
      if (!isOx) {
        addDet(stem + 'ой', [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      }
      addDet(stem + 'ая', [mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ое', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ую', [mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ого', [
        mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
      ], false);
      addDet(stem + 'ому', [mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      addDet(stem + 'ом', [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false);
      const iChar = (stem === 'как' || stem === 'так' || stem === 'друг' || stem === 'всяк') ? 'и' : 'ы';
      addDet(stem + iChar + 'е', [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_INAN)], false);
      addDet(stem + iChar + 'м', [
        mkReading(RU_CASE_INS, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)
      ], false);
      addDet(stem + iChar + 'х', [
        mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
      ], false);
      addDet(stem + iChar + 'ми', [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], false);
    }
  })();

  const RU_MORPH_NUMERALS = Object.create(null);
  (function initRuMorphNumerals() {
    function addNum(word, readings, preferPl, paucalGender) {
      RU_MORPH_NUMERALS[word] = {
        readings,
        preferPl: Boolean(preferPl),
        paucalGender: paucalGender || 0
      };
    }

    addNum('два', [mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_M | RU_GENDER_N);
    addNum('оба', [mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_M | RU_GENDER_N);
    addNum('полтора', [mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_M | RU_GENDER_N);
    addNum('две', [mkReading(RU_CASE_GEN, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_F);
    addNum('обе', [mkReading(RU_CASE_GEN, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_F);
    addNum('полторы', [mkReading(RU_CASE_GEN, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_F);
    addNum('три', [mkReading(RU_CASE_GEN, RU_GENDER_ALL, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_ALL);
    addNum('четыре', [mkReading(RU_CASE_GEN, RU_GENDER_ALL, RU_NUM_SG, RU_ANIM_ALL)], false, RU_GENDER_ALL);

    const plGenNumerals = [
      'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять',
      'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать',
      'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать', 'двадцать',
      'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто',
      'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'тысяча', 'миллион',
      'несколько', 'сколько', 'столько', 'пара', 'десяток', 'сотня', 'множество',
      'большинство', 'меньшинство', 'куча', 'масса'
    ];
    for (let i = 0; i < plGenNumerals.length; i += 1) {
      addNum(plGenNumerals[i], [mkReading(RU_CASE_GEN, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], true, 0);
    }

    for (const q of ['много', 'мало', 'немного', 'немало', 'достаточно', 'недостаточно', 'полно']) {
      addNum(
        q,
        [
          mkReading(RU_CASE_GEN, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
          mkReading(RU_CASE_GEN, RU_GENDER_ALL, RU_NUM_SG, RU_ANIM_ALL)
        ],
        true,
        0
      );
    }

    for (const ob of ['двух', 'трех', 'четырех', 'пяти', 'шести', 'семи', 'восьми', 'девяти', 'десяти', 'нескольких', 'многих']) {
      addNum(
        ob,
        [
          mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
          mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
        ],
        true,
        0
      );
    }
    for (const ob of ['двум', 'трем', 'четырем', 'многим', 'нескольким']) {
      addNum(ob, [mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], true, 0);
    }
    for (const ob of ['двумя', 'тремя', 'четырьмя', 'пятью', 'многими', 'несколькими']) {
      addNum(ob, [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)], true, 0);
    }
  })();

  function resolveRuNumeralEntry(word) {
    if (!word) return null;
    if (Object.prototype.hasOwnProperty.call(RU_MORPH_NUMERALS, word)) {
      return RU_MORPH_NUMERALS[word];
    }
    if (/^\d+$/.test(word)) {
      const n = Number(word);
      if (n <= 0) return null;
      const mod100 = n % 100;
      const mod10 = n % 10;
      if (mod100 >= 11 && mod100 <= 19) {
        return RU_MORPH_NUMERALS['пять'];
      }
      if (mod10 === 1) return null;
      if (mod10 >= 2 && mod10 <= 4) {
        return {
          readings: [mkReading(RU_CASE_GEN, RU_GENDER_ALL, RU_NUM_SG, RU_ANIM_ALL)],
          preferPl: false,
          paucalGender: RU_GENDER_ALL
        };
      }
      return RU_MORPH_NUMERALS['пять'];
    }
    return null;
  }

  const RU_VERB_ENDINGS_LIST = [
    ['ешься', RU_VERB_END_PRES23, true],
    ['итесь', RU_VERB_END_PRES23 | RU_VERB_END_IMP, true],
    ['етесь', RU_VERB_END_PRES23, true],
    ['йтесь', RU_VERB_END_IMP, true],
    ['ишься', RU_VERB_END_PRES23, true],
    ['емся', RU_VERB_END_PRES23, true],
    ['имся', RU_VERB_END_PRES23, true],
    ['ется', RU_VERB_END_PRES23, true],
    ['ится', RU_VERB_END_PRES23, true],
    ['утся', RU_VERB_END_PRES23, true],
    ['ются', RU_VERB_END_PRES23, true],
    ['атся', RU_VERB_END_PRES23, true],
    ['ятся', RU_VERB_END_PRES23, true],
    ['лась', RU_VERB_END_PAST, true],
    ['лось', RU_VERB_END_PAST, true],
    ['лись', RU_VERB_END_PAST, true],
    ['ться', RU_VERB_END_INF, true],
    ['тись', RU_VERB_END_INF, true],
    ['чься', RU_VERB_END_INF, true],
    ['лся', RU_VERB_END_PAST, true],
    ['юсь', RU_VERB_END_PRES1, true],
    ['усь', RU_VERB_END_PRES1, true],
    ['йся', RU_VERB_END_IMP, true],
    ['ись', RU_VERB_END_IMP, true],
    ['ешь', RU_VERB_END_PRES23, false],
    ['ишь', RU_VERB_END_PRES23, false],
    ['ете', RU_VERB_END_PRES23, false],
    ['ите', RU_VERB_END_PRES23 | RU_VERB_END_IMP, false],
    ['йте', RU_VERB_END_IMP, false],
    ['ать', RU_VERB_END_INF, false],
    ['ять', RU_VERB_END_INF, false],
    ['еть', RU_VERB_END_INF, false],
    ['ить', RU_VERB_END_INF, false],
    ['ыть', RU_VERB_END_INF, false],
    ['уть', RU_VERB_END_INF, false],
    ['оть', RU_VERB_END_INF, false],
    ['ет', RU_VERB_END_PRES23, false],
    ['ит', RU_VERB_END_PRES23, false],
    ['ем', RU_VERB_END_PRES23, false],
    ['им', RU_VERB_END_PRES23, false],
    ['ут', RU_VERB_END_PRES23, false],
    ['ют', RU_VERB_END_PRES23, false],
    ['ат', RU_VERB_END_PRES23, false],
    ['ят', RU_VERB_END_PRES23, false],
    ['ла', RU_VERB_END_PAST, false],
    ['ло', RU_VERB_END_PAST, false],
    ['ли', RU_VERB_END_PAST, false],
    ['ти', RU_VERB_END_INF, false],
    ['чь', RU_VERB_END_INF, false],
    ['л', RU_VERB_END_PAST, false],
    ['у', RU_VERB_END_PRES1, false],
    ['ю', RU_VERB_END_PRES1, false],
    ['й', RU_VERB_END_IMP, false],
    ['и', RU_VERB_END_IMP, false]
  ];

  const RU_UNAMBIGUOUS_VERB_TAIL_RE = /(?:ться|тись|чься|ешься|ишься|ется|ится|утся|ются|атся|ятся|етесь|итесь|емся|имся|лась|лось|лись|лся|ать|ять|еть|ить|ыть|уть|оть|ешь|ишь|ете|уют|юет|ает|яет)$/;

  const RU_VERB_ENDINGS_BY_LAST = Object.create(null);
  (function initVerbEndingsByLast() {
    for (let i = 0; i < RU_VERB_ENDINGS_LIST.length; i += 1) {
      const rule = RU_VERB_ENDINGS_LIST[i];
      const suf = rule[0];
      const last = suf[suf.length - 1];
      if (!RU_VERB_ENDINGS_BY_LAST[last]) RU_VERB_ENDINGS_BY_LAST[last] = [];
      RU_VERB_ENDINGS_BY_LAST[last].push(rule);
    }
  })();

  function decodeVerbRecord(govMask, primAndFlags, nomAgreement) {
    const primIdx = primAndFlags & 7;
    return {
      govMask,
      primaryCase: primIdx > 0 ? (1 << (primIdx - 1)) : 0,
      flags: primAndFlags & 248,
      nomAgreement: nomAgreement || 0
    };
  }

  function lookupRuVerb(foldedLower, ruMorph) {
    if (!foldedLower || !ruMorph) return null;
    const exIdx = ruMorph.exactVerbMap.get(foldedLower);
    if (exIdx !== undefined) {
      return decodeVerbRecord(
        ruMorph.exactVerbGovMask[exIdx],
        ruMorph.exactVerbPrimaryAndFlags[exIdx],
        ruMorph.exactVerbNomAgreement[exIdx]
      );
    }
    if (foldedLower.length < 4) return null;
    if ((ruMorph.nounMap.has(foldedLower) || ruMorph.adjMap.has(foldedLower)) && !RU_UNAMBIGUOUS_VERB_TAIL_RE.test(foldedLower)) {
      return null;
    }

    const bucket = RU_VERB_ENDINGS_BY_LAST[foldedLower[foldedLower.length - 1]];
    if (!bucket) return null;
    for (let i = 0; i < bucket.length; i += 1) {
      const rule = bucket[i];
      const suf = rule[0];
      if (foldedLower.length <= suf.length + 2) continue;
      if (!foldedLower.endsWith(suf)) continue;
      const stem = foldedLower.slice(0, -suf.length);
      const stemKey = rule[2] ? `${stem}~` : stem;
      const vIdx = ruMorph.verbStemMap.get(stemKey);
      if (vIdx !== undefined && (ruMorph.verbStemEndingMask[vIdx] & rule[1]) !== 0) {
        return decodeVerbRecord(
          ruMorph.verbStemGovMask[vIdx],
          ruMorph.verbStemPrimaryAndFlags[vIdx],
          0
        );
      }
    }
    return null;
  }

  const RU_ADJ_SUFFIX_RULES = [
    ['ьего', 'soft_gen_sg'],
    ['ого', 'hard_gen_sg'],
    ['его', 'soft_gen_sg'],
    ['ьему', 'soft_dat_sg'],
    ['ому', 'hard_dat_sg'],
    ['ему', 'soft_dat_sg'],
    ['ьими', 'soft_ins_pl'],
    ['ыми', 'hard_ins_pl'],
    ['ими', 'soft_ins_pl'],
    ['ую', 'hard_acc_f'],
    ['юю', 'soft_acc_f'],
    ['ьим', 'soft_ym'],
    ['ым', 'hard_ym'],
    ['им', 'soft_ym'],
    ['ьем', 'soft_pre_sg'],
    ['ом', 'hard_pre_sg'],
    ['ем', 'soft_pre_sg'],
    ['ьей', 'soft_oj'],
    ['ой', 'hard_oj'],
    ['ей', 'soft_oj'],
    ['ья', 'soft_nom_f'],
    ['ая', 'hard_nom_f'],
    ['яя', 'soft_nom_f'],
    ['ье', 'soft_nom_n'],
    ['ое', 'hard_nom_n'],
    ['ее', 'soft_nom_n'],
    ['ьи', 'soft_nom_pl'],
    ['ые', 'hard_nom_pl'],
    ['ие', 'soft_nom_pl'],
    ['ьих', 'soft_gen_pl'],
    ['ых', 'hard_gen_pl'],
    ['их', 'soft_gen_pl'],
    ['ью', 'soft_acc_f'],
    ['ый', 'hard_nom_m'],
    ['ий', 'soft_nom_m']
  ];

  const RU_ADJ_RULES_BY_TAIL2 = Object.create(null);
  (function initAdjRulesByTail2() {
    for (let i = 0; i < RU_ADJ_SUFFIX_RULES.length; i += 1) {
      const rule = RU_ADJ_SUFFIX_RULES[i];
      const suf = rule[0];
      const t2 = suf.slice(-2);
      if (!RU_ADJ_RULES_BY_TAIL2[t2]) RU_ADJ_RULES_BY_TAIL2[t2] = [];
      RU_ADJ_RULES_BY_TAIL2[t2].push(rule);
    }
  })();

  const RU_ADJ_FALLBACK_PARTICIPLE_RE = /(?:енного|енную|енной|енному|енным|енных|енная|енное|енные|ующего|ующую|ующей|ующему|ающего|ающую|ающей|ающему|ящего|ящую|ящей|ящему)$/;

  const RU_NON_NOMINAL_FUNC_WORDS = new Set([
    'как', 'так', 'там', 'тут', 'здесь', 'тогда', 'всегда', 'никогда', 'уже', 'еще', 'ещё',
    'тоже', 'также', 'просто', 'прямо', 'очень', 'даже', 'если', 'что', 'чтобы', 'когда',
    'где', 'куда', 'откуда', 'почему', 'зачем', 'потому', 'поэтому', 'или', 'либо', 'но',
    'однако', 'да', 'нет', 'не', 'ни', 'бы', 'же', 'ли', 'вот', 'вон', 'кажется', 'вроде',
    'почти', 'совсем', 'вдруг', 'опять', 'снова', 'потом', 'затем', 'теперь', 'сейчас',
    'пока', 'хорошо', 'плохо', 'отлично', 'аккуратно', 'быстро', 'долго', 'домой', 'срочно',
    'обычно', 'точно', 'наверно', 'наверное', 'конечно', 'каково',
    'почему-то', 'куда-то', 'когда-то', 'где-то',
    'как-то', 'какой-то', 'какая-то', 'какое-то', 'какие-то', 'все-таки', 'всё-таки'
  ]);

  const RU_PREP_ALLOWED_FUNC_WORDS = new Set(['что', 'потом', 'завтра', 'вчера', 'сегодня', 'сейчас']);

  const RU_PERSONAL_OBLIQUE_PRONOUNS = new Set([
    'меня', 'тебя', 'его', 'ее', 'её', 'их', 'мне', 'тебе', 'ему', 'ей', 'им',
    'мной', 'мною', 'тобой', 'тобою', 'собой', 'собою', 'нами', 'вами', 'ними',
    'чем', 'чём', 'кем', 'кому', 'кого', 'чего'
  ]);

  const RU_TRUE_LOC2_LEMMAS = new Set([
    'лес', 'пол', 'год', 'берег', 'угол', 'шкаф', 'снег', 'аэропорт', 'сад', 'край',
    'нос', 'бок', 'глаз', 'рот', 'мост', 'лед', 'бой', 'строй', 'дым', 'плен', 'борт',
    'ход', 'вид', 'ветер', 'порт', 'ряд', 'пруд', 'круг', 'долг', 'жар', 'пот', 'тыл',
    'рай', 'ад', 'быт', 'лоб', 'мозг', 'жир', 'мех', 'клей', 'отпуск', 'крым', 'дон', 'луг', 'час'
  ]);

  function buildAdjReadingsFromKind(kind, isOxAdj) {
    switch (kind) {
      case 'hard_gen_sg':
      case 'soft_gen_sg':
        return [
          mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
          mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
        ];
      case 'hard_dat_sg':
      case 'soft_dat_sg':
        return [mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)];
      case 'hard_acc_f':
      case 'soft_acc_f':
        return [mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)];
      case 'hard_ym':
      case 'soft_ym':
        return [
          mkReading(RU_CASE_INS, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
          mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)
        ];
      case 'hard_pre_sg':
      case 'soft_pre_sg':
        return [mkReading(RU_CASE_PRE, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)];
      case 'hard_oj':
        if (isOxAdj) {
          return [
            mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN),
            mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)
          ];
        }
        return [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)];
      case 'soft_oj':
        return [mkReading(RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)];
      case 'hard_nom_f':
      case 'soft_nom_f':
        return [mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)];
      case 'hard_nom_n':
      case 'soft_nom_n':
        return [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)];
      case 'hard_nom_m':
      case 'soft_nom_m':
        return [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)];
      case 'hard_nom_pl':
      case 'soft_nom_pl':
        return [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_INAN)];
      case 'hard_gen_pl':
      case 'soft_gen_pl':
        return [
          mkReading(RU_CASE_GEN | RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL),
          mkReading(RU_CASE_ACC, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ANIM)
        ];
      case 'hard_ins_pl':
      case 'soft_ins_pl':
        return [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)];
      default:
        return null;
    }
  }

  function isRuPossNonStdLemma(lemma) {
    return (
      lemma.endsWith('ов') ||
      lemma.endsWith('ев') ||
      lemma.endsWith('ин') ||
      lemma.endsWith('ын') ||
      lemma.endsWith('ень')
    );
  }

  function buildRuPossReadings(kind) {
    if (kind === 'poss_a') {
      return [
        mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_ANIM)
      ];
    }
    if (kind === 'poss_u') {
      return [
        mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL),
        mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)
      ];
    }
    return buildAdjReadingsFromKind(kind, false);
  }

  function lookupRuPossessiveReadings(foldedLower, ruMorph) {
    const directIdx = ruMorph.adjMap.get(foldedLower);
    if (
      directIdx !== undefined &&
      isRuPossNonStdLemma(foldedLower) &&
      !foldedLower.endsWith('ый') &&
      !foldedLower.endsWith('ий') &&
      !foldedLower.endsWith('ой')
    ) {
      return {
        lemma: foldedLower,
        readings: buildAdjReadingsFromKind('hard_nom_m', false),
        weakStandalone: false,
        isPluralAdj: false,
        source: 'adj'
      };
    }
    if (directIdx !== undefined) return null;
    const ovRules = [
      ['ыми', 'soft_ins_pl'],
      ['ого', 'hard_gen_sg'],
      ['ому', 'hard_dat_sg'],
      ['ых', 'hard_gen_pl'],
      ['ым', 'hard_ym'],
      ['ом', 'hard_pre_sg'],
      ['ой', 'soft_oj'],
      ['у', 'poss_u'],
      ['а', 'poss_a'],
      ['о', 'hard_nom_n'],
      ['ы', 'hard_nom_pl']
    ];
    for (let i = 0; i < ovRules.length; i += 1) {
      const suf = ovRules[i][0];
      if (!foldedLower.endsWith(suf)) continue;
      const cand = foldedLower.slice(0, -suf.length);
      if (cand.length < 3 || !isRuPossNonStdLemma(cand) || cand.endsWith('ень')) continue;
      if (!ruMorph.adjMap.has(cand)) continue;
      const kind = ovRules[i][1];
      const readings = buildRuPossReadings(kind);
      if (!readings) continue;
      return {
        lemma: cand,
        readings,
        weakStandalone: false,
        isPluralAdj: suf === 'ы' || suf === 'ых',
        source: 'adj'
      };
    }
    const enRules = [
      ['ними', 'soft_ins_pl'],
      ['них', 'soft_gen_pl'],
      ['ним', 'soft_ym'],
      ['нем', 'soft_pre_sg'],
      ['ней', 'soft_oj'],
      ['ню', 'poss_u'],
      ['ня', 'poss_a'],
      ['не', 'hard_nom_n'],
      ['ни', 'hard_nom_pl']
    ];
    for (let i = 0; i < enRules.length; i += 1) {
      const suf = enRules[i][0];
      if (!foldedLower.endsWith(suf)) continue;
      const cand = foldedLower.slice(0, -suf.length) + 'ень';
      if (cand.length < 5 || !ruMorph.adjMap.has(cand)) continue;
      const kind = enRules[i][1];
      const readings = buildRuPossReadings(kind);
      if (!readings) continue;
      return {
        lemma: cand,
        readings,
        weakStandalone: false,
        isPluralAdj: suf === 'ни' || suf === 'них',
        source: 'adj'
      };
    }
    return null;
  }

  function lookupRuModifierReadings(rawLower, foldedLower, ruMorph) {
    const det = RU_MORPH_DETERMINERS[rawLower] || RU_MORPH_DETERMINERS[foldedLower];
    if (det) {
      return {
        readings: det.readings,
        weakStandalone: det.weakStandalone,
        isPluralAdj: det.readings.length === 1 && det.readings[0].numberMask === RU_NUM_PL,
        source: 'det'
      };
    }
    if (!ruMorph || foldedLower.length < 4) return null;
    const poss = lookupRuPossessiveReadings(foldedLower, ruMorph);
    if (poss) return poss;

    const rules = RU_ADJ_RULES_BY_TAIL2[foldedLower.slice(-2)];
    if (!rules) return null;

    for (let i = 0; i < rules.length; i += 1) {
      const suf = rules[i][0];
      const kind = rules[i][1];
      if (foldedLower.length <= suf.length + 1) continue;
      if (!foldedLower.endsWith(suf)) continue;
      if (kind === 'hard_oj') {
        const exactIdx = ruMorph.adjMap.get(foldedLower);
        if (exactIdx !== undefined) {
          const isOxAdj = (ruMorph.adjFlags[exactIdx] & 1) !== 0 || foldedLower.endsWith('ой');
          const readings = buildAdjReadingsFromKind(kind, isOxAdj);
          if (readings) {
            return { lemma: foldedLower, readings, weakStandalone: false, isPluralAdj: false, source: 'adj' };
          }
        }
      }
      const stem = foldedLower.slice(0, -suf.length);
      const isSoft = kind.startsWith('soft_');
      const candidates = isSoft
        ? [stem + 'ий', stem + 'ый', stem + 'ой']
        : [stem + 'ый', stem + 'ой', stem + 'ий'];
      for (let c = 0; c < candidates.length; c += 1) {
        const aIdx = ruMorph.adjMap.get(candidates[c]);
        if (aIdx !== undefined) {
          const isOxAdj = (ruMorph.adjFlags[aIdx] & 1) !== 0;
          const readings = buildAdjReadingsFromKind(kind, isOxAdj);
          if (readings) {
            const isPluralAdj =
              kind === 'hard_nom_pl' ||
              kind === 'soft_nom_pl' ||
              kind === 'hard_gen_pl' ||
              kind === 'soft_gen_pl';
            return { lemma: candidates[c], readings, weakStandalone: false, isPluralAdj, source: 'adj' };
          }
        }
      }
      if (foldedLower.length >= 8 && RU_ADJ_FALLBACK_PARTICIPLE_RE.test(foldedLower)) {
        const readings = buildAdjReadingsFromKind(kind, false);
        if (readings) {
          return {
            readings,
            weakStandalone: false,
            isPluralAdj: kind.endsWith('_pl'),
            source: 'adj'
          };
        }
      }
    }
    return null;
  }

  function analyzeRuNominalWord(rawLower, foldedLower, ruMorph) {
    if (!foldedLower || !ruMorph) return null;
    const cacheKey = rawLower && rawLower !== foldedLower ? rawLower : foldedLower;
    const cache = ruMorph._analysisCache;
    if (cache) {
      const cached = cache.get(cacheKey);
      if (cached !== undefined) return cached;
    }
    if (RU_NON_NOMINAL_FUNC_WORDS.has(foldedLower) || Object.prototype.hasOwnProperty.call(RU_MORPH_PREPS, foldedLower)) {
      if (cache) {
        if (cache.size >= 4096) cache.clear();
        cache.set(cacheKey, null);
      }
      return null;
    }
    const out = [];

    const supList = ruMorph.suppletiveFormMap.get(foldedLower);
    if (supList) {
      for (let i = 0; i < supList.length; i += 1) {
        const item = supList[i];
        const meta = ruMorph.nounMeta[item.idx];
        const s = item.slot;
        const num = RU_SLOT_NUM_BITS[s];
        const gMask = num === RU_NUM_PL ? RU_GENDER_ALL : (meta & 7);
        const animBit = (meta & 8) ? RU_ANIM_ANIM : RU_ANIM_INAN;
        out.push({
          caseMask: RU_SLOT_CASE_BITS[s],
          genderMask: gMask,
          numberMask: num,
          animMask: animBit,
          isLoc2: item.isLoc2,
          lemmaIdx: item.idx,
          pos: 'noun'
        });
      }
    }

    const maxSuf = Math.min(5, foldedLower.length - 1);
    for (let sufLen = 0; sufLen <= maxSuf; sufLen += 1) {
      const infSuf = sufLen === 0 ? '' : foldedLower.slice(-sufLen);
      const stem = sufLen === 0 ? foldedLower : foldedLower.slice(0, -sufLen);
      const lemSufs = ruMorph.reverseSuffixMap.get(infSuf);
      if (!lemSufs) continue;

      for (let k = 0; k < lemSufs.length; k += 1) {
        const candLemma = stem + lemSufs[k];
        const nIdx = ruMorph.nounMap.get(candLemma);
        if (nIdx === undefined) continue;
        if (candLemma.length - ruMorph.nounStemDeltas[nIdx] !== stem.length) continue;

        const p = ruMorph.paradigms[ruMorph.nounParadigmIds[nIdx]];
        if (!p) continue;
        const meta = ruMorph.nounMeta[nIdx];
        const animBit = (meta & 8) ? RU_ANIM_ANIM : RU_ANIM_INAN;
        const baseGender = meta & 7;

        for (let s = 0; s < 12; s += 1) {
          if (p.forms[s] === infSuf) {
            const num = RU_SLOT_NUM_BITS[s];
            out.push({
              caseMask: RU_SLOT_CASE_BITS[s],
              genderMask: num === RU_NUM_PL ? RU_GENDER_ALL : baseGender,
              numberMask: num,
              animMask: animBit,
              isLoc2: false,
              lemmaIdx: nIdx,
              pos: 'noun'
            });
          }
        }
        if (p.loc2 !== null && p.loc2 === infSuf) {
          out.push({
            caseMask: RU_CASE_PRE,
            genderMask: baseGender,
            numberMask: RU_NUM_SG,
            animMask: animBit,
            isLoc2: true,
            lemmaIdx: nIdx,
            pos: 'noun'
          });
        }
      }
    }

    const mod = lookupRuModifierReadings(rawLower || foldedLower, foldedLower, ruMorph);
    if (mod && mod.readings) {
      for (let i = 0; i < mod.readings.length; i += 1) {
        const r = mod.readings[i];
        out.push({
          caseMask: r.caseMask,
          genderMask: r.genderMask,
          numberMask: r.numberMask,
          animMask: r.animMask,
          isLoc2: false,
          lemmaIdx: -1,
          pos: 'adj'
        });
      }
    }

    const res = out.length > 0 ? out : null;
    if (cache) {
      if (cache.size >= 4096) cache.clear();
      cache.set(cacheKey, res);
    }
    return res;
  }

  function intersectReadingLists(listA, listB) {
    const out = [];
    for (let i = 0; i < listA.length; i += 1) {
      const a = listA[i];
      for (let j = 0; j < listB.length; j += 1) {
        const b = listB[j];
        const c = a.caseMask & b.caseMask;
        const n = a.numberMask & b.numberMask;
        if (!c || !n) continue;
        const g = a.genderMask & b.genderMask;
        const am = a.animMask & b.animMask;
        if (g && am) {
          out.push({ caseMask: c, genderMask: g, numberMask: n, animMask: am });
        }
      }
    }
    return out;
  }

  function summarizeReadings(readings, primaryCaseHint, extra) {
    let caseMask = 0;
    let genderMask = 0;
    let numberMask = 0;
    let animacyHint = 0;
    for (let i = 0; i < readings.length; i += 1) {
      const r = readings[i];
      caseMask |= r.caseMask;
      genderMask |= r.genderMask;
      numberMask |= r.numberMask;
      animacyHint |= r.animMask;
    }
    let primaryCase = primaryCaseHint && (caseMask & primaryCaseHint) ? primaryCaseHint : 0;
    if (!primaryCase) {
      for (let i = 0; i < RU_CASE_ORDERED.length; i += 1) {
        if (caseMask & RU_CASE_ORDERED[i]) {
          primaryCase = RU_CASE_ORDERED[i];
          break;
        }
      }
    }
    return {
      caseMask,
      primaryCase,
      genderMask,
      numberMask,
      animacyHint,
      readings,
      isInfinitive: Boolean(extra && extra.isInfinitive),
      blocksVerb: Boolean(extra && extra.blocksVerb),
      preferPl: Boolean(extra && extra.preferPl),
      useLoc2: Boolean(extra && extra.useLoc2),
      prevIsAdj: Boolean(extra && extra.prevIsAdj),
      expectsNominal: Boolean(extra && extra.expectsNominal),
      strength: (extra && extra.strength) || 'medium',
      source: (extra && extra.source) || 'morph'
    };
  }

  function buildPrepositionSlot(prepInfo, prev2Verb) {
    let caseMask = prepInfo.caseMask;
    let primaryCase = prepInfo.primaryCase;
    let useLoc2 = false;

    if (prepInfo.kind === 'loc_acc') {
      useLoc2 = true;
      if (prev2Verb) {
        const isMot = (prev2Verb.flags & RU_MORPH_FLAG_MOTION_ACC) !== 0;
        const isStat = (prev2Verb.flags & RU_MORPH_FLAG_STATIC_LOC) !== 0;
        if (isMot && !isStat) {
          caseMask = RU_CASE_ACC;
          primaryCase = RU_CASE_ACC;
          useLoc2 = false;
        } else if (isStat && !isMot) {
          caseMask = RU_CASE_PRE;
          primaryCase = RU_CASE_PRE;
          useLoc2 = true;
        }
      }
    } else if (prepInfo.kind === 'ins_acc' && prev2Verb) {
      const isIns = (prev2Verb.flags & RU_MORPH_FLAG_INS_PREP) !== 0;
      const isMot = (prev2Verb.flags & RU_MORPH_FLAG_MOTION_ACC) !== 0;
      if (isIns && !isMot) {
        caseMask = RU_CASE_INS;
        primaryCase = RU_CASE_INS;
      } else if (isMot && !isIns) {
        caseMask = RU_CASE_ACC;
        primaryCase = RU_CASE_ACC;
      }
    }

    return {
      readings: [mkReading(caseMask, RU_GENDER_ALL, RU_NUM_ALL, RU_ANIM_ALL)],
      primaryCase,
      useLoc2,
      blocksVerb: true
    };
  }

  function buildVerbSlot(verbInfo) {
    const readings = [];
    if (verbInfo.nomAgreement) {
      const g = verbInfo.nomAgreement & 7;
      const n = (verbInfo.nomAgreement >> 3) & 3;
      readings.push(mkReading(RU_CASE_NOM, g || RU_GENDER_ALL, n || RU_NUM_ALL, RU_ANIM_ALL));
    }
    const obliqueGov = verbInfo.govMask & ~RU_CASE_NOM;
    if (obliqueGov) {
      readings.push(mkReading(obliqueGov, RU_GENDER_ALL, RU_NUM_ALL, RU_ANIM_ALL));
    }
    return {
      readings,
      primaryCase: verbInfo.primaryCase,
      isInfinitive: (verbInfo.flags & RU_MORPH_FLAG_INF_TRIGGER) !== 0
    };
  }

  const RU_SKIP_INTENSIFIERS = new Set([
    'очень', 'весьма', 'крайне', 'слишком', 'довольно', 'абсолютно', 'совершенно', 'почти',
    'прямо', 'просто', 'только', 'максимально', 'действительно', 'реально', 'совсем',
    'невероятно', 'исключительно', 'по-настоящему', 'настолько', 'достаточно'
  ]);

  const RU_REL_KOTORYJ_FORMS = Object.freeze({
    который: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG, isBase: true },
    которая: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG, isBase: true },
    которое: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG, isBase: true },
    которые: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL, isBase: true },
    которого: { genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG },
    которому: { genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG },
    котором: { genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG },
    которой: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    которую: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    которою: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    которых: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    которыми: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    которым: { genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG, alsoPl: true }
  });

  const RU_POST_COMMA_CONJUNCTIONS = new Set([
    'что', 'чтобы', 'но', 'если', 'потому', 'хотя', 'когда', 'где', 'так', 'как',
    'ведь', 'поскольку', 'поэтому', 'зато', 'однако', 'либо', 'или'
  ]);

  function inferRuRelClauseSlot(rawClause, ruMorph) {
    const clauseFolded = foldRuYo(rawClause);
    if (clauseFolded.length < 2 || !/^[а-я]+$/.test(clauseFolded) || RU_NON_NOMINAL_FUNC_WORDS.has(clauseFolded)) {
      return null;
    }
    const clauseAn = analyzeRuNominalWord(rawClause, clauseFolded, ruMorph);
    if (!clauseAn) return null;
    let relGenderMask = 0;
    let relNumberMask = 0;
    for (let i = 0; i < clauseAn.length; i += 1) {
      if (clauseAn[i].pos === 'noun') {
        relGenderMask |= clauseAn[i].genderMask;
        relNumberMask |= clauseAn[i].numberMask;
      }
    }
    if (!relGenderMask || !relNumberMask || (relGenderMask === RU_GENDER_ALL && relNumberMask === RU_NUM_ALL)) {
      return null;
    }
    return {
      caseMask: 0,
      primaryCase: 0,
      genderMask: relGenderMask,
      numberMask: relNumberMask,
      relGenderMask,
      relNumberMask,
      animacyHint: 0,
      readings: [],
      isInfinitive: false,
      blocksVerb: false,
      preferPl: relNumberMask === RU_NUM_PL,
      useLoc2: false,
      prevIsAdj: false,
      expectsNominal: false,
      strength: 'weak',
      source: 'rel_clause'
    };
  }

  function inferRuCoordSlot(prev, prev2, prev3, prev4, ruMorph) {
    const isCoordSingle = prev === 'и' || prev === 'или' || prev === 'либо';
    const isCoordAtakzhe = prev === 'также' && prev2 === 'а';
    if (!((isCoordSingle && prev2) || (isCoordAtakzhe && prev3))) return null;

    const coordItem = isCoordAtakzhe ? prev3 : prev2;
    const coordGov = isCoordAtakzhe ? prev4 : prev3;
    const coordGovPrev = isCoordAtakzhe ? '' : prev4;
    if (
      coordItem &&
      /(?:ать|ять|еть|ить|ыть|уть|оть|ти|чь|ться|тись|чься)$/.test(coordItem) &&
      (lookupRuVerb(coordItem, ruMorph) || (coordItem.length >= 5 && !ruMorph.nounMap.has(coordItem)))
    ) {
      return {
        caseMask: 0,
        primaryCase: 0,
        genderMask: 0,
        numberMask: 0,
        animacyHint: 0,
        readings: [],
        isInfinitive: true,
        blocksVerb: false,
        preferPl: false,
        useLoc2: false,
        strength: 'medium',
        source: 'coord_inf'
      };
    }
    if (!coordGov) return null;

    const coordGovPrep = RU_MORPH_PREPS[coordGov];
    if (coordGovPrep) {
      const cgVerb = coordGovPrev ? lookupRuVerb(coordGovPrev, ruMorph) : null;
      const pSlotC = buildPrepositionSlot(coordGovPrep, cgVerb);
      const candSlot = summarizeReadings(pSlotC.readings, pSlotC.primaryCase, {
        blocksVerb: true,
        expectsNominal: true,
        useLoc2: pSlotC.useLoc2,
        strength: 'medium',
        source: 'coord_prep'
      });
      if (candSlot && scoreRuSlotAgreement(coordItem, candSlot, ruMorph) >= 1.2) {
        return candSlot;
      }
      return null;
    }

    const coordGovVerb = lookupRuVerb(coordGov, ruMorph);
    if (coordGovVerb) {
      const vSlotC = buildVerbSlot(coordGovVerb);
      if (vSlotC.readings.length > 0) {
        const candSlot = summarizeReadings(vSlotC.readings, vSlotC.primaryCase, {
          blocksVerb: false,
          expectsNominal: true,
          strength: 'medium',
          source: 'coord_verb'
        });
        if (candSlot && scoreRuSlotAgreement(coordItem, candSlot, ruMorph) >= 1.2) {
          return candSlot;
        }
      }
    }
    return null;
  }

  function inferRuModifierSlot(modInfo, rawPrev2, prev2, prev, prev3, prev4, ruMorph) {
    // Если prev — известное частотное существительное-омоним без prev2 (напр. "столовая"), не навязываем прилагательное
    if (ruMorph.nounMap.has(prev) && !prev2 && modInfo.source !== 'det') {
      return null;
    }

    const prevIsAdj = modInfo.source === 'adj';
    let effReadings = modInfo.readings;
    let govWord = prev2;
    let govPrevWord = prev3;

    if (prev2 && RU_SKIP_INTENSIFIERS.has(prev2) && prev3) {
      govWord = prev3;
      govPrevWord = prev4;
    } else if (prev2 && prev3) {
      const prev2Mod = lookupRuModifierReadings(rawPrev2, prev2, ruMorph);
      if (prev2Mod && !prev2Mod.weakStandalone && !RU_MORPH_PREPS[prev2] && !resolveRuNumeralEntry(prev2)) {
        const modInter = intersectReadingLists(effReadings, prev2Mod.readings);
        if (modInter.length > 0) {
          effReadings = modInter;
          if (RU_SKIP_INTENSIFIERS.has(prev3) && prev4) {
            govWord = prev4;
            govPrevWord = '';
          } else {
            govWord = prev3;
            govPrevWord = prev4;
          }
        }
      }
    }

    if (govWord) {
      const govNum = resolveRuNumeralEntry(govWord);
      if (govNum && govNum.paucalGender && modInfo.isPluralAdj) {
        return summarizeReadings(
          [mkReading(RU_CASE_GEN, govNum.paucalGender, RU_NUM_SG, RU_ANIM_ALL)],
          RU_CASE_GEN,
          { blocksVerb: true, prevIsAdj, expectsNominal: true, strength: 'strong', source: 'intersect' }
        );
      }

      const govPrep = RU_MORPH_PREPS[govWord];
      if (govPrep) {
        const govPrepVerb = govPrevWord ? lookupRuVerb(govPrevWord, ruMorph) : null;
        const pSlot2 = buildPrepositionSlot(govPrep, govPrepVerb);
        const inter = intersectReadingLists(pSlot2.readings, effReadings);
        if (inter.length > 0) {
          return summarizeReadings(inter, pSlot2.primaryCase, {
            blocksVerb: true,
            prevIsAdj,
            expectsNominal: true,
            useLoc2: pSlot2.useLoc2,
            strength: 'strong',
            source: 'intersect'
          });
        }
      }

      if (govNum) {
        const inter = intersectReadingLists(govNum.readings, effReadings);
        if (inter.length > 0) {
          return summarizeReadings(inter, RU_CASE_GEN, {
            blocksVerb: true,
            prevIsAdj,
            expectsNominal: true,
            preferPl: govNum.preferPl,
            strength: 'strong',
            source: 'intersect'
          });
        }
      }

      const govVerb = lookupRuVerb(govWord, ruMorph);
      if (govVerb) {
        const vSlot2 = buildVerbSlot(govVerb);
        if (vSlot2.readings.length > 0) {
          const inter = intersectReadingLists(vSlot2.readings, effReadings);
          if (inter.length > 0) {
            return summarizeReadings(inter, vSlot2.primaryCase, {
              blocksVerb: true,
              prevIsAdj,
              expectsNominal: true,
              strength: 'strong',
              source: 'intersect'
            });
          }
        }
      }
    }

    if (modInfo.weakStandalone) {
      return null;
    }
    return summarizeReadings(effReadings, 0, {
      blocksVerb: true,
      prevIsAdj,
      expectsNominal: true,
      strength: 'strong',
      source: modInfo.source
    });
  }

  function inferRuSubjectSlot(rawPrev2, rawPrev, prev2, prev, ruMorph) {
    if (prev.length < 2 || !/^[а-я]+$/.test(prev) || RU_NON_NOMINAL_FUNC_WORDS.has(prev)) {
      return null;
    }
    if (prev2 && (RU_MORPH_PREPS[prev2] || resolveRuNumeralEntry(prev2))) {
      return null;
    }
    const analyses = analyzeRuNominalWord(rawPrev, prev, ruMorph);
    if (!analyses) return null;

    let nomReadings = [];
    for (let i = 0; i < analyses.length; i += 1) {
      const a = analyses[i];
      if (a.pos === 'noun' && (a.caseMask & RU_CASE_NOM) !== 0) {
        nomReadings.push(a);
      }
    }
    if (nomReadings.length === 0) return null;

    if (prev2) {
      const prev2Verb = lookupRuVerb(prev2, ruMorph);
      if (prev2Verb && !prev2Verb.nomAgreement) {
        const obliqueGov = prev2Verb.govMask & ~RU_CASE_NOM;
        if (obliqueGov) {
          for (let i = 0; i < analyses.length; i += 1) {
            if (analyses[i].pos === 'noun' && (analyses[i].caseMask & obliqueGov) !== 0) {
              return null;
            }
          }
        }
      }
      const prev2Mod = lookupRuModifierReadings(rawPrev2, prev2, ruMorph);
      if (prev2Mod && !prev2Mod.weakStandalone) {
        nomReadings = intersectReadingLists(nomReadings, prev2Mod.readings);
        if (nomReadings.length === 0) return null;
      }
    }

    let subjectGenderMask = 0;
    let subjectNumberMask = 0;
    for (let i = 0; i < nomReadings.length; i += 1) {
      subjectGenderMask |= nomReadings[i].genderMask;
      subjectNumberMask |= nomReadings[i].numberMask;
    }
    if (
      !subjectGenderMask ||
      !subjectNumberMask ||
      (subjectGenderMask === RU_GENDER_ALL && subjectNumberMask === RU_NUM_ALL)
    ) {
      return null;
    }
    return {
      caseMask: 0,
      primaryCase: 0,
      genderMask: subjectGenderMask,
      numberMask: subjectNumberMask,
      subjectGenderMask,
      subjectNumberMask,
      animacyHint: 0,
      readings: [],
      isInfinitive: false,
      blocksVerb: false,
      preferPl: subjectNumberMask === RU_NUM_PL,
      useLoc2: false,
      prevIsAdj: false,
      expectsNominal: false,
      strength: 'weak',
      source: 'subject'
    };
  }

  function inferRuTargetSlotUncached(rawPrev2, rawPrev, prev2, prev, ruMorph, extra) {
    const prevPunct = extra && extra.prevPunct ? extra.prevPunct : '';
    const rawClause = extra && extra.prevClauseWord ? String(extra.prevClauseWord).trim().toLowerCase() : '';
    const rawPrev3 = extra && extra.prev3Word ? String(extra.prev3Word).trim().toLowerCase() : '';
    const rawPrev4 = extra && extra.prev4Word ? String(extra.prev4Word).trim().toLowerCase() : '';
    const prev3 = rawPrev3 ? foldRuYo(rawPrev3) : '';
    const prev4 = rawPrev4 ? foldRuYo(rawPrev4) : '';

    // 0. Позиция сразу после запятой: согласование «который/которая/которое/которые» по антецеденту
    if (!prev && prevPunct === ',' && rawClause) {
      return inferRuRelClauseSlot(rawClause, ruMorph);
    }

    if (!prev) return null;

    // 1. Предлог в prev (+ дисамбигуация по глаголу в prev2 или skip через наречие в prev3)
    const prepInfo = RU_MORPH_PREPS[prev];
    if (prepInfo) {
      let prev2Verb = prev2 ? lookupRuVerb(prev2, ruMorph) : null;
      if (!prev2Verb && prev2 && RU_SKIP_INTENSIFIERS.has(prev2) && prev3) {
        prev2Verb = lookupRuVerb(prev3, ruMorph);
      }
      const pSlot = buildPrepositionSlot(prepInfo, prev2Verb);
      return summarizeReadings(pSlot.readings, pSlot.primaryCase, {
        blocksVerb: true,
        expectsNominal: true,
        useLoc2: pSlot.useLoc2,
        strength: 'strong',
        source: 'prep'
      });
    }

    // 2. Числительное в prev
    const numInfo = resolveRuNumeralEntry(prev);
    if (numInfo) {
      return summarizeReadings(numInfo.readings, RU_CASE_GEN, {
        blocksVerb: true,
        expectsNominal: true,
        preferPl: numInfo.preferPl,
        strength: 'strong',
        source: 'num'
      });
    }

    // 2b. Наречие-усилитель в prev после предлога/глагола/числительного в prev2 (напр. "в очень бо...", "с очень хо...")
    if (RU_SKIP_INTENSIFIERS.has(prev) && prev2) {
      const govPrep2 = RU_MORPH_PREPS[prev2];
      if (govPrep2) {
        const prev3Verb = prev3 ? lookupRuVerb(prev3, ruMorph) : null;
        const pSlot2 = buildPrepositionSlot(govPrep2, prev3Verb);
        return summarizeReadings(pSlot2.readings, pSlot2.primaryCase, {
          blocksVerb: true,
          prevIsAdj: false,
          expectsNominal: false,
          useLoc2: pSlot2.useLoc2,
          strength: 'medium',
          source: 'prep'
        });
      }
      const govVerb2 = lookupRuVerb(prev2, ruMorph);
      if (govVerb2) {
        const vSlot2 = buildVerbSlot(govVerb2);
        if (vSlot2.readings.length > 0) {
          return summarizeReadings(vSlot2.readings, vSlot2.primaryCase, {
            isInfinitive: vSlot2.isInfinitive,
            blocksVerb: false,
            prevIsAdj: false,
            expectsNominal: false,
            strength: 'weak',
            source: 'verb'
          });
        }
      }
    }

    // 2c. Проброс синтаксического слота через сочинительные союзы ("и / или / либо / а также")
    const coordSlot = inferRuCoordSlot(prev, prev2, prev3, prev4, ruMorph);
    if (coordSlot) return coordSlot;

    // 3. Прилагательное / причастие / детерминатив в prev (+ пересечение с prev2 и skip-3/4)
    const modInfo = lookupRuModifierReadings(rawPrev, prev, ruMorph);
    if (modInfo) {
      return inferRuModifierSlot(modInfo, rawPrev2, prev2, prev, prev3, prev4, ruMorph);
    }

    // 4. Глагол или предикатив в prev
    const verbInfo = lookupRuVerb(prev, ruMorph);
    if (verbInfo) {
      const vSlot = buildVerbSlot(verbInfo);
      if (vSlot.readings.length === 0 && !vSlot.isInfinitive) return null;
      if (vSlot.readings.length === 0 && vSlot.isInfinitive) {
        return {
          caseMask: 0,
          primaryCase: 0,
          genderMask: 0,
          numberMask: 0,
          animacyHint: 0,
          readings: [],
          isInfinitive: true,
          blocksVerb: false,
          preferPl: false,
          useLoc2: false,
          strength: 'medium',
          source: 'verb_inf'
        };
      }
      return summarizeReadings(vSlot.readings, vSlot.primaryCase, {
        isInfinitive: vSlot.isInfinitive,
        blocksVerb: false,
        strength: verbInfo.nomAgreement || !(verbInfo.govMask & RU_CASE_ACC) ? 'medium' : 'weak',
        source: 'verb'
      });
    }

    // 5. Подлежащее в И.п. (существительное не под предлогом/числительным/переходным глаголом в prev2)
    return inferRuSubjectSlot(rawPrev2, rawPrev, prev2, prev, ruMorph);
  }

  function inferRuTargetSlot(prev2Lower, prevLower, ruMorph, extraCtx) {
    if (!ruMorph) return null;
    const rawPrev = prevLower ? String(prevLower).trim().toLowerCase() : '';
    const prevPunct = extraCtx && extraCtx.prevPunct ? String(extraCtx.prevPunct).trim() : '';
    const rawClause = extraCtx && extraCtx.prevClauseWord ? String(extraCtx.prevClauseWord).trim().toLowerCase() : '';
    if (!rawPrev && !(prevPunct === ',' && rawClause)) return null;
    const rawPrev2 = prev2Lower ? String(prev2Lower).trim().toLowerCase() : '';
    const rawPrev3 = extraCtx && extraCtx.prev3Word ? String(extraCtx.prev3Word).trim().toLowerCase() : '';
    const rawPrev4 = extraCtx && extraCtx.prev4Word ? String(extraCtx.prev4Word).trim().toLowerCase() : '';
    const slotCache = ruMorph._slotCache;
    const hasExtra = Boolean(rawPrev3 || rawPrev4 || prevPunct || rawClause);
    const cacheKey = hasExtra
      ? `${rawPrev4}\t${rawPrev3}\t${rawPrev2}\t${rawPrev}\t${prevPunct}\t${rawClause}`
      : (rawPrev2 ? `${rawPrev2}\t${rawPrev}` : rawPrev);
    if (slotCache) {
      const hit = slotCache.get(cacheKey);
      if (hit !== undefined) return hit;
    }
    const prev = rawPrev ? foldRuYo(rawPrev) : '';
    const prev2 = rawPrev2 ? foldRuYo(rawPrev2) : '';
    const result = inferRuTargetSlotUncached(rawPrev2, rawPrev, prev2, prev, ruMorph, extraCtx || null);
    if (slotCache) {
      if (slotCache.size >= 512) slotCache.clear();
      slotCache.set(cacheKey, result);
    }
    return result;
  }

  function validateRuWordEntryInIndex(candFolded, index, foldCfg, opts, ctx) {
    if (!candFolded) return null;
    const yoMode = (opts && opts.yoMode) || 'force';
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    if (!hyphenSupport && candFolded.indexOf('-') !== -1) return null;
    const ignoredWordsSet = ctx && ctx.ignoredWordsSet;
    const userDict = (ctx && ctx.userDict) || {};

    if (opts && opts.skipIndexCheck) {
      return isIgnored(candFolded, ignoredWordsSet) ? null : { word: candFolded, idx: -1, freq: 1000 };
    }
    if (!index) return null;

    let display = null;
    let foundIdx = -1;
    let foundFreq = 0;
    if (yoMode === 'off') {
      const idx = findExactWordIndexByNorm(index, candFolded, candFolded);
      if (idx !== -1 && getWordLangId(index, idx) === 'ru') {
        display = index.words[idx];
        foundIdx = idx;
        foundFreq = index.freqs[idx];
      }
    } else {
      let ruIdxCache = index._ruNormIdxCache;
      if (!ruIdxCache) {
        ruIdxCache = new Map();
        index._ruNormIdxCache = ruIdxCache;
      }
      const cachedIdx = ruIdxCache.get(candFolded);
      if (cachedIdx !== undefined) {
        if (cachedIdx >= 0) {
          display = index.words[cachedIdx];
          foundIdx = cachedIdx;
          foundFreq = index.freqs[cachedIdx];
        }
      } else {
        const idxs = lookupNormIndices(index, candFolded);
        let resolvedIdx = -1;
        if (idxs && idxs.length > 0) {
          for (let i = 0; i < idxs.length; i += 1) {
            const idx = idxs[i];
            if (getWordLangId(index, idx) === 'ru') {
              display = index.words[idx];
              foundIdx = idx;
              foundFreq = index.freqs[idx];
              resolvedIdx = idx;
              break;
            }
          }
        }
        if (ruIdxCache.size >= 4096) ruIdxCache.clear();
        ruIdxCache.set(candFolded, resolvedIdx);
      }
      if (
        display &&
        yoMode === 'force' &&
        index.norms[foundIdx] === display &&
        !Object.prototype.hasOwnProperty.call(userDict, display) &&
        index.strictYoMap
      ) {
        const yoForm = index.strictYoMap.get(candFolded);
        if (yoForm && !isIgnored(yoForm, ignoredWordsSet)) {
          display = yoForm;
        }
      }
    }

    if (!display || isIgnored(display, ignoredWordsSet)) return null;
    return { word: display, idx: foundIdx, freq: foundFreq };
  }

  function validateRuWordInIndex(candFolded, index, foldCfg, opts, ctx) {
    const ent = validateRuWordEntryInIndex(candFolded, index, foldCfg, opts, ctx);
    return ent ? ent.word : null;
  }

  function inflectRuHeuristicNounToSlot(rawLemma, targetSlot, opts) {
    if (!rawLemma || !targetSlot || !targetSlot.readings || targetSlot.readings.length === 0) {
      return [];
    }
    const w = foldRuYo(String(rawLemma).trim().toLowerCase());
    if (!w || w.length < 3 || !/^[а-я]+$/.test(w)) return [];
    if (/(?:ть|ти|чь|ться|тись|чься)$/.test(w)) return [];

    const prefixNorm = opts && opts.prefixNorm ? foldRuYo(String(opts.prefixNorm).toLowerCase()) : '';
    const maxForms = (opts && opts.maxForms) || 2;
    const last = w[w.length - 1];
    let baseGender = 0;
    let forms = null; // [{ suf, caseMask, numBit }]
    let stem = '';

    if (last === 'а') {
      stem = w.slice(0, -1);
      if (stem.length < 2) return [];
      const isVelSib = /[гкхжшчщ]$/.test(stem);
      const isSibC = /[жшчщц]$/.test(stem);
      baseGender = RU_GENDER_F;
      forms = [
        { suf: 'а', caseMask: RU_CASE_NOM, numBit: RU_NUM_SG },
        { suf: isVelSib ? 'и' : 'ы', caseMask: RU_CASE_GEN, numBit: RU_NUM_SG },
        { suf: 'е', caseMask: RU_CASE_DAT | RU_CASE_PRE, numBit: RU_NUM_SG },
        { suf: 'у', caseMask: RU_CASE_ACC, numBit: RU_NUM_SG },
        { suf: isSibC ? 'ей' : 'ой', caseMask: RU_CASE_INS, numBit: RU_NUM_SG },
        { suf: isVelSib ? 'и' : 'ы', caseMask: RU_CASE_NOM | RU_CASE_ACC, numBit: RU_NUM_PL },
        { suf: 'ам', caseMask: RU_CASE_DAT, numBit: RU_NUM_PL },
        { suf: 'ами', caseMask: RU_CASE_INS, numBit: RU_NUM_PL },
        { suf: 'ах', caseMask: RU_CASE_PRE, numBit: RU_NUM_PL }
      ];
    } else if (last === 'я') {
      stem = w.slice(0, -1);
      if (stem.length < 2) return [];
      const isIya = w.endsWith('ия');
      baseGender = RU_GENDER_F;
      forms = [
        { suf: 'я', caseMask: RU_CASE_NOM, numBit: RU_NUM_SG },
        { suf: 'и', caseMask: RU_CASE_GEN, numBit: RU_NUM_SG },
        { suf: isIya ? 'и' : 'е', caseMask: RU_CASE_DAT | RU_CASE_PRE, numBit: RU_NUM_SG },
        { suf: 'ю', caseMask: RU_CASE_ACC, numBit: RU_NUM_SG },
        { suf: 'ей', caseMask: RU_CASE_INS, numBit: RU_NUM_SG },
        { suf: 'и', caseMask: RU_CASE_NOM | RU_CASE_ACC, numBit: RU_NUM_PL },
        { suf: 'ям', caseMask: RU_CASE_DAT, numBit: RU_NUM_PL },
        { suf: 'ями', caseMask: RU_CASE_INS, numBit: RU_NUM_PL },
        { suf: 'ях', caseMask: RU_CASE_PRE, numBit: RU_NUM_PL }
      ];
    } else if (/[бвгджзклмнпрстфхцчшщ]/.test(last)) {
      stem = w;
      const isVelSib = /[гкхжшчщ]$/.test(stem);
      const isSib = /[жшчщц]$/.test(stem);
      baseGender = RU_GENDER_M;
      forms = [
        { suf: '', caseMask: RU_CASE_NOM | RU_CASE_ACC, numBit: RU_NUM_SG },
        { suf: 'а', caseMask: RU_CASE_GEN, numBit: RU_NUM_SG },
        { suf: 'у', caseMask: RU_CASE_DAT, numBit: RU_NUM_SG },
        { suf: isSib ? 'ем' : 'ом', caseMask: RU_CASE_INS, numBit: RU_NUM_SG },
        { suf: 'е', caseMask: RU_CASE_PRE, numBit: RU_NUM_SG },
        { suf: isVelSib ? 'и' : 'ы', caseMask: RU_CASE_NOM | RU_CASE_ACC, numBit: RU_NUM_PL },
        { suf: isSib ? 'ей' : 'ов', caseMask: RU_CASE_GEN, numBit: RU_NUM_PL },
        { suf: 'ам', caseMask: RU_CASE_DAT, numBit: RU_NUM_PL },
        { suf: 'ами', caseMask: RU_CASE_INS, numBit: RU_NUM_PL },
        { suf: 'ах', caseMask: RU_CASE_PRE, numBit: RU_NUM_PL }
      ];
    } else if (last === 'й') {
      stem = w.slice(0, -1);
      if (stem.length < 2) return [];
      const isIy = w.endsWith('ий');
      baseGender = RU_GENDER_M;
      forms = [
        { suf: 'й', caseMask: RU_CASE_NOM | RU_CASE_ACC, numBit: RU_NUM_SG },
        { suf: 'я', caseMask: RU_CASE_GEN, numBit: RU_NUM_SG },
        { suf: 'ю', caseMask: RU_CASE_DAT, numBit: RU_NUM_SG },
        { suf: 'ем', caseMask: RU_CASE_INS, numBit: RU_NUM_SG },
        { suf: isIy ? 'и' : 'е', caseMask: RU_CASE_PRE, numBit: RU_NUM_SG },
        { suf: 'и', caseMask: RU_CASE_NOM | RU_CASE_ACC, numBit: RU_NUM_PL },
        { suf: 'ев', caseMask: RU_CASE_GEN, numBit: RU_NUM_PL },
        { suf: 'ям', caseMask: RU_CASE_DAT, numBit: RU_NUM_PL },
        { suf: 'ями', caseMask: RU_CASE_INS, numBit: RU_NUM_PL },
        { suf: 'ях', caseMask: RU_CASE_PRE, numBit: RU_NUM_PL }
      ];
    } else {
      return [];
    }

    const cands = [];
    for (let f = 0; f < forms.length; f += 1) {
      const item = forms[f];
      const slotGender = item.numBit === RU_NUM_PL ? RU_GENDER_ALL : baseGender;
      let matched = false;
      for (let i = 0; i < targetSlot.readings.length; i += 1) {
        const r = targetSlot.readings[i];
        if ((r.caseMask & item.caseMask) && (r.numberMask & item.numBit) && (r.genderMask & slotGender)) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;
      const wordForm = stem + item.suf;
      if (prefixNorm && !wordForm.startsWith(prefixNorm)) continue;
      let prio = 0;
      if (targetSlot.primaryCase && (item.caseMask & targetSlot.primaryCase)) prio += 100;
      if (targetSlot.preferPl) {
        if (item.numBit === RU_NUM_PL) prio += 30;
      } else if (item.numBit === RU_NUM_SG) {
        prio += 25;
      }
      if (wordForm !== w) prio += 5;
      cands.push({ form: wordForm, prio });
    }
    if (cands.length === 0) return [];
    cands.sort((a, b) => b.prio - a.prio);
    const out = [];
    for (let i = 0; i < cands.length && out.length < maxForms; i += 1) {
      if (!out.includes(cands[i].form)) out.push(cands[i].form);
    }
    return out;
  }

  function inflectRuToSlot(rawLemma, targetSlot, ruMorph, index, foldCfg, opts, ctx) {
    if (!rawLemma || !targetSlot || !ruMorph || !targetSlot.readings || targetSlot.readings.length === 0) {
      return [];
    }
    const folded = foldRuYo(String(rawLemma).trim().toLowerCase());
    if (!folded) return [];

    let nIdx = ruMorph.nounMap.get(folded);
    let targetLemma = folded;
    if (nIdx === undefined && opts && opts.allowInflectedInput) {
      const analyses = analyzeRuNominalWord(folded, folded, ruMorph);
      if (analyses) {
        for (let i = 0; i < analyses.length; i += 1) {
          if (analyses[i].pos === 'noun' && analyses[i].lemmaIdx >= 0) {
            nIdx = analyses[i].lemmaIdx;
            targetLemma = ruMorph.nounLemmas[nIdx];
            break;
          }
        }
      }
    }
    if (nIdx === undefined) {
      const hForms = inflectRuHeuristicNounToSlot(folded, targetSlot, {
        prefixNorm: opts && opts.prefixNorm ? opts.prefixNorm : '',
        maxForms: (opts && opts.maxForms) || 2
      });
      if (hForms.length === 0) return [];
      if (opts && opts.allowUnindexed) {
        return hForms;
      }
      const validated = [];
      const outIndicesH = opts && opts._outIndices ? opts._outIndices : null;
      for (let i = 0; i < hForms.length; i += 1) {
        const ent = validateRuWordEntryInIndex(hForms[i], index, foldCfg, opts, ctx);
        if (ent && !validated.includes(ent.word)) {
          validated.push(ent.word);
          if (outIndicesH) outIndicesH.push(ent.idx);
        }
      }
      return validated;
    }

    const meta = ruMorph.nounMeta[nIdx];
    const baseGender = meta & 7;
    const animBit = (meta & 8) ? RU_ANIM_ANIM : RU_ANIM_INAN;
    const isPltm = (meta & 16) !== 0;
    const isFixd = (meta & 32) !== 0;
    const isSgtm = (meta & 64) !== 0;
    const p = ruMorph.paradigms[ruMorph.nounParadigmIds[nIdx]];
    if (!p) return [];

    const stem = targetLemma.slice(0, targetLemma.length - ruMorph.nounStemDeltas[nIdx]);
    const prefixNorm = opts && opts.prefixNorm ? opts.prefixNorm : '';
    const maxForms = (opts && opts.maxForms) || 2;
    const candidates = [];

    if (isFixd) {
      if (prefixNorm && !targetLemma.startsWith(prefixNorm)) return [];
      let compat = false;
      for (let i = 0; i < targetSlot.readings.length; i += 1) {
        const r = targetSlot.readings[i];
        if ((r.numberMask & RU_NUM_PL) || ((r.numberMask & RU_NUM_SG) && (r.genderMask & baseGender))) {
          compat = true;
          break;
        }
      }
      if (!compat) return [];
      const ent = validateRuWordEntryInIndex(targetLemma, index, foldCfg, opts, ctx);
      if (ent) {
        if (opts && opts._outIndices) opts._outIndices.push(ent.idx);
        return [ent.word];
      }
      return [];
    }

    for (let s = 0; s < 12; s += 1) {
      const suf = p.forms[s];
      if (suf === null) continue;
      const numBit = RU_SLOT_NUM_BITS[s];
      if (isPltm && numBit === RU_NUM_SG) continue;
      if (isSgtm && numBit === RU_NUM_PL) continue;

      const caseBit = RU_SLOT_CASE_BITS[s];
      const slotGender = numBit === RU_NUM_PL ? RU_GENDER_ALL : baseGender;

      let matchedReading = false;
      for (let i = 0; i < targetSlot.readings.length; i += 1) {
        const r = targetSlot.readings[i];
        if (
          (r.caseMask & caseBit) &&
          (r.numberMask & numBit) &&
          (r.genderMask & slotGender) &&
          (r.animMask & animBit)
        ) {
          matchedReading = true;
          break;
        }
      }
      if (!matchedReading) continue;

      let priority = 0;
      if (caseBit === targetSlot.primaryCase) priority += 100;
      if (targetSlot.preferPl) {
        if (numBit === RU_NUM_PL) priority += 30;
      } else if (numBit === RU_NUM_SG) {
        priority += 25;
      }

      if (targetSlot.useLoc2 && caseBit === RU_CASE_PRE && numBit === RU_NUM_SG && p.loc2 !== null) {
        const lf = stem + p.loc2;
        if (!prefixNorm || lf.startsWith(prefixNorm)) {
          const isTrueLoc2 = RU_TRUE_LOC2_LEMMAS.has(targetLemma);
          candidates.push({ form: lf, priority: isTrueLoc2 ? priority + 20 : priority - 15 });
        }
      }
      const ff = stem + suf;
      if (!prefixNorm || ff.startsWith(prefixNorm)) {
        candidates.push({ form: ff, priority });
      }
    }

    if (candidates.length === 0) return [];
    candidates.sort((a, b) => b.priority - a.priority);

    const out = [];
    const outIndices = opts && opts._outIndices ? opts._outIndices : null;
    const skipExistingSet = opts && opts._skipExistingSet ? opts._skipExistingSet : null;
    const yoModeOpt = (opts && opts.yoMode) || 'force';
    const strictYoMap = yoModeOpt === 'force' && index && index.strictYoMap ? index.strictYoMap : null;
    const seen = new Set();
    let existingSkipped = 0;
    for (let i = 0; i < candidates.length && out.length + existingSkipped < maxForms; i += 1) {
      const f = candidates[i].form;
      if (!f || seen.has(f)) continue;
      seen.add(f);
      if (skipExistingSet && skipExistingSet.has(f) && !(strictYoMap && strictYoMap.has(f))) {
        existingSkipped += 1;
        continue;
      }
      const ent = validateRuWordEntryInIndex(f, index, foldCfg, opts, ctx);
      if (ent && !out.includes(ent.word)) {
        out.push(ent.word);
        if (outIndices) outIndices.push(ent.idx);
      }
    }
    return out;
  }

  const RU_ADJ_INFLECT_SLOTS = [
    { idx: 0, caseMask: RU_CASE_NOM | RU_CASE_ACC, genderMask: RU_GENDER_M, numberMask: RU_NUM_SG, animMask: RU_ANIM_INAN },
    { idx: 1, caseMask: RU_CASE_NOM, genderMask: RU_GENDER_F, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 2, caseMask: RU_CASE_NOM | RU_CASE_ACC, genderMask: RU_GENDER_N, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 3, caseMask: RU_CASE_NOM | RU_CASE_ACC, genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL, animMask: RU_ANIM_INAN },
    { idx: 4, caseMask: RU_CASE_GEN, genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 4, caseMask: RU_CASE_ACC, genderMask: RU_GENDER_M, numberMask: RU_NUM_SG, animMask: RU_ANIM_ANIM },
    { idx: 5, caseMask: RU_CASE_DAT, genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 6, caseMask: RU_CASE_INS, genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 7, caseMask: RU_CASE_PRE, genderMask: RU_GENDER_M | RU_GENDER_N, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 8, caseMask: RU_CASE_ACC, genderMask: RU_GENDER_F, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 9, caseMask: RU_CASE_GEN | RU_CASE_DAT | RU_CASE_INS | RU_CASE_PRE, genderMask: RU_GENDER_F, numberMask: RU_NUM_SG, animMask: RU_ANIM_ALL },
    { idx: 10, caseMask: RU_CASE_GEN | RU_CASE_PRE, genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL, animMask: RU_ANIM_ALL },
    { idx: 10, caseMask: RU_CASE_ACC, genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL, animMask: RU_ANIM_ANIM },
    { idx: 6, caseMask: RU_CASE_DAT, genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL, animMask: RU_ANIM_ALL },
    { idx: 11, caseMask: RU_CASE_INS, genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL, animMask: RU_ANIM_ALL }
  ];

  const RU_ADJ_TABLES = {
    hard: ['ый', 'ая', 'ое', 'ые', 'ого', 'ому', 'ым', 'ом', 'ую', 'ой', 'ых', 'ыми'],
    hardOx: ['ой', 'ая', 'ое', 'ые', 'ого', 'ому', 'ым', 'ом', 'ую', 'ой', 'ых', 'ыми'],
    velar: ['ий', 'ая', 'ое', 'ие', 'ого', 'ому', 'им', 'ом', 'ую', 'ой', 'их', 'ими'],
    velarOx: ['ой', 'ая', 'ое', 'ие', 'ого', 'ому', 'им', 'ом', 'ую', 'ой', 'их', 'ими'],
    sibilant: ['ий', 'ая', 'ее', 'ие', 'его', 'ему', 'им', 'ем', 'ую', 'ей', 'их', 'ими'],
    soft: ['ий', 'яя', 'ее', 'ие', 'его', 'ему', 'им', 'ем', 'юю', 'ей', 'их', 'ими'],
    poss: ['ий', 'ья', 'ье', 'ьи', 'ьего', 'ьему', 'ьим', 'ьем', 'ью', 'ьей', 'ьих', 'ьими'],
    possIn: ['', 'а', 'о', 'ы', 'ого', 'ому', 'ым', 'ом', 'у', 'ой', 'ых', 'ыми'],
    possOv: ['', 'а', 'о', 'ы', 'а', 'у', 'ым', 'ом', 'у', 'ой', 'ых', 'ыми'],
    possEn: ['ень', 'ня', 'не', 'ни', 'ня', 'ню', 'ним', 'нем', 'ню', 'ней', 'них', 'ними'],
    ts: ['ый', 'ая', 'ее', 'ые', 'его', 'ему', 'ым', 'ем', 'ую', 'ей', 'ых', 'ыми'],
    pronominal: ['ой', 'оя', 'ое', 'ои', 'оего', 'оему', 'оим', 'оем', 'ою', 'оей', 'оих', 'оими'],
    nekiy: ['ий', 'ая', 'ое', 'ие', 'ого', 'оему', 'им', 'ом', 'ую', 'ой', 'их', 'ими']
  };

  const RU_ADJ_PRONOUN_OJ = new Set(['мой', 'твой', 'свой', 'кой', 'никой']);
  const RU_ADJ_POSS_IRREGULAR = new Set(['третий', 'божий', 'возничий']);

  function resolveRuAdjLemma(folded, ruMorph, allowInflectedInput) {
    let aIdx = ruMorph.adjMap.get(folded);
    if (aIdx !== undefined) return { lemma: folded, aIdx };
    if (!allowInflectedInput || folded.length < 4) return null;
    const poss = lookupRuPossessiveReadings(folded, ruMorph);
    if (poss && poss.lemma) {
      const pIdx = ruMorph.adjMap.get(poss.lemma);
      if (pIdx !== undefined) return { lemma: poss.lemma, aIdx: pIdx };
    }
    const rules = RU_ADJ_RULES_BY_TAIL2[folded.slice(-2)];
    if (!rules) return null;
    for (let i = 0; i < rules.length; i += 1) {
      const suf = rules[i][0];
      const kind = rules[i][1];
      if (folded.length <= suf.length + 1 || !folded.endsWith(suf)) continue;
      const stem = folded.slice(0, -suf.length);
      const isSoft = kind.startsWith('soft_');
      const cands = isSoft
        ? [stem + 'ий', stem + 'ый', stem + 'ой']
        : [stem + 'ый', stem + 'ой', stem + 'ий'];
      for (let c = 0; c < cands.length; c += 1) {
        aIdx = ruMorph.adjMap.get(cands[c]);
        if (aIdx !== undefined) return { lemma: cands[c], aIdx };
      }
    }
    return null;
  }

  function inflectRuAdjToSlot(rawAdjLemma, targetSlot, ruMorph, index, foldCfg, opts, ctx) {
    if (!rawAdjLemma || !targetSlot || !ruMorph || !targetSlot.readings || targetSlot.readings.length === 0) {
      return [];
    }
    const folded = foldRuYo(String(rawAdjLemma).trim().toLowerCase());
    if (!folded || folded.length < 3) return [];

    const resolved = resolveRuAdjLemma(folded, ruMorph, Boolean(opts && opts.allowInflectedInput));
    if (!resolved) return [];
    const lemma = resolved.lemma;
    const flags = ruMorph.adjFlags[resolved.aIdx];
    const endsStandard = lemma.endsWith('ый') || lemma.endsWith('ий') || lemma.endsWith('ой');
    const isNekiy = lemma === 'некий';
    const isPronounOj = RU_ADJ_PRONOUN_OJ.has(lemma);
    const isPossNonStd =
      !endsStandard &&
      (lemma.endsWith('ов') || lemma.endsWith('ев') || lemma.endsWith('ин') || lemma.endsWith('ын'));
    const isPossEn = !endsStandard && lemma.endsWith('ень');
    if ((!endsStandard && !isPossNonStd && !isPossEn && !isNekiy && !isPronounOj) || lemma.length < 3) {
      return [];
    }

    let stem = lemma.slice(0, -2);
    const lastCh = stem[stem.length - 1];
    const isOx = (flags & 1) !== 0 || lemma.endsWith('ой');
    const isSoft =
      (flags & 2) !== 0 ||
      lemma.endsWith('ний') ||
      lemma.endsWith('еий') ||
      lemma === 'синий' ||
      lemma === 'карий' ||
      lemma === 'орлий';
    const isVelar = lastCh === 'г' || lastCh === 'к' || lastCh === 'х';
    const isSibilant = lastCh === 'ж' || lastCh === 'ш' || lastCh === 'ч' || lastCh === 'щ';
    const isTs = !isNekiy && !isPronounOj && lemma.endsWith('цый');
    const isPossIj =
      !isNekiy &&
      !isPronounOj &&
      !isPossNonStd &&
      !isPossEn &&
      lemma.endsWith('ий') &&
      !lemma.endsWith('ский') &&
      !lemma.endsWith('цкий') &&
      !isVelar &&
      !lemma.endsWith('щий') &&
      !(lemma === 'синий' || lemma === 'карий') &&
      (((flags & 8) !== 0) || RU_ADJ_POSS_IRREGULAR.has(lemma));

    let table;
    if (isNekiy) {
      table = RU_ADJ_TABLES.nekiy;
    } else if (isPronounOj) {
      table = RU_ADJ_TABLES.pronominal;
    } else if (isPossEn) {
      table = RU_ADJ_TABLES.possEn;
      stem = lemma.slice(0, -3);
    } else if (isPossIj) {
      table = RU_ADJ_TABLES.poss;
    } else if (isPossNonStd) {
      table = (lemma.endsWith('ин') || lemma.endsWith('ын')) ? RU_ADJ_TABLES.possIn : RU_ADJ_TABLES.possOv;
      stem = lemma;
    } else if (isTs) {
      table = RU_ADJ_TABLES.ts;
    } else if (isSoft) {
      table = RU_ADJ_TABLES.soft;
    } else if (isSibilant) {
      table = isOx ? RU_ADJ_TABLES.velarOx : RU_ADJ_TABLES.sibilant;
    } else if (isVelar) {
      table = isOx ? RU_ADJ_TABLES.velarOx : RU_ADJ_TABLES.velar;
    } else {
      table = isOx ? RU_ADJ_TABLES.hardOx : RU_ADJ_TABLES.hard;
    }

    const prefixNorm = opts && opts.prefixNorm ? opts.prefixNorm : '';
    const hasMultiCase = Boolean(targetSlot.caseMask && (targetSlot.caseMask & (targetSlot.caseMask - 1)) !== 0);
    const maxForms = (opts && opts.maxForms) || (hasMultiCase ? 4 : 3);
    const candMap = new Map();

    for (let s = 0; s < RU_ADJ_INFLECT_SLOTS.length; s += 1) {
      const sl = RU_ADJ_INFLECT_SLOTS[s];
      let matched = false;
      let matchedPrimary = false;
      for (let i = 0; i < targetSlot.readings.length; i += 1) {
        const r = targetSlot.readings[i];
        const cHit = sl.caseMask & r.caseMask;
        if (cHit && (sl.numberMask & r.numberMask) && (sl.genderMask & r.genderMask) && (sl.animMask & r.animMask)) {
          matched = true;
          if (targetSlot.primaryCase && (cHit & targetSlot.primaryCase)) {
            matchedPrimary = true;
          }
        }
      }
      if (!matched) continue;

      const form = stem + table[sl.idx];
      if (prefixNorm && !form.startsWith(prefixNorm)) continue;

      let priority = matchedPrimary ? 100 : 60;
      if (sl.animMask === RU_ANIM_ANIM && targetSlot.animacyHint === RU_ANIM_ALL) {
        priority -= 25;
      }
      if (targetSlot.preferPl) {
        if (sl.numberMask === RU_NUM_PL) priority += 25;
      } else if (sl.numberMask === RU_NUM_SG) {
        priority += 12;
      }

      const prev = candMap.get(form);
      if (!prev || priority > prev.priority) {
        candMap.set(form, { form, priority, isPrimary: matchedPrimary });
      }
    }

    if (candMap.size === 0) return [];
    const skipExistingSet = opts && opts._skipExistingSet ? opts._skipExistingSet : null;
    const yoModeOpt = (opts && opts.yoMode) || 'force';
    const strictYoMap = yoModeOpt === 'force' && index && index.strictYoMap ? index.strictYoMap : null;
    const validated = [];
    for (const item of candMap.values()) {
      if (skipExistingSet && skipExistingSet.has(item.form) && !(strictYoMap && strictYoMap.has(item.form))) {
        continue;
      }
      let ent = validateRuWordEntryInIndex(item.form, index, foldCfg, opts, ctx);
      if (!ent && !(opts && opts.requireIndex)) {
        const ignoredWordsSet = ctx && ctx.ignoredWordsSet;
        const hyphenSupport = !opts || opts.hyphenSupport !== false;
        const itemFolded = foldRuYo(item.form);
        if (
          (hyphenSupport || item.form.indexOf('-') === -1) &&
          !isIgnored(item.form, ignoredWordsSet) &&
          !isIgnored(itemFolded, ignoredWordsSet)
        ) {
          ent = { word: item.form, idx: -1, freq: 1 };
        }
      }
      if (ent) {
        validated.push({
          word: ent.word,
          idx: ent.idx,
          priority: item.priority + Math.log10((ent.freq || 1) + 1) * 8,
          isPrimary: item.isPrimary
        });
      }
    }
    if (validated.length === 0) return [];
    validated.sort((a, b) => b.priority - a.priority);

    const out = [];
    const outIndices = opts && opts._outIndices ? opts._outIndices : null;
    if (hasMultiCase && maxForms >= 3) {
      let addedPrimary = 0;
      let addedSecondary = 0;
      const primCap = maxForms >= 4 ? maxForms - 2 : maxForms - 1;
      for (let i = 0; i < validated.length && out.length < maxForms; i += 1) {
        const v = validated[i];
        if (v.isPrimary && addedPrimary < primCap) {
          if (!out.includes(v.word)) {
            out.push(v.word);
            if (outIndices) outIndices.push(v.idx);
            addedPrimary += 1;
          }
        } else if (!v.isPrimary && addedSecondary < 2) {
          if (!out.includes(v.word)) {
            out.push(v.word);
            if (outIndices) outIndices.push(v.idx);
            addedSecondary += 1;
          }
        }
      }
      for (let i = 0; i < validated.length && out.length < maxForms; i += 1) {
        if (!out.includes(validated[i].word)) {
          out.push(validated[i].word);
          if (outIndices) outIndices.push(validated[i].idx);
        }
      }
    } else {
      for (let i = 0; i < validated.length && out.length < maxForms; i += 1) {
        if (!out.includes(validated[i].word)) {
          out.push(validated[i].word);
          if (outIndices) outIndices.push(validated[i].idx);
        }
      }
    }
    return out;
  }

  const RU_SUBJECT_NEUTRAL_ADVERBS = new Set([
    'быстро', 'хорошо', 'плохо', 'просто', 'можно', 'нужно', 'надо', 'долго', 'много', 'мало',
    'трудно', 'сложно', 'легко', 'важно', 'интересно', 'приятно', 'точно', 'обычно', 'срочно',
    'давно', 'поздно', 'рано', 'тихо', 'громко', 'сильно', 'слабо', 'равно', 'верно', 'явно',
    'странно', 'страшно', 'больно', 'холодно', 'тепло', 'жарко', 'темно', 'светло', 'видно',
    'слышно', 'понятно', 'известно', 'возможно', 'невозможно', 'обязательно', 'желательно',
    'особенно', 'примерно', 'наверно', 'наверное', 'конечно', 'действительно', 'случайно',
    'спокойно', 'аккуратно', 'нормально', 'отлично', 'прекрасно', 'ужасно', 'удобно', 'полезно',
    'опасно', 'безопасно', 'бесплатно', 'дорого', 'дешево', 'круто', 'классно', 'смешно',
    'грустно', 'скучно', 'обидно', 'стыдно', 'жалко', 'весело', 'тяжело', 'высоко', 'низко',
    'далеко', 'близко', 'глубоко', 'широко', 'резко', 'четко', 'мягко', 'жестко', 'редко', 'часто'
  ]);

  const RU_EXACT_PREDICATE_AGREE = Object.freeze({
    был: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    была: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    было: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    были: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    стал: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    стала: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    стало: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    стали: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    мог: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    могла: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    могло: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    могли: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    смог: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    смогла: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    смогло: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    смогли: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    пошел: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    пошла: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    пошло: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    пошли: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    пришел: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    пришла: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    пришло: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    пришли: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    ушел: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    ушла: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    ушло: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    ушли: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    вышел: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    вышла: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    вышло: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    вышли: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    прошел: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    прошла: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    прошло: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    прошли: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    должен: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    должна: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    должно: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    должны: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    готов: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    готова: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    готово: { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG },
    готовы: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    нужен: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    нужна: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    нужны: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL },
    рад: { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG },
    рада: { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG },
    рады: { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL }
  });

  const RU_PAST_VOWEL_L_RE = /[аяиеуыо]л(?:а|о|и)?$/;

  function classifyRuPredicateAgreement(raw, folded, ruMorph) {
    if (!folded || folded.length < 3) return null;
    if (Object.prototype.hasOwnProperty.call(RU_EXACT_PREDICATE_AGREE, folded)) {
      return RU_EXACT_PREDICATE_AGREE[folded];
    }
    if (RU_SUBJECT_NEUTRAL_ADVERBS.has(folded)) return null;

    // 1. Возвратные глаголы прошедшего времени (-лся/-лась/-лось/-лись)
    if (folded.length >= 5) {
      if (folded.endsWith('лся')) return { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG };
      if (folded.endsWith('лась')) return { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG };
      if (folded.endsWith('лось')) return { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG };
      if (folded.endsWith('лись')) return { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL };
    }

    // Не трогаем слова, которые являются существительными или полными прилагательными
    if (analyzeRuNominalWord(raw, folded, ruMorph)) {
      return null;
    }

    // 2. Невозвратные глаголы прошедшего времени (-ал/-ил/-ел/-ул/-ыл/-ол + а/о/и)
    if (folded.length >= 4 && RU_PAST_VOWEL_L_RE.test(folded)) {
      const last = folded[folded.length - 1];
      if (last === 'л') return { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG };
      if (last === 'а') return { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG };
      if (last === 'о') return { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG };
      if (last === 'и') return { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL };
    }

    // 3. Краткие страдательные причастия и краткие прилагательные (-ен/-ан/-ян/-т/-ов/-н + а/о/ы)
    if (folded.length >= 4) {
      const last = folded[folded.length - 1];
      let base = folded;
      let agree = { genderMask: RU_GENDER_M, numberMask: RU_NUM_SG };
      if (last === 'а') {
        base = folded.slice(0, -1);
        agree = { genderMask: RU_GENDER_F, numberMask: RU_NUM_SG };
      } else if (last === 'о') {
        base = folded.slice(0, -1);
        agree = { genderMask: RU_GENDER_N, numberMask: RU_NUM_SG };
      } else if (last === 'ы') {
        base = folded.slice(0, -1);
        agree = { genderMask: RU_GENDER_ALL, numberMask: RU_NUM_PL };
      }

      if (base.length >= 3) {
        if (base.endsWith('ен') || base.endsWith('ан') || base.endsWith('ян')) {
          if (
            ruMorph.adjMap.has(base + 'ный') ||
            (base.length >= 5 && base.endsWith('ен') && ruMorph.adjMap.has(base.slice(0, -2) + 'ный')) ||
            (base.length >= 5 && /(?:лен|шен|чен|жен|щен|нен|тен|ден|вен|мен|рен|сен|зен)$/.test(base))
          ) {
            return agree;
          }
        }
        if (base.endsWith('т') || base.endsWith('ов')) {
          if (ruMorph.adjMap.has(base + 'ый')) {
            return agree;
          }
        }
        if (last !== 'н' && base.endsWith('н') && base.length >= 4) {
          if (ruMorph.adjMap.has(base + 'ый')) {
            return agree;
          }
        }
      }
    }

    return null;
  }

  function scoreRuSlotAgreement(candidateWord, targetSlot, ruMorph) {
    if (!candidateWord || !targetSlot || !ruMorph) return 1;
    const raw = String(candidateWord).trim().toLowerCase();
    const folded = foldRuYo(raw);
    if (!folded || folded.length < 2 || !/[а-я]/.test(folded)) return 1;

    if (targetSlot.source === 'subject') {
      const pred = classifyRuPredicateAgreement(raw, folded, ruMorph);
      if (!pred) return 1;
      const numMatch = (pred.numberMask & targetSlot.subjectNumberMask) !== 0;
      const genMatch = pred.numberMask === RU_NUM_PL || (pred.genderMask & targetSlot.subjectGenderMask) !== 0;
      return numMatch && genMatch ? 3.2 : 0.22;
    }

    if (targetSlot.source === 'rel_clause') {
      if (Object.prototype.hasOwnProperty.call(RU_REL_KOTORYJ_FORMS, folded)) {
        const kf = RU_REL_KOTORYJ_FORMS[folded];
        const plMatch = kf.alsoPl && (targetSlot.relNumberMask & RU_NUM_PL) !== 0;
        const numMatch = (kf.numberMask & targetSlot.relNumberMask) !== 0;
        const genMatch = kf.numberMask === RU_NUM_PL || (kf.genderMask & targetSlot.relGenderMask) !== 0;
        return plMatch || (numMatch && genMatch) ? (kf.isBase ? 4.8 : 2.3) : 0.22;
      }
      if (RU_POST_COMMA_CONJUNCTIONS.has(folded)) {
        return 1.35;
      }
      return 1;
    }

    if (targetSlot.isInfinitive && RU_UNAMBIGUOUS_VERB_TAIL_RE.test(folded) && /(?:ть|ти|чь|ться|тись|чься)$/.test(folded)) {
      if (!ruMorph.nounMap.has(folded)) {
        return 2.35;
      }
    }

    if (targetSlot.prevIsAdj && (RU_MORPH_DETERMINERS[raw] || RU_MORPH_DETERMINERS[folded])) {
      return 0.03;
    }
    if (targetSlot.prevIsAdj || targetSlot.source === 'num') {
      if (
        RU_NON_NOMINAL_FUNC_WORDS.has(raw) ||
        RU_NON_NOMINAL_FUNC_WORDS.has(folded) ||
        RU_PERSONAL_OBLIQUE_PRONOUNS.has(raw) ||
        RU_PERSONAL_OBLIQUE_PRONOUNS.has(folded) ||
        Object.prototype.hasOwnProperty.call(RU_MORPH_PREPS, folded)
      ) {
        return 0.06;
      }
    } else if (targetSlot.source === 'prep') {
      if (
        ((RU_NON_NOMINAL_FUNC_WORDS.has(raw) || RU_NON_NOMINAL_FUNC_WORDS.has(folded)) &&
          !RU_PREP_ALLOWED_FUNC_WORDS.has(folded)) ||
        Object.prototype.hasOwnProperty.call(RU_EXACT_PREDICATE_AGREE, folded) ||
        (Object.prototype.hasOwnProperty.call(RU_MORPH_PREPS, folded) &&
          folded !== 'из-за' &&
          folded !== 'из-под')
      ) {
        return 0.08;
      }
    } else if (targetSlot.source === 'verb' && targetSlot.caseMask === RU_CASE_NOM) {
      if (RU_PERSONAL_OBLIQUE_PRONOUNS.has(raw) || RU_PERSONAL_OBLIQUE_PRONOUNS.has(folded)) {
        return 0.15;
      }
      if (RU_SUBJECT_NEUTRAL_ADVERBS.has(folded) || folded === 'домой') {
        return 0.42;
      }
    }

    const analyses = analyzeRuNominalWord(raw, folded, ruMorph);

    if (targetSlot.blocksVerb && !analyses) {
      if (lookupRuVerb(folded, ruMorph) || (folded.length >= 5 && RU_UNAMBIGUOUS_VERB_TAIL_RE.test(folded))) {
        return 0.25;
      }
    }

    if (!analyses) {
      // Эвристическая оценка падежа для современных/пользовательских существительных вне ru_morph.bin.gz (промпт/промптом, таска/таску)
      if (
        folded.length >= 4 &&
        /^[а-я]+$/.test(folded) &&
        targetSlot.readings &&
        targetSlot.readings.length > 0 &&
        !RU_NON_NOMINAL_FUNC_WORDS.has(folded) &&
        !lookupRuVerb(folded, ruMorph) &&
        !(folded.length >= 5 && RU_UNAMBIGUOUS_VERB_TAIL_RE.test(folded))
      ) {
        let hReadings = null;
        if (folded.length >= 5 && (folded.endsWith('ами') || folded.endsWith('ями'))) {
          hReadings = [mkReading(RU_CASE_INS, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)];
        } else if (folded.length >= 5 && (folded.endsWith('ах') || folded.endsWith('ях'))) {
          hReadings = [mkReading(RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)];
        } else if (folded.length >= 5 && (folded.endsWith('ам') || folded.endsWith('ям'))) {
          hReadings = [mkReading(RU_CASE_DAT, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)];
        } else if (folded.length >= 5 && (folded.endsWith('ов') || folded.endsWith('ев'))) {
          hReadings = [mkReading(RU_CASE_GEN, RU_GENDER_ALL, RU_NUM_PL, RU_ANIM_ALL)];
        } else if (folded.length >= 5 && (folded.endsWith('ом') || folded.endsWith('ем'))) {
          hReadings = [mkReading(RU_CASE_INS, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)];
        } else if (folded.length >= 5 && (folded.endsWith('ой') || folded.endsWith('ей'))) {
          hReadings = [mkReading(RU_CASE_INS, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)];
        } else if (folded.endsWith('у') || folded.endsWith('ю')) {
          hReadings = [
            mkReading(RU_CASE_ACC, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL),
            mkReading(RU_CASE_DAT, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)
          ];
        } else if (folded.length >= 5 && folded.endsWith('е')) {
          hReadings = [
            mkReading(RU_CASE_PRE, RU_GENDER_ALL, RU_NUM_SG, RU_ANIM_ALL),
            mkReading(RU_CASE_DAT, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL)
          ];
        } else if (folded.endsWith('а') || folded.endsWith('я')) {
          hReadings = [
            mkReading(RU_CASE_NOM, RU_GENDER_F, RU_NUM_SG, RU_ANIM_ALL),
            mkReading(RU_CASE_GEN, RU_GENDER_M | RU_GENDER_N, RU_NUM_SG, RU_ANIM_ALL)
          ];
        } else if (/[бвгджзклмнпрстфхцчшщй]$/.test(folded)) {
          hReadings = [mkReading(RU_CASE_NOM | RU_CASE_ACC, RU_GENDER_M, RU_NUM_SG, RU_ANIM_INAN)];
        }
        if (hReadings) {
          let hPrimary = false;
          let hAny = false;
          for (let i = 0; i < hReadings.length; i += 1) {
            const a = hReadings[i];
            for (let j = 0; j < targetSlot.readings.length; j += 1) {
              const r = targetSlot.readings[j];
              if ((a.caseMask & r.caseMask) && (a.numberMask & r.numberMask) && (a.genderMask & r.genderMask)) {
                hAny = true;
                if (targetSlot.primaryCase && (a.caseMask & targetSlot.primaryCase)) {
                  hPrimary = true;
                }
              }
            }
          }
          if (hPrimary) return 1.65;
          if (hAny) return 1.25;
          if (targetSlot.strength === 'strong' && targetSlot.expectsNominal) return 0.55;
        }
      }
      return 1;
    }

    let matchedLoc2 = false;
    let matchedPrimary = false;
    let matchedNounPrimary = false;
    let matchedSecondary = false;
    for (let i = 0; i < analyses.length; i += 1) {
      const a = analyses[i];
      for (let j = 0; j < targetSlot.readings.length; j += 1) {
        const r = targetSlot.readings[j];
        if (
          (a.caseMask & r.caseMask) &&
          (a.numberMask & r.numberMask) &&
          (a.genderMask & r.genderMask) &&
          (a.animMask & r.animMask)
        ) {
          if (a.isLoc2 && targetSlot.useLoc2) {
            const loc2Lemma = a.lemmaIdx >= 0 ? ruMorph.nounLemmas[a.lemmaIdx] : '';
            if (loc2Lemma && RU_TRUE_LOC2_LEMMAS.has(loc2Lemma)) {
              matchedLoc2 = true;
              matchedPrimary = true;
              if (a.pos === 'noun') matchedNounPrimary = true;
            } else {
              matchedSecondary = true;
            }
          } else if (targetSlot.primaryCase && (a.caseMask & targetSlot.primaryCase)) {
            matchedPrimary = true;
            if (a.pos === 'noun') matchedNounPrimary = true;
          } else {
            matchedSecondary = true;
          }
        }
      }
    }

    if (matchedLoc2) {
      return targetSlot.source === 'intersect' ? 2.85 : 2.55;
    }
    if (matchedPrimary) {
      if (targetSlot.source === 'intersect') return 2.85;
      if (targetSlot.source === 'prep' || targetSlot.source === 'num' || targetSlot.source === 'adj' || targetSlot.source === 'det') {
        return 2.2;
      }
      if (targetSlot.source === 'verb' && !(targetSlot.caseMask & (RU_CASE_NOM | RU_CASE_ACC))) {
        if (matchedNounPrimary) {
          return targetSlot.primaryCase === RU_CASE_DAT ? 5.2 : 3.4;
        }
        return 1.6;
      }
      return 1.85;
    }
    if (matchedSecondary) {
      return targetSlot.source === 'intersect' ? 2.1 : 1.55;
    }

    // Не совпало ни одно чтение известного существительного/прилагательного
    if (targetSlot.strength === 'strong') return 0.22;
    if (targetSlot.strength === 'medium') return 0.42;
    return 0.78;
  }

  const RU_MORPH_AC_STRICT_PREPS = new Set([
    'без', 'для', 'до', 'из', 'изо', 'от', 'ото', 'после',
    'около', 'кроме', 'вместо', 'насчет', 'ради', 'среди', 'вокруг', 'мимо', 'против', 'у',
    'ввиду', 'вследствие', 'вдоль', 'возле', 'внутри', 'вне', 'напротив', 'поверх', 'посреди',
    'сверх', 'путем', 'посредством', 'из-за', 'из-под',
    'к', 'ко', 'благодаря', 'вопреки', 'согласно', 'навстречу', 'подобно', 'наперекор',
    'при', 'об', 'обо', 'над', 'надо', 'перед', 'передо', 'между',
    'про', 'через', 'сквозь'
  ]);

  const RU_MORPH_AC_DOUBLE_PREPS = new Set(['в', 'во', 'на', 'за', 'под', 'подо']);

  const RU_MORPH_AC_EXCLUDE_WORDS = new Set([
    'завтра', 'сегодня', 'вчера', 'пора', 'правда', 'класс', 'ладно', 'супер',
    'тема', 'база', 'жиза', 'имба', 'чилл', 'хайп', 'вайб', 'кринж', 'рофл'
  ]);

  const RU_MORPH_AC_DURATION_ACC_LEMMAS = new Set([
    'год', 'месяц', 'неделя', 'день', 'час', 'минута', 'секунда',
    'сутки', 'утро', 'вечер', 'ночь', 'лето', 'зима', 'весна', 'осень'
  ]);

  // Partitive genitive is possible with allocation of an unspecified amount.
  const RU_MORPH_AC_PARTITIVE_VERBS = new Set(['уделять', 'уделить', 'приносить', 'принести']);

  const RU_MORPH_AC_FIXED_COLLOCATIONS = Object.freeze({
    внести: { вклад: RU_CASE_ACC },
    вносить: { вклад: RU_CASE_ACC },
    уделить: { внимание: RU_CASE_ACC },
    уделять: { внимание: RU_CASE_ACC },
    обратить: { внимание: RU_CASE_ACC },
    обращать: { внимание: RU_CASE_ACC },
    проявить: { забота: RU_CASE_ACC, интерес: RU_CASE_ACC },
    проявлять: { забота: RU_CASE_ACC, интерес: RU_CASE_ACC },
    иметь: { значение: RU_CASE_ACC },
    одержать: { победа: RU_CASE_ACC },
    одерживать: { победа: RU_CASE_ACC },
    принести: { польза: RU_CASE_ACC },
    приносить: { польза: RU_CASE_ACC },
    потерпеть: { поражение: RU_CASE_ACC },
    терпеть: { поражение: RU_CASE_ACC },
    оказать: { услуга: RU_CASE_ACC, помощь: RU_CASE_ACC, влияние: RU_CASE_ACC, поддержка: RU_CASE_ACC },
    оказывать: { услуга: RU_CASE_ACC, помощь: RU_CASE_ACC, влияние: RU_CASE_ACC, поддержка: RU_CASE_ACC },
    достичь: { успех: RU_CASE_GEN },
    достигать: { успех: RU_CASE_GEN },
    добиться: { успех: RU_CASE_GEN },
    принимать: { участие: RU_CASE_ACC, решение: RU_CASE_ACC },
    принять: { участие: RU_CASE_ACC, решение: RU_CASE_ACC },
    сыграть: { роль: RU_CASE_ACC },
    играть: { роль: RU_CASE_ACC },
    задать: { вопрос: RU_CASE_ACC },
    задавать: { вопрос: RU_CASE_ACC },
    выразить: { благодарность: RU_CASE_ACC },
    выражать: { благодарность: RU_CASE_ACC },
    получить: { поддержка: RU_CASE_ACC, результат: RU_CASE_ACC },
    сделать: { вывод: RU_CASE_ACC, выбор: RU_CASE_ACC },
    делать: { вывод: RU_CASE_ACC, выбор: RU_CASE_ACC }
  });

  function resolveStrictMorphAutocorrectSlot(prev2Lower, prevLower, ruMorph) {
    if (!prevLower || !ruMorph) return null;
    const prevFolded = foldRuYo(prevLower);
    const prev2Folded = prev2Lower ? foldRuYo(prev2Lower) : '';

    const slot = inferRuTargetSlot(prev2Lower, prevLower, ruMorph);
    if (!slot || !slot.readings || slot.readings.length === 0 || !slot.caseMask) return null;
    const hasUniqueCase = (slot.caseMask & (slot.caseMask - 1)) === 0;

    if (slot.source === 'prep') {
      if (RU_MORPH_AC_STRICT_PREPS.has(prevFolded)) {
        return hasUniqueCase ? slot : null;
      }
      if ((prevFolded === 'с' || prevFolded === 'со') && slot.caseMask === (RU_CASE_INS | RU_CASE_GEN)) {
        return slot;
      }
      if (
        prevFolded === 'о' &&
        hasUniqueCase &&
        (!prev2Folded || (typeof RU_O_PREP_PREV2 !== 'undefined' && RU_O_PREP_PREV2.has(prev2Lower)))
      ) {
        return slot;
      }
      if (RU_MORPH_AC_DOUBLE_PREPS.has(prevFolded) && prev2Folded && hasUniqueCase) {
        return slot;
      }
      return null;
    }

    if (hasUniqueCase && slot.prevIsAdj && slot.strength === 'strong' && slot.readings.length === 1) {
      return slot;
    }

    return null;
  }

  function canTriggerRuMorphCaseAutocorrectFast(prev2Lower, prevLower, normQuery, ruMorph) {
    if (!ruMorph || !prevLower || !normQuery || normQuery.length < 3) return false;
    const c0 = normQuery.charCodeAt(0);
    if (c0 < 1072 || c0 > 1105) return false;
    if (!ruMorph.nounMap.has(normQuery)) {
      if (!/^[а-я]+$/.test(normQuery)) return false;
      const analysesFast = analyzeRuNominalWord(normQuery, normQuery, ruMorph);
      if (!analysesFast) return false;
      let hasNoun = false;
      for (let i = 0; i < analysesFast.length; i += 1) {
        if (analysesFast[i].pos === 'noun') {
          hasNoun = true;
          break;
        }
      }
      if (!hasNoun) return false;
    }
    return Boolean(resolveStrictMorphAutocorrectSlot(prev2Lower, prevLower, ruMorph));
  }

  function getRuMorphCaseAutocorrectCandidate(index, prev2Lower, prevLower, lowerQuery, normQuery, opts, ctx, foldCfg) {
    const context = ctx || {};
    const ruMorph = context.ruMorph;
    if (!index || !ruMorph || !prevLower || !lowerQuery || !normQuery || normQuery.length < 3) {
      return null;
    }
    const settings = context.settings || {};
    const aggressiveness = (opts && opts.aggressiveness) || settings.autocorrectAggressiveness || 'normal';
    if (aggressiveness === 'soft') return null;

    if (!/^[а-яё]+$/.test(lowerQuery)) return null;
    const folded = foldRuYo(lowerQuery);
    if (RU_MORPH_AC_EXCLUDE_WORDS.has(folded) || RU_MORPH_AC_EXCLUDE_WORDS.has(lowerQuery)) return null;

    const yoMode = (opts && opts.yoMode) || settings.yoMode || 'force';
    const hyphenSupport = opts && opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    if (isInUserDict(lowerQuery, normQuery, yoMode, context)) return null;
    if (isIgnored(lowerQuery, context.ignoredWordsSet)) return null;
    if (typeof isProtectedSlangWord === 'function' && isProtectedSlangWord(lowerQuery, normQuery, opts, context)) return null;
    if (typeof isAutocorrectSuppressed === 'function' && isAutocorrectSuppressed(lowerQuery, null, context)) return null;

    // Не исправляем служебные слова, предлоги, детерминативы, числительные, глаголы и прилагательные
    if (
      Object.prototype.hasOwnProperty.call(RU_MORPH_PREPS, folded) ||
      RU_MORPH_DETERMINERS[lowerQuery] ||
      RU_MORPH_DETERMINERS[folded] ||
      resolveRuNumeralEntry(folded) ||
      RU_NON_NOMINAL_FUNC_WORDS.has(lowerQuery) ||
      RU_NON_NOMINAL_FUNC_WORDS.has(folded) ||
      ruMorph.adjMap.has(folded) ||
      lookupRuVerb(folded, ruMorph)
    ) {
      return null;
    }

    const analyses = analyzeRuNominalWord(lowerQuery, folded, ruMorph);
    if (!analyses) return null;
    let lemmaIdx = -1;
    let hasSg = false;
    let hasPl = false;
    let inputCases = 0;
    let ambiguousLemma = false;
    for (let i = 0; i < analyses.length; i += 1) {
      const a = analyses[i];
      if (a.pos === 'adj') return null;
      if (a.pos !== 'noun' || a.lemmaIdx < 0) continue;
      if (lemmaIdx < 0) lemmaIdx = a.lemmaIdx;
      else if (lemmaIdx !== a.lemmaIdx) ambiguousLemma = true;
      if (a.numberMask & RU_NUM_SG) hasSg = true;
      if (a.numberMask & RU_NUM_PL) hasPl = true;
      inputCases |= a.caseMask;
    }
    if (lemmaIdx < 0) return null;
    const meta = ruMorph.nounMeta[lemmaIdx];
    if ((meta & 32) !== 0) return null;
    const lemma = ruMorph.nounLemmas[lemmaIdx];
    if (!lemma) return null;

    const prevFolded = foldRuYo(prevLower);
    const slot = resolveStrictMorphAutocorrectSlot(prev2Lower, prevLower, ruMorph);
    let collocCase = 0;
    if (
      prevFolded &&
      Object.prototype.hasOwnProperty.call(RU_MORPH_AC_FIXED_COLLOCATIONS, prevFolded)
    ) {
      const collocMap = RU_MORPH_AC_FIXED_COLLOCATIONS[prevFolded];
      if (Object.prototype.hasOwnProperty.call(collocMap, lemma)) {
        collocCase = collocMap[lemma];
      }
    }
    if (!slot && !collocCase) return null;

    // Не трогаем слово, если оно уже грамматически совместимо со слотом предлога
    if (slot && scoreRuSlotAgreement(lowerQuery, slot, ruMorph) >= 0.5) return null;

    let targetCase = collocCase;
    const targetNumberMask = hasSg === hasPl ? RU_NUM_ALL : hasPl ? RU_NUM_PL : RU_NUM_SG;
    let targetSource = 'colloc';
    let useLoc2 = false;
    if (collocCase) {
      // A verb governs case, not number. A single compatible reading
      // suffices, even for forms like "роли" (gen.sg / acc.pl).
      if (ambiguousLemma || targetNumberMask === RU_NUM_ALL || (inputCases & collocCase)) return null;
      if (collocCase === RU_CASE_ACC && (inputCases & RU_CASE_GEN)) {
        // Negation may scope over a modal + infinitive ("не смог получить").
        const prev3 = String(opts?.prev3Word || '').trim().toLowerCase();
        if (prev2Lower === 'не' || prev2Lower === 'нельзя' || prev3 === 'не' ||
            RU_MORPH_AC_PARTITIVE_VERBS.has(prevFolded)) return null;
      }
    } else {
      targetCase = slot.caseMask;
      if (prevFolded === 'с' || prevFolded === 'со') {
        // Duration and comparisons ("с неделю", "размером с дом").
        if ((inputCases & RU_CASE_ACC) && (!(inputCases & RU_CASE_NOM) ||
            RU_MORPH_AC_DURATION_ACC_LEMMAS.has(lemma) || prev2Lower === 'размером' ||
            prev2Lower === 'ростом' || prev2Lower === 'величиной')) return null;
        targetCase = RU_CASE_INS;
      }
      // Without a speech/thought governor, contact with a surface takes
      // the accusative ("о стену", "об угол").
      if ((prevFolded === 'о' || prevFolded === 'об' || prevFolded === 'обо') &&
          (inputCases & RU_CASE_ACC) && !RU_O_PREP_PREV2.has(prev2Lower)) return null;
      targetSource = slot.source;
      useLoc2 = Boolean(slot.useLoc2);
    }

    const targetSlot = {
      caseMask: targetCase,
      primaryCase: targetCase,
      genderMask: RU_GENDER_ALL,
      numberMask: targetNumberMask,
      animacyHint: RU_ANIM_ALL,
      readings: [mkReading(targetCase, RU_GENDER_ALL, targetNumberMask, RU_ANIM_ALL)],
      blocksVerb: true,
      expectsNominal: true,
      preferPl: (meta & 16) !== 0,
      useLoc2,
      strength: 'strong',
      source: targetSource
    };
    if (collocCase && scoreRuSlotAgreement(lowerQuery, targetSlot, ruMorph) >= 0.5) return null;

    // Не исправляем, если исходная пара (prev, word) уже встречается в корпусных/пользовательских биграммах или триграммах
    const existingCtx = getContextMatchInfo(
      prev2Lower,
      prevLower,
      lowerQuery,
      normQuery,
      context,
      foldCfg,
      index.activeLangSet
    );
    if (existingCtx) return null;

    const inflected = inflectRuToSlot(
      lemma,
      targetSlot,
      ruMorph,
      index,
      foldCfg,
      { yoMode, hyphenSupport, maxForms: targetNumberMask === RU_NUM_ALL ? 4 : 2 },
      context
    );
    if (!inflected || inflected.length === 0) return null;

    let targetWord = '';
    let ent = null;
    for (let i = 0; i < inflected.length; i += 1) {
      const candWord = inflected[i];
      if (!candWord || candWord === lowerQuery) continue;
      const candFolded = foldRuYo(candWord.toLowerCase());
      if (!candFolded || candFolded === folded) continue;
      const candEnt = validateRuWordEntryInIndex(candFolded, index, foldCfg, { yoMode, hyphenSupport }, context);
      if (!candEnt || candEnt.freq < 30 || candEnt.word === lowerQuery) continue;
      targetWord = candWord;
      ent = candEnt;
      break;
    }
    if (!targetWord || !ent) return null;
    const targetFolded = foldRuYo(ent.word.toLowerCase());

    // Проверяем, что отличается только падежное окончание (общий стем >= 3 букв, diff суффикса <= 2/3)
    const minLen = Math.min(folded.length, targetFolded.length);
    let lcp = 0;
    while (lcp < minLen && folded[lcp] === targetFolded[lcp]) {
      lcp += 1;
    }
    if (lcp < 3) return null;
    if (folded.length - lcp > 2 || targetFolded.length - lcp > 3) return null;
    if (typeof isAutocorrectSuppressed === 'function' && isAutocorrectSuppressed(lowerQuery, ent.word, context)) {
      return null;
    }

    return { word: ent.word, freq: ent.freq, reason: 'context' };
  }
  const NEURAL_LM_MAGIC_0 = 84; // 'T'
  const NEURAL_LM_MAGIC_1 = 57; // '9'
  const NEURAL_LM_MAGIC_2 = 78; // 'N'
  const NEURAL_LM_MAGIC_3 = 76; // 'L'
  const NEURAL_LM_VERSION = 1;
  const NEURAL_LM_HEADER_SIZE = 48;
  const NEURAL_MAX_SEQ_LEN = 9;
  const NEURAL_ROPE_BASE = 1000.0;
  const NEURAL_CTX_CACHE_CAP = 64;
  const NEURAL_KV_CACHE_CAP = 16;
  const NEURAL_SINGLE_CHAR_WORDS = new Set(['в', 'и', 'с', 'к', 'о', 'у', 'я', 'а', 'a', 'i']);

  const NEURAL_TOKEN_PAD = 0;
  const NEURAL_TOKEN_UNK = 1;
  const NEURAL_TOKEN_BOS = 2;
  const NEURAL_TOKEN_COMMA = 3;
  const NEURAL_TOKEN_NUM = 4;

  const NEURAL_IS_LITTLE_ENDIAN = (function () {
    const buf = new ArrayBuffer(2);
    new DataView(buf).setInt16(0, 256, true);
    return new Int16Array(buf)[0] === 256;
  })();

  const NEURAL_TOPIC_STOPWORDS = new Set([
    // RU
    'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'всё',
    'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'ко', 'у', 'же', 'вы', 'за', 'бы', 'по',
    'только', 'ее', 'её', 'мне', 'было', 'вот', 'от', 'меня', 'еще', 'ещё', 'нет', 'о', 'об',
    'из', 'ему', 'теперь', 'когда', 'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни',
    'быть', 'был', 'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там', 'потом',
    'себя', 'ничего', 'ей', 'может', 'они', 'тут', 'где', 'есть', 'надо', 'ней', 'для', 'мы',
    'тебя', 'их', 'чем', 'была', 'сам', 'чтоб', 'без', 'будто', 'чего', 'раз', 'тоже', 'себе',
    'под', 'будет', 'ж', 'тогда', 'кто', 'этот', 'того', 'потому', 'этого', 'какой', 'совсем',
    'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее', 'неё', 'сейчас',
    'были', 'куда', 'зачем', 'всех', 'никогда', 'можно', 'при', 'наконец', 'два', 'другой',
    'хоть', 'после', 'над', 'больше', 'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них',
    'какая', 'много', 'разве', 'три', 'эту', 'моя', 'впрочем', 'хорошо', 'свою', 'этой',
    'перед', 'иногда', 'лучше', 'чуть', 'том', 'нельзя', 'такой', 'им', 'более', 'всегда',
    'конечно', 'всю', 'между', 'это', 'очень', 'просто', 'нужно', 'буду', 'будем', 'будешь',
    // EN
    'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on',
    'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we',
    'say', 'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their',
    'what', 'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when',
    'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'your',
    'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only',
    'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our',
    'well', 'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give', 'most', 'us',
    'is', 'are', 'was', 'were', 'been', 'being', 'has', 'had', 'did', 'does', 'very', 'really',
    'much', 'more', 'too', 'here', 'should', 'may', 'might', 'must', 'am', 'still', 'such'
  ]);

  function neuralBuildRopeTables(maxSeq, headDim) {
    const half = headDim >> 1;
    const cos = new Float32Array(maxSeq * half);
    const sin = new Float32Array(maxSeq * half);
    for (let p = 0; p < maxSeq; p += 1) {
      const base = p * half;
      for (let j = 0; j < half; j += 1) {
        const invFreq = Math.pow(NEURAL_ROPE_BASE, (-2.0 * j) / headDim);
        const angle = p * invFreq;
        cos[base + j] = Math.cos(angle);
        sin[base + j] = Math.sin(angle);
      }
    }
    return { cos, sin, half };
  }

  function neuralReadF32Array(dv, ab, baseOffset, offset, count) {
    const byteOff = baseOffset + offset;
    let out;
    if (NEURAL_IS_LITTLE_ENDIAN && (byteOff & 3) === 0) {
      out = new Float32Array(count);
      out.set(new Float32Array(ab, byteOff, count));
    } else {
      out = new Float32Array(count);
      for (let i = 0; i < count; i += 1) {
        out[i] = dv.getFloat32(offset + i * 4, true);
      }
    }
    return { arr: out, nextOffset: offset + count * 4 };
  }

  function neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, rows, cols) {
    const scRes = neuralReadF32Array(dv, ab, baseOffset, offset, rows);
    const scales = scRes.arr;
    const qStart = scRes.nextOffset;
    const qLen = rows * cols;
    const qView = new Int8Array(ab, baseOffset + qStart, qLen);
    const mat = new Float32Array(qLen);
    const limit4 = cols - 3;
    for (let r = 0; r < rows; r += 1) {
      const s = scales[r];
      const rowOff = r * cols;
      let c = 0;
      for (; c < limit4; c += 4) {
        mat[rowOff + c] = qView[rowOff + c] * s;
        mat[rowOff + c + 1] = qView[rowOff + c + 1] * s;
        mat[rowOff + c + 2] = qView[rowOff + c + 2] * s;
        mat[rowOff + c + 3] = qView[rowOff + c + 3] * s;
      }
      for (; c < cols; c += 1) {
        mat[rowOff + c] = qView[rowOff + c] * s;
      }
    }
    const nextOffset = qStart + ((qLen + 3) & ~3);
    return { mat, nextOffset };
  }

  function neuralBuildPrefixBucketsForLang(model, langId) {
    const isRu = langId === 'ru';
    const start = isRu ? model.specialCount : model.specialCount + model.ruCount;
    const end = isRu ? model.specialCount + model.ruCount : model.vocabSize;
    const words = model.words;
    const P1_CAP = 160;
    const P2_CAP = 384;
    const p1Temp = new Map();
    const p2Temp = new Map();

    for (let id = start; id < end; id += 1) {
      const w = words[id];
      if (!w || w.length < 2) continue;
      const c1 = w[0];
      let b1 = p1Temp.get(c1);
      if (!b1) {
        p1Temp.set(c1, [id]);
      } else if (b1.length < P1_CAP) {
        b1.push(id);
      }
      const c2 = w.slice(0, 2);
      let b2 = p2Temp.get(c2);
      if (!b2) {
        p2Temp.set(c2, [id]);
      } else if (b2.length < P2_CAP) {
        b2.push(id);
      }
    }

    const BucketArray = model.vocabSize <= 65535 && typeof Uint16Array === 'function' ? Uint16Array : Int32Array;
    const p1 = new Map();
    for (const [k, list] of p1Temp.entries()) p1.set(k, new BucketArray(list));
    const p2 = new Map();
    for (const [k, list] of p2Temp.entries()) p2.set(k, new BucketArray(list));

    if (isRu) {
      model.ruByPrefix1 = p1;
      model.ruByPrefix2 = p2;
    } else {
      model.enByPrefix1 = p1;
      model.enByPrefix2 = p2;
    }
  }

  function parseNeuralLmHeader(dv, byteLength) {
    if (
      dv.getUint8(0) !== NEURAL_LM_MAGIC_0 ||
      dv.getUint8(1) !== NEURAL_LM_MAGIC_1 ||
      dv.getUint8(2) !== NEURAL_LM_MAGIC_2 ||
      dv.getUint8(3) !== NEURAL_LM_MAGIC_3
    ) {
      return null;
    }
    const version = dv.getUint16(4, true);
    const dim = dv.getUint16(6, true);
    const ffnDim = dv.getUint16(8, true);
    const numLayers = dv.getUint16(10, true);
    const numHeads = dv.getUint16(12, true);
    const topicHiddenDim = dv.getUint16(14, true);
    const vocabSize = dv.getInt32(16, true);
    const specialCount = dv.getInt32(20, true);
    const ruCount = dv.getInt32(24, true);
    const enCount = dv.getInt32(28, true);
    const wordsByteLen = dv.getInt32(32, true);
    const wordsPaddedLen = dv.getInt32(36, true);
    const denseByteLen = dv.getInt32(40, true);
    const logitScale = dv.getFloat32(44, true);

    if (
      version !== NEURAL_LM_VERSION ||
      dim < 16 ||
      dim > 512 ||
      (dim & 3) !== 0 ||
      ffnDim < 16 ||
      ffnDim > 2048 ||
      (ffnDim & 3) !== 0 ||
      numLayers < 1 ||
      numLayers > 6 ||
      numHeads < 1 ||
      numHeads > 16 ||
      dim % numHeads !== 0 ||
      ((dim / numHeads) & 1) !== 0 ||
      topicHiddenDim < 8 ||
      topicHiddenDim > 512 ||
      (topicHiddenDim & 3) !== 0 ||
      vocabSize <= 0 ||
      specialCount < 5 ||
      ruCount < 0 ||
      enCount < 0 ||
      specialCount + ruCount + enCount !== vocabSize ||
      wordsByteLen < 0 ||
      wordsPaddedLen < wordsByteLen ||
      denseByteLen <= 0 ||
      !Number.isFinite(logitScale) ||
      logitScale <= 0
    ) {
      return null;
    }

    const biasSectionBytes = 4 + ((vocabSize * 2 + 3) & ~3);
    const embScaleBytes = vocabSize * 4;
    const embQBytes = vocabSize * dim;
    const expectedTotal =
      NEURAL_LM_HEADER_SIZE +
      wordsPaddedLen +
      embScaleBytes +
      biasSectionBytes +
      embQBytes +
      denseByteLen;
    if (expectedTotal !== byteLength) return null;

    return {
      version,
      dim,
      ffnDim,
      numLayers,
      numHeads,
      topicHiddenDim,
      vocabSize,
      specialCount,
      ruCount,
      enCount,
      wordsByteLen,
      wordsPaddedLen,
      denseByteLen,
      logitScale,
      embQBytes
    };
  }

  function parseNeuralLmVocabBias(dv, ab, baseOffset, offset, vocabSize) {
    const biasScale = dv.getFloat32(offset, true);
    let nextOff = offset + 4;
    const vocabBias = new Float32Array(vocabSize);
    const biasByteOff = baseOffset + nextOff;
    if (NEURAL_IS_LITTLE_ENDIAN && (biasByteOff & 1) === 0) {
      const i16View = new Int16Array(ab, biasByteOff, vocabSize);
      const lim4 = vocabSize - 3;
      let i = 0;
      for (; i < lim4; i += 4) {
        vocabBias[i] = i16View[i] * biasScale;
        vocabBias[i + 1] = i16View[i + 1] * biasScale;
        vocabBias[i + 2] = i16View[i + 2] * biasScale;
        vocabBias[i + 3] = i16View[i + 3] * biasScale;
      }
      for (; i < vocabSize; i += 1) {
        vocabBias[i] = i16View[i] * biasScale;
      }
    } else {
      for (let i = 0; i < vocabSize; i += 1) {
        vocabBias[i] = dv.getInt16(nextOff + i * 2, true) * biasScale;
      }
    }
    nextOff += (vocabSize * 2 + 3) & ~3;
    return { vocabBias, nextOffset: nextOff };
  }

  function parseNeuralLmDenseWeights(dv, ab, baseOffset, startOffset, header) {
    const { dim, ffnDim, numLayers, topicHiddenDim, denseByteLen } = header;
    let offset = startOffset;

    let r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
    const wIn = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bIn = r.arr;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const normIn = r.arr;
    offset = r.nextOffset;

    const layers = new Array(numLayers);
    for (let l = 0; l < numLayers; l += 1) {
      r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
      const ln1 = r.arr;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wq = r.mat;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wk = r.mat;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wv = r.mat;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wo = r.mat;
      offset = r.nextOffset;
      r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
      const ln2 = r.arr;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, ffnDim, dim);
      const w1 = r.mat;
      offset = r.nextOffset;
      r = neuralReadF32Array(dv, ab, baseOffset, offset, ffnDim);
      const b1 = r.arr;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, ffnDim);
      const w2 = r.mat;
      offset = r.nextOffset;
      r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
      const b2 = r.arr;
      offset = r.nextOffset;
      layers[l] = { ln1, wq, wk, wv, wo, ln2, w1, b1, w2, b2 };
    }

    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const lnSeq = r.arr;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const lnTopic = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, topicHiddenDim, dim);
    const wt1 = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, topicHiddenDim);
    const bt1 = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, topicHiddenDim);
    const wt2 = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bt2 = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim * 2);
    const wg = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bg = r.arr;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const lnOut = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
    const wOut = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bOut = r.arr;
    offset = r.nextOffset;

    if (offset - startOffset !== denseByteLen) return null;
    return { wIn, bIn, normIn, layers, lnSeq, lnTopic, wt1, bt1, wt2, bt2, wg, bg, lnOut, wOut, bOut };
  }

  function createNeuralLmScratch(dim, ffnDim, topicHiddenDim) {
    return {
      embBuf: new Float32Array(dim),
      x: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      u: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      q: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      k: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      v: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      attnOut: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      projTmp: new Float32Array(dim),
      ffnMid: new Float32Array(ffnDim),
      scores: new Float32Array(NEURAL_MAX_SEQ_LEN),
      hLast: new Float32Array(dim),
      topicEmb: new Float32Array(dim),
      topicNorm: new Float32Array(dim),
      topicMid: new Float32Array(topicHiddenDim),
      topicVec: new Float32Array(dim),
      gateIn: new Float32Array(dim * 2),
      gateOut: new Float32Array(dim),
      outNorm: new Float32Array(dim)
    };
  }

  function parseNeuralLmBuffer(rawBuf) {
    if (!rawBuf || typeof rawBuf.byteLength !== 'number') return null;
    const hasBacking = rawBuf.buffer && typeof rawBuf.byteOffset === 'number';
    const ab = hasBacking ? rawBuf.buffer : rawBuf;
    const baseOffset = hasBacking ? rawBuf.byteOffset : 0;
    const byteLength = rawBuf.byteLength;
    if (byteLength < NEURAL_LM_HEADER_SIZE) return null;

    const dv = new DataView(ab, baseOffset, byteLength);
    const header = parseNeuralLmHeader(dv, byteLength);
    if (!header) return null;

    const {
      version, dim, ffnDim, numLayers, numHeads, topicHiddenDim,
      vocabSize, specialCount, ruCount, enCount, wordsByteLen, wordsPaddedLen, logitScale, embQBytes
    } = header;

    let offset = NEURAL_LM_HEADER_SIZE;
    const wordsBytes = new Uint8Array(ab, baseOffset + offset, wordsByteLen);
    const wordsText = decodeMorphUtf8Bytes(wordsBytes);
    offset += wordsPaddedLen;

    const words = wordsText.split('\n');
    if (words.length !== vocabSize) return null;

    const ruIndexMap = new Map();
    const enIndexMap = new Map();
    const ruStart = specialCount;
    const enStart = specialCount + ruCount;
    for (let i = ruStart; i < enStart; i += 1) {
      const w = words[i];
      if (w) ruIndexMap.set(w, i);
    }
    for (let i = enStart; i < vocabSize; i += 1) {
      const w = words[i];
      if (w) enIndexMap.set(w, i);
    }

    const scRead = neuralReadF32Array(dv, ab, baseOffset, offset, vocabSize);
    const embScales = scRead.arr;
    offset = scRead.nextOffset;

    const biasRead = parseNeuralLmVocabBias(dv, ab, baseOffset, offset, vocabSize);
    const vocabBias = biasRead.vocabBias;
    offset = biasRead.nextOffset;

    const embQ = new Int8Array(embQBytes);
    embQ.set(new Int8Array(ab, baseOffset + offset, embQBytes));
    offset += embQBytes;

    const dense = parseNeuralLmDenseWeights(dv, ab, baseOffset, offset, header);
    if (!dense) return null;

    const headDim = dim / numHeads;
    const rope = neuralBuildRopeTables(NEURAL_MAX_SEQ_LEN, headDim);
    const scratch = createNeuralLmScratch(dim, ffnDim, topicHiddenDim);

    return {
      version,
      dim,
      ffnDim,
      numLayers,
      numHeads,
      headDim,
      invSqrtHeadDim: 1.0 / Math.sqrt(headDim),
      topicHiddenDim,
      vocabSize,
      specialCount,
      ruCount,
      enCount,
      logitScale,
      words,
      ruIndexMap,
      enIndexMap,
      ruByPrefix1: null,
      ruByPrefix2: null,
      enByPrefix1: null,
      enByPrefix2: null,
      embScales,
      vocabBias,
      embQ,
      ...dense,
      rope,
      scratch,
      ctxCache: new Map(),
      kvCache: new Map()
    };
  }

  function clearNeuralContextCache(model) {
    if (model && model.ctxCache) {
      model.ctxCache.clear();
    }
    if (model && model.kvCache) {
      model.kvCache.clear();
    }
  }

  function neuralRmsNorm(src, srcOff, gamma, dst, dstOff, dim) {
    let sumSq = 0.0;
    for (let i = 0; i < dim; i += 4) {
      const a = src[srcOff + i];
      const b = src[srcOff + i + 1];
      const c = src[srcOff + i + 2];
      const d = src[srcOff + i + 3];
      sumSq += a * a + b * b + c * c + d * d;
    }
    const invRms = 1.0 / Math.sqrt(sumSq / dim + 1e-6);
    for (let i = 0; i < dim; i += 4) {
      dst[dstOff + i] = src[srcOff + i] * invRms * gamma[i];
      dst[dstOff + i + 1] = src[srcOff + i + 1] * invRms * gamma[i + 1];
      dst[dstOff + i + 2] = src[srcOff + i + 2] * invRms * gamma[i + 2];
      dst[dstOff + i + 3] = src[srcOff + i + 3] * invRms * gamma[i + 3];
    }
  }

  // Мономорфный 4-строчный блочный matvec без bias (4x меньше чтений x[] из памяти)
  function neuralMatVecNoBias(mat, rows, cols, x, xOff, out, outOff) {
    for (let r = 0; r < rows; r += 4) {
      let o0 = r * cols;
      let o1 = o0 + cols;
      let o2 = o1 + cols;
      let o3 = o2 + cols;
      let s0 = 0.0;
      let s1 = 0.0;
      let s2 = 0.0;
      let s3 = 0.0;
      for (let c = 0; c < cols; c += 4) {
        const x0 = x[xOff + c];
        const x1 = x[xOff + c + 1];
        const x2 = x[xOff + c + 2];
        const x3 = x[xOff + c + 3];
        s0 += mat[o0] * x0 + mat[o0 + 1] * x1 + mat[o0 + 2] * x2 + mat[o0 + 3] * x3;
        s1 += mat[o1] * x0 + mat[o1 + 1] * x1 + mat[o1 + 2] * x2 + mat[o1 + 3] * x3;
        s2 += mat[o2] * x0 + mat[o2 + 1] * x1 + mat[o2 + 2] * x2 + mat[o2 + 3] * x3;
        s3 += mat[o3] * x0 + mat[o3 + 1] * x1 + mat[o3 + 2] * x2 + mat[o3 + 3] * x3;
        o0 += 4;
        o1 += 4;
        o2 += 4;
        o3 += 4;
      }
      out[outOff + r] = s0;
      out[outOff + r + 1] = s1;
      out[outOff + r + 2] = s2;
      out[outOff + r + 3] = s3;
    }
  }

  // Мономорфный 4-строчный блочный matvec с bias
  function neuralMatVecBias(mat, rows, cols, x, xOff, bias, out, outOff) {
    for (let r = 0; r < rows; r += 4) {
      let o0 = r * cols;
      let o1 = o0 + cols;
      let o2 = o1 + cols;
      let o3 = o2 + cols;
      let s0 = bias[r];
      let s1 = bias[r + 1];
      let s2 = bias[r + 2];
      let s3 = bias[r + 3];
      for (let c = 0; c < cols; c += 4) {
        const x0 = x[xOff + c];
        const x1 = x[xOff + c + 1];
        const x2 = x[xOff + c + 2];
        const x3 = x[xOff + c + 3];
        s0 += mat[o0] * x0 + mat[o0 + 1] * x1 + mat[o0 + 2] * x2 + mat[o0 + 3] * x3;
        s1 += mat[o1] * x0 + mat[o1 + 1] * x1 + mat[o1 + 2] * x2 + mat[o1 + 3] * x3;
        s2 += mat[o2] * x0 + mat[o2 + 1] * x1 + mat[o2 + 2] * x2 + mat[o2 + 3] * x3;
        s3 += mat[o3] * x0 + mat[o3 + 1] * x1 + mat[o3 + 2] * x2 + mat[o3 + 3] * x3;
        o0 += 4;
        o1 += 4;
        o2 += 4;
        o3 += 4;
      }
      out[outOff + r] = s0;
      out[outOff + r + 1] = s1;
      out[outOff + r + 2] = s2;
      out[outOff + r + 3] = s3;
    }
  }

  function neuralApplyRopeInPlace(vec, vecOff, pos, numHeads, headDim, rope) {
    const half = rope.half;
    const trigOff = pos * half;
    const cos = rope.cos;
    const sin = rope.sin;
    for (let h = 0; h < numHeads; h += 1) {
      const hOff = vecOff + h * headDim;
      for (let j = 0; j < half; j += 1) {
        const idx0 = hOff + (j << 1);
        const x0 = vec[idx0];
        const x1 = vec[idx0 + 1];
        const c = cos[trigOff + j];
        const s = sin[trigOff + j];
        vec[idx0] = x0 * c - x1 * s;
        vec[idx0 + 1] = x0 * s + x1 * c;
      }
    }
  }

  function neuralDecodeEmbeddingRow(model, tokenId, dst) {
    const dim = model.dim;
    const scale = model.embScales[tokenId];
    const embQ = model.embQ;
    const rowOff = tokenId * dim;
    for (let i = 0; i < dim; i += 4) {
      dst[i] = embQ[rowOff + i] * scale;
      dst[i + 1] = embQ[rowOff + i + 1] * scale;
      dst[i + 2] = embQ[rowOff + i + 2] * scale;
      dst[i + 3] = embQ[rowOff + i + 3] * scale;
    }
  }

  function lookupNeuralWordId(model, rawWord, langId, ruMorph) {
    if (!model || !rawWord) return null;
    const w = String(rawWord).trim().toLowerCase();
    if (!w) return null;

    if (/^\d+(?:[.,:/-]\d+)*$/.test(w)) {
      return { id: NEURAL_TOKEN_NUM, isLemmaFallback: false };
    }

    const c0 = w.charCodeAt(0);
    const isCyr = (c0 >= 1072 && c0 <= 1103) || c0 === 1105;
    const isLat = c0 >= 97 && c0 <= 122;
    const isRu = isCyr ? true : (isLat ? false : langId === 'ru');
    if (isRu) {
      const folded = foldRuYo(w);
      const exactId = model.ruIndexMap.get(folded);
      if (exactId !== undefined) {
        return { id: exactId, isLemmaFallback: false };
      }
      if (ruMorph && typeof analyzeRuNominalWord === 'function') {
        const an = analyzeRuNominalWord(w, folded, ruMorph);
        if (an && an.length > 0) {
          for (let i = 0; i < an.length; i += 1) {
            const r = an[i];
            let lemma = '';
            if (r.pos === 'noun' && r.lemmaIdx >= 0) {
              lemma = ruMorph.nounLemmas[r.lemmaIdx];
            } else if (r.pos === 'adj' && r.lemmaIdx >= 0) {
              lemma = ruMorph.adjLemmas[r.lemmaIdx];
            }
            if (lemma) {
              const lid = model.ruIndexMap.get(lemma);
              if (lid !== undefined) {
                return { id: lid, isLemmaFallback: true };
              }
            }
          }
        }
      }
      return null;
    }

    const enId = model.enIndexMap.get(w);
    if (enId !== undefined) {
      return { id: enId, isLemmaFallback: false };
    }
    if (w.length >= 5) {
      let base = '';
      if (w.endsWith('ies') && w.length >= 5) base = w.slice(0, -3) + 'y';
      else if (w.endsWith('es') && w.length >= 5) base = w.slice(0, -2);
      else if (w.endsWith('s') && !w.endsWith('ss')) base = w.slice(0, -1);
      else if (w.endsWith('ing') && w.length >= 6) base = w.slice(0, -3);
      else if (w.endsWith('ed') && w.length >= 5) base = w.slice(0, -2);
      if (base) {
        const bid = model.enIndexMap.get(base);
        if (bid !== undefined) {
          return { id: bid, isLemmaFallback: true };
        }
        if (w.endsWith('ing') || w.endsWith('ed')) {
          const bidE = model.enIndexMap.get(base + 'e');
          if (bidE !== undefined) {
            return { id: bidE, isLemmaFallback: true };
          }
        }
      }
    }
    return null;
  }

  function buildNeuralContextIds(model, leftWords, prevPunct, prevClauseWord, isBOS, langId, ruMorph) {
    if (!model) return null;
    const rawTokens = [];
    if (prevPunct === ',') {
      if (Array.isArray(leftWords) && leftWords.length > 0) {
        const startC = Math.max(0, leftWords.length - 6);
        for (let i = startC; i < leftWords.length; i += 1) {
          if (leftWords[i]) rawTokens.push(leftWords[i]);
        }
      } else if (prevClauseWord) {
        rawTokens.push(prevClauseWord);
      }
      rawTokens.push(',');
    } else if (Array.isArray(leftWords) && leftWords.length > 0) {
      const start = Math.max(0, leftWords.length - (NEURAL_MAX_SEQ_LEN - 1));
      for (let i = start; i < leftWords.length; i += 1) {
        const tok = leftWords[i];
        if (tok) rawTokens.push(tok);
      }
    }

    const ids = [];
    const prependBos = Boolean(isBOS) && rawTokens.length < NEURAL_MAX_SEQ_LEN && prevPunct !== ',';
    if (prependBos) {
      ids.push(NEURAL_TOKEN_BOS);
    }

    let knownCount = 0;
    for (let i = 0; i < rawTokens.length && ids.length < NEURAL_MAX_SEQ_LEN; i += 1) {
      const t = rawTokens[i];
      if (t === ',') {
        ids.push(NEURAL_TOKEN_COMMA);
        knownCount += 1;
        continue;
      }
      const hit = lookupNeuralWordId(model, t, langId, ruMorph);
      if (hit) {
        ids.push(hit.id);
        if (hit.id >= model.specialCount) knownCount += 1;
      } else {
        ids.push(NEURAL_TOKEN_UNK);
      }
    }

    if (ids.length === 0) return null;
    if (knownCount === 0 && !isBOS) return null;
    return ids;
  }

  // Причинный прогон 2-слойного трансформера с инкрементальным KV-кэшем по префиксу tokenIds
  function neuralRunTransformerWithKvCache(model, tokenIds, seqLen, bypassCache) {
    const dim = model.dim;
    const ffnDim = model.ffnDim;
    const numHeads = model.numHeads;
    const headDim = model.headDim;
    const invSqrtHeadDim = model.invSqrtHeadDim;
    const numLayers = model.numLayers;
    const s = model.scratch;
    const canKv = !bypassCache && Boolean(model.kvCache);

    let fullKey = '';
    let prefixLen = 0;
    let prefixEntry = null;
    if (canKv) {
      fullKey = String(tokenIds[0]);
      for (let i = 1; i < seqLen; i += 1) fullKey += ',' + tokenIds[i];
      const exact = model.kvCache.get(fullKey);
      if (exact) {
        model.kvCache.delete(fullKey);
        model.kvCache.set(fullKey, exact);
        s.hLast.set(exact.hLast);
        return;
      }
      for (let pLen = seqLen - 1; pLen >= 1; pLen -= 1) {
        let pKey = String(tokenIds[0]);
        for (let i = 1; i < pLen; i += 1) pKey += ',' + tokenIds[i];
        const hit = model.kvCache.get(pKey);
        if (hit) {
          prefixLen = pLen;
          prefixEntry = hit;
          break;
        }
      }
    }

    const embStart = prefixEntry ? prefixLen : 0;
    for (let t = embStart; t < seqLen; t += 1) {
      neuralDecodeEmbeddingRow(model, tokenIds[t], s.embBuf);
      neuralMatVecBias(model.wIn, dim, dim, s.embBuf, 0, model.bIn, s.projTmp, 0);
      neuralRmsNorm(s.projTmp, 0, model.normIn, s.x, t * dim, dim);
    }

    const newKs = canKv ? new Array(numLayers) : null;
    const newVs = canKv ? new Array(numLayers) : null;
    const pElems = prefixLen * dim;

    for (let l = 0; l < numLayers; l += 1) {
      const layer = model.layers[l];
      const isLastLayer = l === numLayers - 1;
      const qStart = isLastLayer ? seqLen - 1 : embStart;

      if (prefixEntry) {
        s.k.set(prefixEntry.ks[l], 0);
        s.v.set(prefixEntry.vs[l], 0);
      }

      for (let t = embStart; t < seqLen; t += 1) {
        const off = t * dim;
        neuralRmsNorm(s.x, off, layer.ln1, s.u, off, dim);
        neuralMatVecNoBias(layer.wk, dim, dim, s.u, off, s.k, off);
        neuralMatVecNoBias(layer.wv, dim, dim, s.u, off, s.v, off);
        neuralApplyRopeInPlace(s.k, off, t, numHeads, headDim, model.rope);
        if (t >= qStart) {
          neuralMatVecNoBias(layer.wq, dim, dim, s.u, off, s.q, off);
          neuralApplyRopeInPlace(s.q, off, t, numHeads, headDim, model.rope);
        }
      }

      if (canKv) {
        const kSnap = new Float32Array(seqLen * dim);
        const vSnap = new Float32Array(seqLen * dim);
        if (prefixEntry && pElems > 0) {
          kSnap.set(prefixEntry.ks[l], 0);
          vSnap.set(prefixEntry.vs[l], 0);
        }
        kSnap.set(s.k.subarray(pElems, seqLen * dim), pElems);
        vSnap.set(s.v.subarray(pElems, seqLen * dim), pElems);
        newKs[l] = kSnap;
        newVs[l] = vSnap;
      }

      for (let t = qStart; t < seqLen; t += 1) {
        const tOff = t * dim;
        for (let h = 0; h < numHeads; h += 1) {
          const qhOff = tOff + h * headDim;
          let maxScore = -1e30;
          for (let j = 0; j <= t; j += 1) {
            const khOff = j * dim + h * headDim;
            let dot = 0.0;
            for (let d = 0; d < headDim; d += 4) {
              dot +=
                s.q[qhOff + d] * s.k[khOff + d] +
                s.q[qhOff + d + 1] * s.k[khOff + d + 1] +
                s.q[qhOff + d + 2] * s.k[khOff + d + 2] +
                s.q[qhOff + d + 3] * s.k[khOff + d + 3];
            }
            const sc = dot * invSqrtHeadDim;
            s.scores[j] = sc;
            if (sc > maxScore) maxScore = sc;
          }

          let expSum = 0.0;
          for (let j = 0; j <= t; j += 1) {
            const e = Math.exp(s.scores[j] - maxScore);
            s.scores[j] = e;
            expSum += e;
          }
          const invSum = 1.0 / (expSum || 1.0);

          const outHOff = tOff + h * headDim;
          for (let d = 0; d < headDim; d += 4) {
            s.attnOut[outHOff + d] = 0.0;
            s.attnOut[outHOff + d + 1] = 0.0;
            s.attnOut[outHOff + d + 2] = 0.0;
            s.attnOut[outHOff + d + 3] = 0.0;
          }
          for (let j = 0; j <= t; j += 1) {
            const w = s.scores[j] * invSum;
            const vhOff = j * dim + h * headDim;
            for (let d = 0; d < headDim; d += 4) {
              s.attnOut[outHOff + d] += w * s.v[vhOff + d];
              s.attnOut[outHOff + d + 1] += w * s.v[vhOff + d + 1];
              s.attnOut[outHOff + d + 2] += w * s.v[vhOff + d + 2];
              s.attnOut[outHOff + d + 3] += w * s.v[vhOff + d + 3];
            }
          }
        }

        // Wo + Residual
        neuralMatVecNoBias(layer.wo, dim, dim, s.attnOut, tOff, s.projTmp, 0);
        for (let d = 0; d < dim; d += 4) {
          s.x[tOff + d] += s.projTmp[d];
          s.x[tOff + d + 1] += s.projTmp[d + 1];
          s.x[tOff + d + 2] += s.projTmp[d + 2];
          s.x[tOff + d + 3] += s.projTmp[d + 3];
        }

        // Pre-LN2 + SiLU FFN + Residual
        neuralRmsNorm(s.x, tOff, layer.ln2, s.u, tOff, dim);
        neuralMatVecBias(layer.w1, ffnDim, dim, s.u, tOff, layer.b1, s.ffnMid, 0);
        for (let f = 0; f < ffnDim; f += 1) {
          const z = s.ffnMid[f];
          s.ffnMid[f] = z / (1.0 + Math.exp(-z));
        }
        neuralMatVecBias(layer.w2, dim, ffnDim, s.ffnMid, 0, layer.b2, s.projTmp, 0);
        for (let d = 0; d < dim; d += 4) {
          s.x[tOff + d] += s.projTmp[d];
          s.x[tOff + d + 1] += s.projTmp[d + 1];
          s.x[tOff + d + 2] += s.projTmp[d + 2];
          s.x[tOff + d + 3] += s.projTmp[d + 3];
        }
      }
    }

    const lastOff = (seqLen - 1) * dim;
    neuralRmsNorm(s.x, lastOff, model.lnSeq, s.hLast, 0, dim);

    if (canKv && fullKey) {
      if (model.kvCache.size >= NEURAL_KV_CACHE_CAP) {
        const oldest = model.kvCache.keys().next().value;
        model.kvCache.delete(oldest);
      }
      model.kvCache.set(fullKey, {
        len: seqLen,
        ks: newKs,
        vs: newVs,
        hLast: new Float32Array(s.hLast)
      });
    }
  }

  function computeNeuralContextQuery(model, tokenIds, topicWords, langId, ruMorph, opts) {
    if (!model || !tokenIds || tokenIds.length === 0) return null;
    const seqLen = Math.min(tokenIds.length, NEURAL_MAX_SEQ_LEN);

    const topicIds = [];
    if (Array.isArray(topicWords) && topicWords.length > 0) {
      const seenTopic = new Set();
      const cap = Math.min(topicWords.length, 20);
      for (let i = 0; i < cap && topicIds.length < 10; i += 1) {
        const rawT = String(topicWords[i] || '').trim().toLowerCase();
        if (!rawT || rawT.length < 3 || NEURAL_TOPIC_STOPWORDS.has(rawT)) continue;
        const foldedT = (rawT.charCodeAt(0) >= 1072 || rawT.charCodeAt(0) === 1105) ? foldRuYo(rawT) : rawT;
        if (NEURAL_TOPIC_STOPWORDS.has(foldedT)) continue;
        const hit = lookupNeuralWordId(model, rawT, langId, ruMorph);
        if (hit && hit.id >= model.specialCount && !seenTopic.has(hit.id)) {
          seenTopic.add(hit.id);
          topicIds.push(hit.id);
        }
      }
    }

    const bypassCache = Boolean(opts && opts.bypassCache);
    let cacheKey = '';
    if (!bypassCache && model.ctxCache) {
      cacheKey = langId + '|' + tokenIds.slice(0, seqLen).join(',') + '|' + topicIds.join(',');
      const cached = model.ctxCache.get(cacheKey);
      if (cached) {
        model.ctxCache.delete(cacheKey);
        model.ctxCache.set(cacheKey, cached);
        return cached;
      }
    }

    const dim = model.dim;
    const s = model.scratch;

    neuralRunTransformerWithKvCache(model, tokenIds, seqLen, bypassCache);

    // 4. Ветка тематического контекста документа (если переданы topicWords)
    if (topicIds.length > 0) {
      for (let d = 0; d < dim; d += 4) {
        s.topicEmb[d] = 0.0;
        s.topicEmb[d + 1] = 0.0;
        s.topicEmb[d + 2] = 0.0;
        s.topicEmb[d + 3] = 0.0;
      }
      const tCount = topicIds.length;
      const embQ = model.embQ;
      const embScales = model.embScales;
      for (let i = 0; i < tCount; i += 1) {
        const tid = topicIds[i];
        const sc = embScales[tid];
        const rowOff = tid * dim;
        for (let d = 0; d < dim; d += 4) {
          s.topicEmb[d] += embQ[rowOff + d] * sc;
          s.topicEmb[d + 1] += embQ[rowOff + d + 1] * sc;
          s.topicEmb[d + 2] += embQ[rowOff + d + 2] * sc;
          s.topicEmb[d + 3] += embQ[rowOff + d + 3] * sc;
        }
      }
      const invT = 1.0 / tCount;
      for (let d = 0; d < dim; d += 4) {
        s.topicEmb[d] *= invT;
        s.topicEmb[d + 1] *= invT;
        s.topicEmb[d + 2] *= invT;
        s.topicEmb[d + 3] *= invT;
      }

      neuralRmsNorm(s.topicEmb, 0, model.lnTopic, s.topicNorm, 0, dim);
      neuralMatVecBias(model.wt1, model.topicHiddenDim, dim, s.topicNorm, 0, model.bt1, s.topicMid, 0);
      for (let f = 0; f < model.topicHiddenDim; f += 1) {
        const z = s.topicMid[f];
        s.topicMid[f] = z / (1.0 + Math.exp(-z));
      }
      neuralMatVecBias(model.wt2, dim, model.topicHiddenDim, s.topicMid, 0, model.bt2, s.topicVec, 0);

      for (let d = 0; d < dim; d += 4) {
        s.gateIn[d] = s.hLast[d];
        s.gateIn[d + 1] = s.hLast[d + 1];
        s.gateIn[d + 2] = s.hLast[d + 2];
        s.gateIn[d + 3] = s.hLast[d + 3];
        s.gateIn[dim + d] = s.topicVec[d];
        s.gateIn[dim + d + 1] = s.topicVec[d + 1];
        s.gateIn[dim + d + 2] = s.topicVec[d + 2];
        s.gateIn[dim + d + 3] = s.topicVec[d + 3];
      }
      neuralMatVecBias(model.wg, dim, dim * 2, s.gateIn, 0, model.bg, s.gateOut, 0);
      for (let d = 0; d < dim; d += 1) {
        const g = 1.0 / (1.0 + Math.exp(-s.gateOut[d]));
        s.hLast[d] += g * s.topicVec[d];
      }
    }

    // 5. Раздельная выходная проекция W_out(RMSNorm(h_fused)) + b_out
    neuralRmsNorm(s.hLast, 0, model.lnOut, s.outNorm, 0, dim);
    const queryOut = new Float32Array(dim);
    neuralMatVecBias(model.wOut, dim, dim, s.outNorm, 0, model.bOut, queryOut, 0);

    if (model.logitScale !== 1.0) {
      const ls = model.logitScale;
      for (let d = 0; d < dim; d += 4) {
        queryOut[d] *= ls;
        queryOut[d + 1] *= ls;
        queryOut[d + 2] *= ls;
        queryOut[d + 3] *= ls;
      }
    }

    if (!bypassCache && model.ctxCache && cacheKey) {
      if (model.ctxCache.size >= NEURAL_CTX_CACHE_CAP) {
        const oldest = model.ctxCache.keys().next().value;
        model.ctxCache.delete(oldest);
      }
      model.ctxCache.set(cacheKey, queryOut);
    }

    return queryOut;
  }

  function scoreNeuralWordWithQuery(model, queryVec, word, langId, ruMorph, biasWeight) {
    if (!model || !queryVec || !word) return NaN;
    const hit = lookupNeuralWordId(model, word, langId, ruMorph);
    if (!hit || hit.id < model.specialCount) return NaN;
    const id = hit.id;
    const dim = model.dim;
    const embQ = model.embQ;
    const rowOff = id * dim;
    let acc0 = 0.0;
    let acc1 = 0.0;
    let acc2 = 0.0;
    let acc3 = 0.0;
    for (let d = 0; d < dim; d += 4) {
      acc0 += queryVec[d] * embQ[rowOff + d];
      acc1 += queryVec[d + 1] * embQ[rowOff + d + 1];
      acc2 += queryVec[d + 2] * embQ[rowOff + d + 2];
      acc3 += queryVec[d + 3] * embQ[rowOff + d + 3];
    }
    const bw = biasWeight === undefined ? 1.0 : biasWeight;
    let logit = (acc0 + acc1 + acc2 + acc3) * model.embScales[id] + model.vocabBias[id] * bw;
    if (hit.isLemmaFallback) {
      logit -= 0.45;
    }
    return logit;
  }

  function scoreNeuralCandidates(model, queryVec, candidates, langId, ruMorph, biasWeight) {
    const n = Array.isArray(candidates) ? candidates.length : 0;
    const out = new Float32Array(n);
    if (!model || !queryVec || n === 0) {
      for (let i = 0; i < n; i += 1) out[i] = NaN;
      return out;
    }
    for (let i = 0; i < n; i += 1) {
      const cand = candidates[i];
      if (!cand || cand.indexOf(' ') !== -1) {
        out[i] = NaN;
      } else {
        out[i] = scoreNeuralWordWithQuery(model, queryVec, cand, langId, ruMorph, biasWeight);
      }
    }
    return out;
  }

  function findNeuralPrefixCandidates(model, queryVec, normPrefix, langId, topK, biasWeight) {
    if (!model || !queryVec || !normPrefix) return [];
    const len = normPrefix.length;
    if (len < 1 || len > 2) return [];
    const isRu = langId === 'ru';
    if (isRu && !model.ruByPrefix1) {
      neuralBuildPrefixBucketsForLang(model, 'ru');
    } else if (!isRu && !model.enByPrefix1) {
      neuralBuildPrefixBucketsForLang(model, 'en');
    }
    const bucketMap = isRu
      ? (len === 1 ? model.ruByPrefix1 : model.ruByPrefix2)
      : (len === 1 ? model.enByPrefix1 : model.enByPrefix2);
    if (!bucketMap) return [];
    const bucket = bucketMap.get(normPrefix);
    if (!bucket || bucket.length === 0) return [];

    const kCap = Math.max(1, Math.min(Number(topK) || 6, 16));
    const dim = model.dim;
    const embQ = model.embQ;
    const embScales = model.embScales;
    const vocabBias = model.vocabBias;
    const words = model.words;
    const bw = biasWeight === undefined ? 1.0 : biasWeight;

    const topIds = new Int32Array(kCap);
    const topScores = new Float32Array(kCap);
    let filled = 0;
    let minVal = -1e30;
    let minPos = 0;

    for (let i = 0; i < bucket.length; i += 1) {
      const id = bucket[i];
      const w = words[id];
      if (!w || w.length <= len) continue;
      const rowOff = id * dim;
      let acc0 = 0.0;
      let acc1 = 0.0;
      let acc2 = 0.0;
      let acc3 = 0.0;
      for (let d = 0; d < dim; d += 4) {
        acc0 += queryVec[d] * embQ[rowOff + d];
        acc1 += queryVec[d + 1] * embQ[rowOff + d + 1];
        acc2 += queryVec[d + 2] * embQ[rowOff + d + 2];
        acc3 += queryVec[d + 3] * embQ[rowOff + d + 3];
      }
      const logit = (acc0 + acc1 + acc2 + acc3) * embScales[id] + vocabBias[id] * bw;

      if (filled < kCap) {
        topIds[filled] = id;
        topScores[filled] = logit;
        if (filled === 0 || logit < minVal) {
          minVal = logit;
          minPos = filled;
        }
        filled += 1;
      } else if (logit > minVal) {
        topIds[minPos] = id;
        topScores[minPos] = logit;
        minVal = topScores[0];
        minPos = 0;
        for (let m = 1; m < kCap; m += 1) {
          if (topScores[m] < minVal) {
            minVal = topScores[m];
            minPos = m;
          }
        }
      }
    }

    const out = [];
    for (let i = 0; i < filled; i += 1) {
      out.push({ word: words[topIds[i]], id: topIds[i], logit: topScores[i] });
    }
    out.sort((a, b) => b.logit - a.logit);
    return out;
  }

  function findNeuralNextWordCandidates(model, queryVec, langId, topK, scanLimit, excludeSet, extraBiasFn) {
    if (!model || !queryVec) return [];
    const isRu = langId === 'ru';
    const start = isRu ? model.specialCount : model.specialCount + model.ruCount;
    const langEnd = isRu ? model.specialCount + model.ruCount : model.vocabSize;
    const cap = Math.max(200, Math.min(Number(scanLimit) || 2400, langEnd - start));
    const end = start + cap;
    const kCap = Math.max(1, Math.min(Number(topK) || 6, 16));

    const dim = model.dim;
    const embQ = model.embQ;
    const embScales = model.embScales;
    const vocabBias = model.vocabBias;
    const words = model.words;
    const hasExtraBias = typeof extraBiasFn === 'function';

    const topIds = new Int32Array(kCap);
    const topScores = new Float32Array(kCap);
    let filled = 0;
    let minVal = -1e30;
    let minPos = 0;

    for (let id = start; id < end; id += 1) {
      const w = words[id];
      if (!w || (w.length < 2 && !NEURAL_SINGLE_CHAR_WORDS.has(w))) continue;
      if (excludeSet && excludeSet.has(w)) continue;
      const rowOff = id * dim;
      let acc0 = 0.0;
      let acc1 = 0.0;
      let acc2 = 0.0;
      let acc3 = 0.0;
      for (let d = 0; d < dim; d += 4) {
        acc0 += queryVec[d] * embQ[rowOff + d];
        acc1 += queryVec[d + 1] * embQ[rowOff + d + 1];
        acc2 += queryVec[d + 2] * embQ[rowOff + d + 2];
        acc3 += queryVec[d + 3] * embQ[rowOff + d + 3];
      }
      let logit = (acc0 + acc1 + acc2 + acc3) * embScales[id] + vocabBias[id];
      if (hasExtraBias) {
        logit += extraBiasFn(w, id);
      }

      if (filled < kCap) {
        topIds[filled] = id;
        topScores[filled] = logit;
        if (filled === 0 || logit < minVal) {
          minVal = logit;
          minPos = filled;
        }
        filled += 1;
      } else if (logit > minVal) {
        topIds[minPos] = id;
        topScores[minPos] = logit;
        minVal = topScores[0];
        minPos = 0;
        for (let m = 1; m < kCap; m += 1) {
          if (topScores[m] < minVal) {
            minVal = topScores[m];
            minPos = m;
          }
        }
      }
    }

    const out = [];
    for (let i = 0; i < filled; i += 1) {
      out.push({ word: words[topIds[i]], id: topIds[i], logit: topScores[i] });
    }
    out.sort((a, b) => b.logit - a.logit);
    return out;
  }

  function computeNeuralRerankMultipliers(logits, maxBoost, minPenalty, zScale) {
    const n = logits ? logits.length : 0;
    const mults = new Float32Array(n);
    for (let i = 0; i < n; i += 1) mults[i] = 1.0;
    if (n < 2) return mults;

    let validCount = 0;
    let sum = 0.0;
    for (let i = 0; i < n; i += 1) {
      const v = logits[i];
      if (Number.isFinite(v)) {
        validCount += 1;
        sum += v;
      }
    }
    if (validCount < 2) return mults;

    const mean = sum / validCount;
    let varSum = 0.0;
    for (let i = 0; i < n; i += 1) {
      const v = logits[i];
      if (Number.isFinite(v)) {
        const d = v - mean;
        varSum += d * d;
      }
    }
    const std = Math.sqrt(varSum / validCount);
    if (std < 0.12) return mults;

    // Масштабно-инвариантный z-скор + учёт реальной уверенности (разброса логитов)
    const hi = maxBoost || 3.2;
    const lo = minPenalty || 0.48;
    const logHi = Math.log(hi);
    const logLo = Math.log(lo);
    const denom = Math.max(0.75, std);
    const gain = zScale !== undefined ? zScale : 1.0;

    for (let i = 0; i < n; i += 1) {
      const v = logits[i];
      if (!Number.isFinite(v)) continue;
      const z = ((v - mean) / denom) * gain;
      const clampedZ = z > 2.4 ? 2.4 : z < -2.2 ? -2.2 : z;
      const logMult = clampedZ >= 0 ? (clampedZ / 2.4) * logHi : (-clampedZ / 2.2) * logLo;
      mults[i] = Math.exp(logMult);
    }
    return mults;
  }

  function ensureNeuralSemanticIso(view, langId) {
    if (!view || !view.isNeuralView || !view.model) return null;
    const isRu = langId === 'ru';
    if (!isRu && langId !== 'en') return null;
    const existing = isRu ? view._ruIso : view._enIso;
    if (existing) return existing;

    const model = view.model;
    const dim = model.dim;
    const embQ = model.embQ;
    const start = isRu ? model.specialCount : model.specialCount + model.ruCount;
    const count = isRu ? model.ruCount : model.enCount;
    if (!(count > 0) || !(dim > 0)) return null;

    const invRaw = new Float32Array(count);
    const mean = new Float32Array(dim);
    const lim4 = dim - 3;

    for (let idx = 0; idx < count; idx += 1) {
      const o = (start + idx) * dim;
      let ns = 0.0;
      let d = 0;
      for (; d < lim4; d += 4) {
        const a = embQ[o + d];
        const b = embQ[o + d + 1];
        const c = embQ[o + d + 2];
        const e = embQ[o + d + 3];
        ns += a * a + b * b + c * c + e * e;
      }
      for (; d < dim; d += 1) {
        const a = embQ[o + d];
        ns += a * a;
      }
      const ir = 1.0 / Math.sqrt(ns > 1e-9 ? ns : 1.0);
      invRaw[idx] = ir;
      d = 0;
      for (; d < lim4; d += 4) {
        mean[d] += embQ[o + d] * ir;
        mean[d + 1] += embQ[o + d + 1] * ir;
        mean[d + 2] += embQ[o + d + 2] * ir;
        mean[d + 3] += embQ[o + d + 3] * ir;
      }
      for (; d < dim; d += 1) {
        mean[d] += embQ[o + d] * ir;
      }
    }

    const invCount = 1.0 / count;
    for (let d = 0; d < dim; d += 1) {
      mean[d] *= invCount;
    }

    const invCen = new Float32Array(count);
    for (let idx = 0; idx < count; idx += 1) {
      const o = (start + idx) * dim;
      const ir = invRaw[idx];
      let ns = 0.0;
      let d = 0;
      for (; d < lim4; d += 4) {
        const a = embQ[o + d] * ir - mean[d];
        const b = embQ[o + d + 1] * ir - mean[d + 1];
        const c = embQ[o + d + 2] * ir - mean[d + 2];
        const e = embQ[o + d + 3] * ir - mean[d + 3];
        ns += a * a + b * b + c * c + e * e;
      }
      for (; d < dim; d += 1) {
        const a = embQ[o + d] * ir - mean[d];
        ns += a * a;
      }
      invCen[idx] = 1.0 / Math.sqrt(ns > 1e-8 ? ns : 1e-8);
    }

    const iso = { start, count, invRaw, invCen, mean };
    if (isRu) view._ruIso = iso;
    else view._enIso = iso;
    return iso;
  }

  function createSemanticViewFromNeuralLm(model) {
    if (!model || !model.embQ || !(model.dim > 0)) return null;
    return {
      isNeuralView: true,
      source: 'neural_lm',
      version: model.version,
      dim: model.dim,
      specialCount: model.specialCount,
      ruStart: model.specialCount,
      enStart: model.specialCount + model.ruCount,
      ruCount: model.ruCount,
      enCount: model.enCount,
      totalCount: model.ruCount + model.enCount,
      words: model.words,
      ruIndexMap: model.ruIndexMap,
      enIndexMap: model.enIndexMap,
      vectors: model.embQ,
      model,
      _ruIso: null,
      _enIso: null,
      _rowCache: null,
      _domainProfiles: null
    };
  }

  // === Локальная адаптация стиля под домен/сайт (on-device centroid bias без дообучения весов) ===
  const DOMAIN_STYLE_TECH_HOSTS = new Set([
    'github.com', 'gist.github.com', 'gitlab.com', 'bitbucket.org',
    'stackoverflow.com', 'stackexchange.com', 'superuser.com', 'serverfault.com',
    'news.ycombinator.com', 'habr.com', 'dev.to', 'npmjs.com', 'pypi.org',
    'crates.io', 'docs.rs', 'developer.mozilla.org', 'leetcode.com', 'codeforces.com',
    'linear.app', 'vercel.com', 'cloudflare.com', 'supabase.com', 'docker.com'
  ]);
  const DOMAIN_STYLE_WORK_HOSTS = new Set([
    'mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com',
    'mail.yandex.ru', 'mail.ru', 'e.mail.ru', 'docs.google.com', 'sheets.google.com',
    'slides.google.com', 'drive.google.com', 'notion.so', 'confluence.atlassian.net',
    'jira.atlassian.net', 'linkedin.com', 'trello.com', 'asana.com', 'monday.com',
    'slack.com', 'app.slack.com', 'teams.microsoft.com', 'figma.com', 'miro.com'
  ]);
  const DOMAIN_STYLE_CHAT_HOSTS = new Set([
    'web.telegram.org', 'discord.com', 'vk.com', 'web.whatsapp.com', 'reddit.com',
    'x.com', 'twitter.com', 'instagram.com', 'facebook.com', 'threads.net',
    'messenger.com', 't.me', 'youtube.com', 'twitch.tv'
  ]);

  const DOMAIN_STYLE_ANCHORS = Object.freeze({
    tech: Object.freeze({
      ru: ['код', 'сервер', 'ошибка', 'база', 'данных', 'функция', 'метод', 'тест', 'ветка', 'коммит', 'релиз', 'конфиг', 'запрос', 'система', 'модуль', 'сборка'],
      en: ['code', 'server', 'error', 'bug', 'function', 'api', 'database', 'query', 'commit', 'branch', 'deploy', 'build', 'test', 'module', 'config', 'issue']
    }),
    work: Object.freeze({
      ru: ['отчет', 'договор', 'встреча', 'проект', 'задача', 'клиент', 'команда', 'коллеги', 'согласовать', 'подпись', 'срок', 'письмо', 'счет', 'документ', 'план', 'бюджет'],
      en: ['report', 'meeting', 'project', 'deadline', 'client', 'team', 'invoice', 'contract', 'schedule', 'review', 'please', 'regards', 'attached', 'update', 'proposal', 'approval']
    }),
    chat: Object.freeze({
      ru: ['привет', 'дела', 'нормально', 'класс', 'круто', 'спасибо', 'пожалуйста', 'давай', 'сегодня', 'завтра', 'вечером', 'созвонимся', 'понял', 'хорошо', 'кстати', 'ладно'],
      en: ['hey', 'thanks', 'awesome', 'cool', 'sure', 'yeah', 'gonna', 'tomorrow', 'tonight', 'later', 'sounds', 'good', 'great', 'please', 'sorry', 'check']
    })
  });

  function classifySiteDomain(rawHost) {
    if (!rawHost || typeof rawHost !== 'string') return '';
    let host = rawHost.trim().toLowerCase();
    if (!host) return '';
    if (host.indexOf('://') !== -1) {
      try {
        host = new URL(host).hostname.toLowerCase();
      } catch (_) {
        return '';
      }
    }
    host = host.replace(/^www\./, '').replace(/:\d+$/, '');
    if (!host || host === 'local-file') return '';

    if (DOMAIN_STYLE_TECH_HOSTS.has(host) || host.endsWith('.github.io') || host.endsWith('.stackoverflow.com')) {
      return 'tech';
    }
    if (DOMAIN_STYLE_WORK_HOSTS.has(host) || host.endsWith('.atlassian.net') || host.endsWith('.office.com')) {
      return 'work';
    }
    if (DOMAIN_STYLE_CHAT_HOSTS.has(host) || host.endsWith('.telegram.org') || host.endsWith('.reddit.com')) {
      return 'chat';
    }
    return '';
  }

  function getDomainStyleProfile(semanticView, profile, langId, ruMorph) {
    if (!semanticView || !semanticView.isNeuralView || !profile) return null;
    if (langId !== 'ru' && langId !== 'en') return null;
    const profMap = DOMAIN_STYLE_ANCHORS[profile];
    if (!profMap || !profMap[langId]) return null;
    if (!semanticView._domainProfiles) semanticView._domainProfiles = Object.create(null);
    const cacheKey = profile + ':' + langId;
    if (Object.prototype.hasOwnProperty.call(semanticView._domainProfiles, cacheKey)) {
      return semanticView._domainProfiles[cacheKey];
    }

    const iso = ensureNeuralSemanticIso(semanticView, langId);
    const model = semanticView.model;
    if (!iso || !model) {
      semanticView._domainProfiles[cacheKey] = null;
      return null;
    }

    const anchors = profMap[langId];
    const anchorSet = new Set();
    const dim = model.dim;
    const embQ = model.embQ;
    const centroid = new Float32Array(dim);
    let hitCount = 0;

    for (let i = 0; i < anchors.length; i += 1) {
      const aw = anchors[i];
      anchorSet.add(aw);
      const hit = lookupNeuralWordId(model, aw, langId, langId === 'ru' ? ruMorph : null);
      if (!hit || hit.id < iso.start || hit.id >= iso.start + iso.count) continue;
      const localIdx = hit.id - iso.start;
      const ir = iso.invRaw[localIdx];
      const ic = iso.invCen[localIdx];
      const off = hit.id * dim;
      for (let d = 0; d < dim; d += 1) {
        centroid[d] += (embQ[off + d] * ir - iso.mean[d]) * ic;
      }
      hitCount += 1;
    }

    if (hitCount < 3) {
      semanticView._domainProfiles[cacheKey] = null;
      return null;
    }
    let normSq = 0.0;
    for (let d = 0; d < dim; d += 1) normSq += centroid[d] * centroid[d];
    const invNorm = 1.0 / Math.sqrt(normSq > 1e-9 ? normSq : 1.0);
    for (let d = 0; d < dim; d += 1) centroid[d] *= invNorm;

    const entry = { vec: centroid, anchorSet };
    semanticView._domainProfiles[cacheKey] = entry;
    return entry;
  }

  function computeDomainStyleLogitBias(semanticView, profile, word, langId, ruMorph) {
    if (!semanticView || !profile || !word || word.indexOf(' ') !== -1) return 0;
    const dp = getDomainStyleProfile(semanticView, profile, langId, ruMorph);
    if (!dp) return 0;
    const model = semanticView.model;
    const iso = ensureNeuralSemanticIso(semanticView, langId);
    if (!model || !iso) return 0;

    const wLow = String(word).trim().toLowerCase();
    const wFold = langId === 'ru' ? foldRuYo(wLow) : wLow;
    const isAnchor = dp.anchorSet.has(wLow) || dp.anchorSet.has(wFold);

    const wCosMin = T9_WEIGHTS.DOMAIN_STYLE_COS_MIN;
    const wSlope = T9_WEIGHTS.DOMAIN_STYLE_LOGIT_SLOPE;
    const wMaxBias = T9_WEIGHTS.DOMAIN_STYLE_MAX_LOGIT_BIAS;
    const wAnchorMin = T9_WEIGHTS.DOMAIN_STYLE_ANCHOR_MIN_BIAS;

    const hit = lookupNeuralWordId(model, wLow, langId, langId === 'ru' ? ruMorph : null);
    if (!hit || hit.id < iso.start || hit.id >= iso.start + iso.count) {
      return isAnchor ? wAnchorMin : 0;
    }

    const localIdx = hit.id - iso.start;
    const ir = iso.invRaw[localIdx];
    const ic = iso.invCen[localIdx];
    const dim = model.dim;
    const embQ = model.embQ;
    const mean = iso.mean;
    const cVec = dp.vec;
    const off = hit.id * dim;
    let dot = 0.0;
    for (let d = 0; d < dim; d += 1) {
      dot += (embQ[off + d] * ir - mean[d]) * ic * cVec[d];
    }

    let bias = 0;
    if (dot > wCosMin) {
      bias = Math.min(wMaxBias, (dot - wCosMin) * wSlope);
    }
    if (isAnchor && bias < wAnchorMin) bias = wAnchorMin;
    return bias;
  }

  function applyDomainStyleBiasToLogits(logits, words, semanticView, profile, langId, ruMorph) {
    if (!logits || !words || !semanticView || !profile) return;
    const dp = getDomainStyleProfile(semanticView, profile, langId, ruMorph);
    if (!dp) return;
    const n = Math.min(logits.length, words.length);
    for (let i = 0; i < n; i += 1) {
      if (!Number.isFinite(logits[i])) continue;
      const b = computeDomainStyleLogitBias(semanticView, profile, words[i], langId, ruMorph);
      if (b > 0) logits[i] += b;
    }
  }

  // === 2-словный Ghost Compose поверх KV-кэша neural_lm ===
  function computeNeuralGhostCompose(model, baseCtxIds, firstWord, step1Info, topicWords, langId, ruMorph, opts, ctx) {
    if (!model || !Array.isArray(baseCtxIds) || baseCtxIds.length === 0 || !firstWord) return null;
    if (langId !== 'ru' && langId !== 'en') return null;
    const w1 = String(firstWord).trim().toLowerCase();
    if (!w1 || w1.indexOf(' ') !== -1) return null;
    const context = ctx || {};
    const ignoredSet = context.ignoredWordsSet;
    if (ignoredSet && ignoredSet.has(w1)) return null;

    const wStep1MinMargin = T9_WEIGHTS.GHOST_COMPOSE_STEP1_MIN_MARGIN;
    const wStep2MinLogit = T9_WEIGHTS.GHOST_COMPOSE_STEP2_MIN_LOGIT;
    const wStep2MinMargin = T9_WEIGHTS.GHOST_COMPOSE_STEP2_MIN_MARGIN;
    const wNgramDiscount = T9_WEIGHTS.GHOST_COMPOSE_NGRAM_CONFIRM_DISCOUNT;
    const wVocabScan = T9_WEIGHTS.GHOST_COMPOSE_VOCAB_SCAN;
    const wMaxPhraseLen = T9_WEIGHTS.GHOST_COMPOSE_MAX_PHRASE_LEN;
    const wRuGramMin = T9_WEIGHTS.GHOST_COMPOSE_RU_GRAMMAR_MIN;
    const wEnGramMin = T9_WEIGHTS.GHOST_COMPOSE_EN_GRAMMAR_MIN;

    const isPrefix = Boolean(step1Info && step1Info.isPrefixMatch);
    const prefixLen = isPrefix ? (Number(step1Info.prefixLen) || 0) : 0;
    const step1Margin = step1Info && Number.isFinite(step1Info.margin) ? step1Info.margin : 0;
    if (!isPrefix && step1Margin < wStep1MinMargin) return null;
    if (isPrefix && prefixLen < 2 && step1Margin < wStep1MinMargin) return null;

    const w1Hit = lookupNeuralWordId(model, w1, langId, langId === 'ru' ? ruMorph : null);
    if (!w1Hit || w1Hit.id < model.specialCount) return null;

    const step2Ids = baseCtxIds.length >= NEURAL_MAX_SEQ_LEN
      ? baseCtxIds.slice(baseCtxIds.length - (NEURAL_MAX_SEQ_LEN - 1))
      : baseCtxIds.slice();
    step2Ids.push(w1Hit.id);

    const effectiveTopicWords = Array.isArray(topicWords) && topicWords.length >= 2 ? topicWords : [];
    const qVec2 = computeNeuralContextQuery(model, step2Ids, effectiveTopicWords, langId, langId === 'ru' ? ruMorph : null);
    if (!qVec2) return null;

    const prevWord = opts && opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const excl = new Set([w1]);
    if (langId === 'ru') excl.add(foldRuYo(w1));
    if (prevWord) {
      excl.add(prevWord);
      if (langId === 'ru') excl.add(foldRuYo(prevWord));
    }
    const cands = findNeuralNextWordCandidates(model, qVec2, langId, 4, wVocabScan, excl);
    if (!cands || cands.length === 0) return null;

    const top1 = cands[0];
    const w2 = top1.word;
    if (!w2 || (w2.length < 2 && !(langId === 'en' && w2 === 'a')) || (ignoredSet && ignoredSet.has(w2))) return null;
    if (opts && opts.hyphenSupport === false && w2.indexOf('-') !== -1) return null;
    if (w1.length + 1 + w2.length > wMaxPhraseLen) return null;
    if (top1.logit < wStep2MinLogit) return null;

    const w1Norm = langId === 'ru' ? foldRuYo(w1) : w1;
    const w2Norm = langId === 'ru' ? foldRuYo(w2) : w2;
    const prevNorm = prevWord && langId === 'ru' ? foldRuYo(prevWord) : prevWord;
    let ngramConfirmed = false;
    if (context.trigramsByPair && prevWord) {
      const uTri = context.trigramsByPair.get(prevWord + '\t' + w1);
      if (uTri && uTri.some((r) => r && r.next === w2)) ngramConfirmed = true;
    }
    if (!ngramConfirmed && context.bigramsByPrev) {
      const uBi = context.bigramsByPrev.get(w1);
      if (uBi && uBi.some((r) => r && r.next === w2)) ngramConfirmed = true;
    }
    if (!ngramConfirmed && context.corpusNgrams) {
      if (prevWord && typeof lookupCorpusTrigramMatch === 'function') {
        if (lookupCorpusTrigramMatch(context.corpusNgrams, prevWord, prevNorm, w1, w1Norm, w2, w2Norm, true)) {
          ngramConfirmed = true;
        }
      }
      if (!ngramConfirmed && typeof lookupCorpusBigramMatch === 'function') {
        if (lookupCorpusBigramMatch(context.corpusNgrams, w1, w1Norm, w2, w2Norm, true)) {
          ngramConfirmed = true;
        }
      }
    }

    const step2Margin = cands.length >= 2 ? top1.logit - cands[1].logit : top1.logit;
    const minMargin = ngramConfirmed ? wStep2MinMargin * wNgramDiscount : wStep2MinMargin;
    if (step2Margin < minMargin) return null;

    if (langId === 'ru' && ruMorph && typeof inferRuTargetSlot === 'function' && typeof scoreRuSlotAgreement === 'function') {
      const slot = inferRuTargetSlot(prevWord, w1, ruMorph, null);
      if (slot && scoreRuSlotAgreement(w2, slot, ruMorph) < wRuGramMin) return null;
      if (typeof getRuGrammarCaseMultiplier === 'function' && getRuGrammarCaseMultiplier(prevWord, w1, w2) < wRuGramMin) {
        return null;
      }
    } else if (langId === 'en' && typeof getEnGrammarMultiplier === 'function') {
      if (getEnGrammarMultiplier(prevWord, w1, w2) < wEnGramMin) return null;
    }

    return {
      word2: w2,
      phrase: w1 + ' ' + w2,
      logit: top1.logit,
      margin: step2Margin,
      ngramConfirmed
    };
  }
  /**
   * Конвейер именованных скореров ядра T9.
   * Каждый скорер — объект `{ id, pipeline, stage, score(cand, ctx) -> delta }`,
   * зарегистрированный в упорядоченном списке.
   * Параметр `ctx.disabledScorers` используется исключительно в тестовом/абляционном режиме.
   */

  const SCORER_REGISTRY = [];

  function normalizeDisabledScorers(raw) {
    if (!raw) return null;
    if (raw instanceof Set) {
      return raw.size > 0 ? raw : null;
    }
    if (Array.isArray(raw)) {
      if (raw.length === 0) return null;
      const set = new Set();
      for (let i = 0; i < raw.length; i += 1) {
        const id = String(raw[i] || '').trim();
        if (id) set.add(id);
      }
      return set.size > 0 ? set : null;
    }
    if (typeof raw === 'object') {
      const keys = Object.keys(raw);
      if (keys.length === 0) return null;
      const set = new Set();
      for (let i = 0; i < keys.length; i += 1) {
        if (raw[keys[i]]) set.add(keys[i]);
      }
      return set.size > 0 ? set : null;
    }
    if (typeof raw === 'string' && raw.trim()) {
      return new Set([raw.trim()]);
    }
    return null;
  }

  function isScorerDisabled(disabledSet, id) {
    return Boolean(disabledSet && disabledSet.has(id));
  }

  function registerPipelineScorers(pipeline, scorers) {
    if (!Array.isArray(scorers)) return scorers;
    for (let i = 0; i < scorers.length; i += 1) {
      const sc = scorers[i];
      if (!sc || !sc.id) continue;
      SCORER_REGISTRY.push({
        id: sc.id,
        pipeline: sc.pipeline || pipeline,
        stage: sc.stage || 'scoring',
        ablatable: sc.ablatable !== false,
        description: sc.description || ''
      });
    }
    return scorers;
  }

  function listRegisteredScorers() {
    return SCORER_REGISTRY.map((s) => ({ ...s }));
  }

  function runScorerPipeline(scorers, cand, ctx, disabledSet) {
    if (!disabledSet) {
      for (let i = 0; i < scorers.length; i += 1) {
        const delta = scorers[i].score(cand, ctx);
        if (delta) cand.score += delta;
      }
      return cand.score;
    }
    for (let i = 0; i < scorers.length; i += 1) {
      const sc = scorers[i];
      if (disabledSet.has(sc.id)) continue;
      const delta = sc.score(cand, ctx);
      if (delta) cand.score += delta;
    }
    return cand.score;
  }
  // === Бинарная корпусная языковая модель T9NG v2 (плоские Int32Array + Uint8Array) ===
  const NGRAM_BIN_MAGIC_0 = 84; // 'T'
  const NGRAM_BIN_MAGIC_1 = 57; // '9'
  const NGRAM_BIN_MAGIC_2 = 78; // 'N'
  const NGRAM_BIN_MAGIC_3 = 71; // 'G'
  const NGRAM_BIN_VERSION = 2;
  const NGRAM_BIN_HEADER_SIZE = 56;

  const NGRAM_IS_LITTLE_ENDIAN = (function () {
    const buf = new ArrayBuffer(2);
    new DataView(buf).setInt16(0, 256, true);
    return new Int16Array(buf)[0] === 256;
  })();

  function ngramPad4(n) {
    return (n + 3) & ~3;
  }

  function ngramReadIdsToInt32(dv, ab, baseOffset, offset, count, useU16) {
    const out = new Int32Array(count);
    const byteOff = baseOffset + offset;
    if (useU16) {
      if (NGRAM_IS_LITTLE_ENDIAN && (byteOff & 1) === 0) {
        const view = new Uint16Array(ab, byteOff, count);
        for (let i = 0; i < count; i += 1) out[i] = view[i];
      } else {
        for (let i = 0; i < count; i += 1) out[i] = dv.getUint16(offset + i * 2, true);
      }
      return { arr: out, nextOffset: offset + ngramPad4(count * 2) };
    }
    if (NGRAM_IS_LITTLE_ENDIAN && (byteOff & 3) === 0) {
      out.set(new Int32Array(ab, byteOff, count));
    } else {
      for (let i = 0; i < count; i += 1) out[i] = dv.getInt32(offset + i * 4, true);
    }
    return { arr: out, nextOffset: offset + count * 4 };
  }

  function ngramReadCountsToOffsets(ab, baseOffset, offset, keyCount, expectedEntries) {
    const countsView = new Uint8Array(ab, baseOffset + offset, keyCount);
    const offsets = new Int32Array(keyCount + 1);
    let acc = 0;
    for (let i = 0; i < keyCount; i += 1) {
      offsets[i] = acc;
      acc += countsView[i];
    }
    offsets[keyCount] = acc;
    if (acc !== expectedEntries) return null;
    return { offsets, nextOffset: offset + ngramPad4(keyCount) };
  }

  function ngramReadUint8Copy(ab, baseOffset, offset, count) {
    const out = new Uint8Array(count);
    out.set(new Uint8Array(ab, baseOffset + offset, count));
    return { arr: out, nextOffset: offset + ngramPad4(count) };
  }

  function parseCorpusNgramsBuffer(rawBuf) {
    if (!rawBuf || typeof rawBuf.byteLength !== 'number') return null;
    const hasBacking = rawBuf.buffer && typeof rawBuf.byteOffset === 'number';
    const ab = hasBacking ? rawBuf.buffer : rawBuf;
    const baseOffset = hasBacking ? rawBuf.byteOffset : 0;
    const byteLength = rawBuf.byteLength;
    if (byteLength < NGRAM_BIN_HEADER_SIZE) return null;

    const dv = new DataView(ab, baseOffset, byteLength);
    if (
      dv.getUint8(0) !== NGRAM_BIN_MAGIC_0 ||
      dv.getUint8(1) !== NGRAM_BIN_MAGIC_1 ||
      dv.getUint8(2) !== NGRAM_BIN_MAGIC_2 ||
      dv.getUint8(3) !== NGRAM_BIN_MAGIC_3
    ) {
      return null;
    }

    const version = dv.getUint16(4, true);
    const flags = dv.getUint16(6, true);
    const ruWordCount = dv.getInt32(8, true);
    const enWordCount = dv.getInt32(12, true);
    const wordsByteLen = dv.getInt32(16, true);
    const wordsPaddedLen = dv.getInt32(20, true);
    const biKeyCount = dv.getInt32(24, true);
    const biEntryCount = dv.getInt32(28, true);
    const triKeyCount = dv.getInt32(32, true);
    const triEntryCount = dv.getInt32(36, true);
    const voKeyCount = dv.getInt32(40, true);
    const voEntryCount = dv.getInt32(44, true);
    const maxFreqLog = dv.getFloat32(48, true);

    const vocabSize = ruWordCount + enWordCount;
    const useU16 = (flags & 1) === 0;
    const idBytes = useU16 ? 2 : 4;

    if (
      version !== NGRAM_BIN_VERSION ||
      ruWordCount < 0 ||
      enWordCount < 0 ||
      vocabSize <= 0 ||
      (useU16 && vocabSize > 65535) ||
      wordsByteLen <= 0 ||
      wordsPaddedLen < wordsByteLen ||
      biKeyCount < 0 ||
      biEntryCount < 0 ||
      triKeyCount < 0 ||
      triEntryCount < 0 ||
      voKeyCount < 0 ||
      voEntryCount < 0 ||
      !Number.isFinite(maxFreqLog) ||
      maxFreqLog <= 0
    ) {
      return null;
    }

    const expectedBytes =
      NGRAM_BIN_HEADER_SIZE +
      wordsPaddedLen +
      ngramPad4(biKeyCount * idBytes) +
      ngramPad4(biKeyCount) +
      ngramPad4(biEntryCount * idBytes) +
      ngramPad4(biEntryCount) +
      ngramPad4(triKeyCount * idBytes) +
      ngramPad4(triKeyCount * idBytes) +
      ngramPad4(triKeyCount) +
      ngramPad4(triEntryCount * idBytes) +
      ngramPad4(triEntryCount) +
      ngramPad4(voKeyCount * idBytes) +
      ngramPad4(voKeyCount) +
      ngramPad4(voEntryCount * idBytes) +
      ngramPad4(voEntryCount);
    if (expectedBytes !== byteLength) return null;

    let offset = NGRAM_BIN_HEADER_SIZE;
    const wordsText = decodeMorphUtf8Bytes(new Uint8Array(ab, baseOffset + offset, wordsByteLen));
    offset += wordsPaddedLen;

    const words = wordsText.split('\n');
    if (words.length !== vocabSize) return null;

    // Индексируем только RU-слова, содержащие 'ё' (~1.5–2.5k записей) для быстрого е/ё-фолдинга
    const yoNormToIds = new Map();
    for (let id = 0; id < ruWordCount; id += 1) {
      const w = words[id];
      if (w && w.indexOf('ё') !== -1) {
        const folded = foldRuYo(w);
        let list = yoNormToIds.get(folded);
        if (!list) {
          yoNormToIds.set(folded, [id]);
        } else {
          list.push(id);
        }
      }
    }

    let r = ngramReadIdsToInt32(dv, ab, baseOffset, offset, biKeyCount, useU16);
    const biKeyWordIds = r.arr;
    offset = r.nextOffset;
    const biOffRes = ngramReadCountsToOffsets(ab, baseOffset, offset, biKeyCount, biEntryCount);
    if (!biOffRes) return null;
    const biOffsets = biOffRes.offsets;
    offset = biOffRes.nextOffset;
    r = ngramReadIdsToInt32(dv, ab, baseOffset, offset, biEntryCount, useU16);
    const biNextWordIds = r.arr;
    offset = r.nextOffset;
    let wRes = ngramReadUint8Copy(ab, baseOffset, offset, biEntryCount);
    const biWeights = wRes.arr;
    offset = wRes.nextOffset;

    r = ngramReadIdsToInt32(dv, ab, baseOffset, offset, triKeyCount, useU16);
    const triKeyW1 = r.arr;
    offset = r.nextOffset;
    r = ngramReadIdsToInt32(dv, ab, baseOffset, offset, triKeyCount, useU16);
    const triKeyW2 = r.arr;
    offset = r.nextOffset;
    const triOffRes = ngramReadCountsToOffsets(ab, baseOffset, offset, triKeyCount, triEntryCount);
    if (!triOffRes) return null;
    const triOffsets = triOffRes.offsets;
    offset = triOffRes.nextOffset;
    r = ngramReadIdsToInt32(dv, ab, baseOffset, offset, triEntryCount, useU16);
    const triNextWordIds = r.arr;
    offset = r.nextOffset;
    wRes = ngramReadUint8Copy(ab, baseOffset, offset, triEntryCount);
    const triWeights = wRes.arr;
    offset = wRes.nextOffset;

    r = ngramReadIdsToInt32(dv, ab, baseOffset, offset, voKeyCount, useU16);
    const voKeyWordIds = r.arr;
    offset = r.nextOffset;
    const voOffRes = ngramReadCountsToOffsets(ab, baseOffset, offset, voKeyCount, voEntryCount);
    if (!voOffRes) return null;
    const voOffsets = voOffRes.offsets;
    offset = voOffRes.nextOffset;
    r = ngramReadIdsToInt32(dv, ab, baseOffset, offset, voEntryCount, useU16);
    const voObjWordIds = r.arr;
    offset = r.nextOffset;
    wRes = ngramReadUint8Copy(ab, baseOffset, offset, voEntryCount);
    const voWeights = wRes.arr;
    offset = wRes.nextOffset;

    if (offset !== byteLength) return null;

    const weightLut = new Float32Array(256);
    weightLut[0] = 0;
    for (let q = 1; q < 256; q += 1) {
      weightLut[q] = Math.exp((q / 255) * maxFreqLog) - 1;
    }

    return {
      version,
      ruWordCount,
      enWordCount,
      vocabSize,
      words,
      yoNormToIds,
      weightLut,
      biKeyCount,
      biEntryCount,
      biKeyWordIds,
      biOffsets,
      biNextWordIds,
      biWeights,
      triKeyCount,
      triEntryCount,
      triKeyW1,
      triKeyW2,
      triOffsets,
      triNextWordIds,
      triWeights,
      voKeyCount,
      voEntryCount,
      voKeyWordIds,
      voOffsets,
      voObjWordIds,
      voWeights
    };
  }

  function lookupNgramWordId(ngrams, lowerWord) {
    if (!ngrams || !lowerWord) return -1;
    const c0 = lowerWord.charCodeAt(0);
    const isRu = c0 >= 1040;
    let lo = isRu ? 0 : ngrams.ruWordCount;
    let hi = isRu ? ngrams.ruWordCount - 1 : ngrams.vocabSize - 1;
    const words = ngrams.words;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const w = words[mid];
      if (w === lowerWord) return mid;
      if (w < lowerWord) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  function findNgramKeyIndex(keyIds, count, targetId) {
    let lo = 0;
    let hi = count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const k = keyIds[mid];
      if (k === targetId) return mid;
      if (k < targetId) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  function findNgramTrigramKeyIndex(w1Ids, w2Ids, count, targetW1, targetW2) {
    let lo = 0;
    let hi = count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const k1 = w1Ids[mid];
      if (k1 !== targetW1) {
        if (k1 < targetW1) lo = mid + 1;
        else hi = mid - 1;
      } else {
        const k2 = w2Ids[mid];
        if (k2 === targetW2) return mid;
        if (k2 < targetW2) lo = mid + 1;
        else hi = mid - 1;
      }
    }
    return -1;
  }

  function resolveNgramVariantIds(ngrams, lowerWord, normWord, foldYo) {
    const exactId = lookupNgramWordId(ngrams, lowerWord);
    if (!foldYo || !lowerWord || lowerWord.charCodeAt(0) < 1040) {
      return exactId !== -1 ? exactId : -1;
    }
    const norm = normWord || foldRuYo(lowerWord);
    const yoList = ngrams.yoNormToIds && ngrams.yoNormToIds.get(norm);
    const hasDiffNorm = norm !== lowerWord;
    if (!hasDiffNorm && !yoList) {
      return exactId !== -1 ? exactId : -1;
    }
    const ids = [];
    if (exactId !== -1) ids.push(exactId);
    if (hasDiffNorm) {
      const normId = lookupNgramWordId(ngrams, norm);
      if (normId !== -1 && normId !== exactId) ids.push(normId);
    }
    if (yoList) {
      for (let i = 0; i < yoList.length; i += 1) {
        const yid = yoList[i];
        if (yid !== exactId && ids.indexOf(yid) === -1) ids.push(yid);
      }
    }
    if (ids.length === 0) return -1;
    return ids.length === 1 ? ids[0] : ids;
  }

  function forEachCorpusBigram(ngrams, prevLower, prevNorm, foldYo, activeLangSet, cb) {
    if (!ngrams || !prevLower || ngrams.biKeyCount === 0) return;
    const isRu = prevLower.charCodeAt(0) >= 1040;
    const langId = isRu ? 'ru' : 'en';
    if (activeLangSet && !activeLangSet.has(langId)) return;

    const resolved = resolveNgramVariantIds(ngrams, prevLower, prevNorm, foldYo);
    if (resolved === -1) return;

    const words = ngrams.words;
    const lut = ngrams.weightLut;
    const keyIds = ngrams.biKeyWordIds;
    const keyCount = ngrams.biKeyCount;
    const offsets = ngrams.biOffsets;
    const nextIds = ngrams.biNextWordIds;
    const weights = ngrams.biWeights;

    if (typeof resolved === 'number') {
      const kIdx = findNgramKeyIndex(keyIds, keyCount, resolved);
      if (kIdx === -1) return;
      const start = offsets[kIdx];
      const end = offsets[kIdx + 1];
      for (let i = start; i < end; i += 1) {
        const q = weights[i];
        cb(words[nextIds[i]], lut[q], langId, q);
      }
      return;
    }

    const seen = new Set();
    for (let v = 0; v < resolved.length; v += 1) {
      const kIdx = findNgramKeyIndex(keyIds, keyCount, resolved[v]);
      if (kIdx === -1) continue;
      const start = offsets[kIdx];
      const end = offsets[kIdx + 1];
      for (let i = start; i < end; i += 1) {
        const nid = nextIds[i];
        if (seen.has(nid)) continue;
        seen.add(nid);
        const q = weights[i];
        cb(words[nid], lut[q], langId, q);
      }
    }
  }

  function forEachCorpusTrigram(ngrams, prev2Lower, prev2Norm, prevLower, prevNorm, foldYo, activeLangSet, cb) {
    if (!ngrams || !prev2Lower || !prevLower || ngrams.triKeyCount === 0) return;
    const isRu = prevLower.charCodeAt(0) >= 1040;
    const langId = isRu ? 'ru' : 'en';
    if (activeLangSet && !activeLangSet.has(langId)) return;

    const r1 = resolveNgramVariantIds(ngrams, prev2Lower, prev2Norm, foldYo);
    if (r1 === -1) return;
    const r2 = resolveNgramVariantIds(ngrams, prevLower, prevNorm, foldYo);
    if (r2 === -1) return;

    const words = ngrams.words;
    const lut = ngrams.weightLut;
    const w1Ids = ngrams.triKeyW1;
    const w2Ids = ngrams.triKeyW2;
    const keyCount = ngrams.triKeyCount;
    const offsets = ngrams.triOffsets;
    const nextIds = ngrams.triNextWordIds;
    const weights = ngrams.triWeights;

    if (typeof r1 === 'number' && typeof r2 === 'number') {
      const kIdx = findNgramTrigramKeyIndex(w1Ids, w2Ids, keyCount, r1, r2);
      if (kIdx === -1) return;
      const start = offsets[kIdx];
      const end = offsets[kIdx + 1];
      for (let i = start; i < end; i += 1) {
        const q = weights[i];
        cb(words[nextIds[i]], lut[q], langId, q);
      }
      return;
    }

    const list1 = typeof r1 === 'number' ? [r1] : r1;
    const list2 = typeof r2 === 'number' ? [r2] : r2;
    const seen = new Set();
    for (let a = 0; a < list1.length; a += 1) {
      for (let b = 0; b < list2.length; b += 1) {
        const kIdx = findNgramTrigramKeyIndex(w1Ids, w2Ids, keyCount, list1[a], list2[b]);
        if (kIdx === -1) continue;
        const start = offsets[kIdx];
        const end = offsets[kIdx + 1];
        for (let i = start; i < end; i += 1) {
          const nid = nextIds[i];
          if (seen.has(nid)) continue;
          seen.add(nid);
          const q = weights[i];
          cb(words[nid], lut[q], langId, q);
        }
      }
    }
  }

  function forEachCorpusVerbObject(ngrams, verbLower, verbNorm, foldYo, activeLangSet, cb) {
    if (!ngrams || !verbLower || ngrams.voKeyCount === 0) return;
    const isRu = verbLower.charCodeAt(0) >= 1040;
    const langId = isRu ? 'ru' : 'en';
    if (activeLangSet && !activeLangSet.has(langId)) return;

    const resolved = resolveNgramVariantIds(ngrams, verbLower, verbNorm, foldYo);
    if (resolved === -1) return;

    const words = ngrams.words;
    const keyIds = ngrams.voKeyWordIds;
    const keyCount = ngrams.voKeyCount;
    const offsets = ngrams.voOffsets;
    const objIds = ngrams.voObjWordIds;
    const weights = ngrams.voWeights;

    if (typeof resolved === 'number') {
      const kIdx = findNgramKeyIndex(keyIds, keyCount, resolved);
      if (kIdx === -1) return;
      const start = offsets[kIdx];
      const end = offsets[kIdx + 1];
      for (let i = start; i < end; i += 1) {
        const q = weights[i];
        cb(words[objIds[i]], q / 255, langId, q);
      }
      return;
    }

    const seen = new Set();
    for (let v = 0; v < resolved.length; v += 1) {
      const kIdx = findNgramKeyIndex(keyIds, keyCount, resolved[v]);
      if (kIdx === -1) continue;
      const start = offsets[kIdx];
      const end = offsets[kIdx + 1];
      for (let i = start; i < end; i += 1) {
        const oid = objIds[i];
        if (seen.has(oid)) continue;
        seen.add(oid);
        const q = weights[i];
        cb(words[oid], q / 255, langId, q);
      }
    }
  }

  function lookupCorpusBigramMatch(ngrams, prevLower, prevNorm, candLower, candNorm, foldYo, activeLangSet) {
    if (!ngrams || !prevLower || !candLower || ngrams.biKeyCount === 0) return null;
    let foundWord = '';
    let foundFreq = 0;
    const targetNorm = candNorm || (foldYo ? foldRuYo(candLower) : candLower);
    forEachCorpusBigram(ngrams, prevLower, prevNorm, foldYo, activeLangSet, (w, freq) => {
      if (foundFreq > 0) return;
      if (w === candLower || (foldYo && foldRuYo(w) === targetNorm)) {
        foundWord = w;
        foundFreq = freq;
      }
    });
    return foundFreq > 0 ? { word: foundWord, freq: foundFreq } : null;
  }

  function lookupCorpusTrigramMatch(ngrams, prev2Lower, prev2Norm, prevLower, prevNorm, candLower, candNorm, foldYo, activeLangSet) {
    if (!ngrams || !prev2Lower || !prevLower || !candLower || ngrams.triKeyCount === 0) return null;
    let foundWord = '';
    let foundFreq = 0;
    const targetNorm = candNorm || (foldYo ? foldRuYo(candLower) : candLower);
    forEachCorpusTrigram(ngrams, prev2Lower, prev2Norm, prevLower, prevNorm, foldYo, activeLangSet, (w, freq) => {
      if (foundFreq > 0) return;
      if (w === candLower || (foldYo && foldRuYo(w) === targetNorm)) {
        foundWord = w;
        foundFreq = freq;
      }
    });
    return foundFreq > 0 ? { word: foundWord, freq: foundFreq } : null;
  }
  // === Конвейер скореров префиксного автодополнения (collectPrefixMatches) ===
  const PREFIX_W_TOPIC_MAX_WORDS = T9_WEIGHTS.PREFIX_TOPIC_MAX_WORDS;
  const PREFIX_W_RECENCY_HALF_LIFE = T9_WEIGHTS.PREFIX_RECENCY_HALF_LIFE_DAYS;
  const PREFIX_W_RECENCY_FLOOR = T9_WEIGHTS.PREFIX_RECENCY_FLOOR;
  const PREFIX_W_USER_TRI_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_BASE;
  const PREFIX_W_USER_TRI_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_CAP;
  const PREFIX_W_USER_TRI_MULT_LOG2 = T9_WEIGHTS.PREFIX_CTX_USER_TRI_MULT_LOG2;
  const PREFIX_W_USER_TRI_FLOOR_BASE = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_BASE;
  const PREFIX_W_USER_TRI_FLOOR_CAP = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_CAP;
  const PREFIX_W_USER_TRI_FLOOR_LOG2 = T9_WEIGHTS.PREFIX_CTX_USER_TRI_FLOOR_LOG2;
  const PREFIX_W_STARTER_TRI_MULT = T9_WEIGHTS.PREFIX_CTX_STARTER_TRI_MULT;
  const PREFIX_W_STARTER_TRI_FLOOR = T9_WEIGHTS.PREFIX_CTX_STARTER_TRI_FLOOR;
  const PREFIX_W_CORPUS_TRI_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_BASE;
  const PREFIX_W_CORPUS_TRI_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_CAP;
  const PREFIX_W_CORPUS_TRI_MULT_LOG10 = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_MULT_LOG10;
  const PREFIX_W_CORPUS_TRI_FLOOR = T9_WEIGHTS.PREFIX_CTX_CORPUS_TRI_FLOOR;
  const PREFIX_W_USER_BI_REP_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_BASE;
  const PREFIX_W_USER_BI_REP_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_CAP;
  const PREFIX_W_USER_BI_REP_MULT_LOG2 = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_MULT_LOG2;
  const PREFIX_W_USER_BI_SINGLE_MULT = T9_WEIGHTS.PREFIX_CTX_USER_BI_SINGLE_MULT;
  const PREFIX_W_USER_BI_REP_FLOOR = T9_WEIGHTS.PREFIX_CTX_USER_BI_REPEAT_FLOOR;
  const PREFIX_W_USER_BI_SINGLE_FLOOR = T9_WEIGHTS.PREFIX_CTX_USER_BI_SINGLE_FLOOR;
  const PREFIX_W_STARTER_BI_MULT = T9_WEIGHTS.PREFIX_CTX_STARTER_BI_MULT;
  const PREFIX_W_CORPUS_BI_MULT_BASE = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_BASE;
  const PREFIX_W_CORPUS_BI_MULT_CAP = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_CAP;
  const PREFIX_W_CORPUS_BI_MULT_LOG10 = T9_WEIGHTS.PREFIX_CTX_CORPUS_BI_MULT_LOG10;
  const PREFIX_W_TOPIC_DIRECT_MULT = T9_WEIGHTS.PREFIX_TOPIC_DIRECT_MULT;
  const PREFIX_W_TOPIC_DIRECT_FLOOR = T9_WEIGHTS.PREFIX_TOPIC_DIRECT_FLOOR;
  const PREFIX_W_MORPH_SRC_MIN_MULT = T9_WEIGHTS.PREFIX_MORPH_SOURCE_MIN_MULT;
  const PREFIX_W_GRAMMAR_HARD_PEN_MAX = T9_WEIGHTS.PREFIX_GRAMMAR_HARD_PENALTY_MAX;
  const PREFIX_W_GRAMMAR_EN_ART_PEN_MAX = T9_WEIGHTS.PREFIX_GRAMMAR_EN_ART_PENALTY_MAX;
  const PREFIX_W_GRAMMAR_WITH_BI_POS_DAMP = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_POS_DAMP;
  const PREFIX_W_GRAMMAR_WITH_BI_NEG_FLOOR = T9_WEIGHTS.PREFIX_GRAMMAR_WITH_BI_NEG_FLOOR;
  const PREFIX_W_SKIP_GOV_MIN_SEM_MULT = T9_WEIGHTS.PREFIX_SKIP_GOV_MIN_SEM_MULT;
  const PREFIX_W_SKIP_GOV_WITH_CTX_MULT = T9_WEIGHTS.PREFIX_SKIP_GOV_WITH_CTX_MULT;
  const PREFIX_W_SKIP_GOV_NO_CTX_MULT = T9_WEIGHTS.PREFIX_SKIP_GOV_NO_CTX_MULT;
  const PREFIX_W_VO_SKIP_MIN_STRENGTH = T9_WEIGHTS.PREFIX_VO_SKIP_MIN_STRENGTH;
  const PREFIX_W_VO_SKIP_BONUS_SCALE = T9_WEIGHTS.PREFIX_VO_SKIP_BONUS_SCALE;
  const PREFIX_W_STRONG_TRI_SEM_DAMP = T9_WEIGHTS.PREFIX_STRONG_TRI_SEM_DAMP;

  const PREFIX_SCORERS = registerPipelineScorers('prefix', [
    {
      id: 'prefix.ngram_context',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Пользовательские, стартовые и корпусные триграммы/биграммы',
      score(cand, state) {
        const ctxMatch = cand.ctxMatch;
        if (!ctxMatch) return 0;
        const s = cand.score;
        let next = s;
        if (ctxMatch.tier === 'user_trigram') {
          const recency = computeRecencyDecay(ctxMatch.updatedAt, PREFIX_W_RECENCY_HALF_LIFE, PREFIX_W_RECENCY_FLOOR, state.nowMs);
          const cntFactor = Math.log2((ctxMatch.freq || 1) + 1);
          const mult = (PREFIX_W_USER_TRI_MULT_BASE + Math.min(PREFIX_W_USER_TRI_MULT_CAP, cntFactor * PREFIX_W_USER_TRI_MULT_LOG2)) * recency;
          const floor = Math.round((PREFIX_W_USER_TRI_FLOOR_BASE + Math.min(PREFIX_W_USER_TRI_FLOOR_CAP, cntFactor * PREFIX_W_USER_TRI_FLOOR_LOG2)) * recency);
          next = Math.max(s * mult, floor);
        } else if (ctxMatch.tier === 'starter_trigram') {
          next = Math.max(s * PREFIX_W_STARTER_TRI_MULT, PREFIX_W_STARTER_TRI_FLOOR);
        } else if (ctxMatch.tier === 'corpus_trigram') {
          const mult = PREFIX_W_CORPUS_TRI_MULT_BASE + Math.min(PREFIX_W_CORPUS_TRI_MULT_CAP, Math.log10((ctxMatch.freq || 1) + 1) * PREFIX_W_CORPUS_TRI_MULT_LOG10);
          next = Math.max(s * mult, PREFIX_W_CORPUS_TRI_FLOOR);
        } else if (ctxMatch.tier === 'user_bigram') {
          const recency = computeRecencyDecay(ctxMatch.updatedAt, PREFIX_W_RECENCY_HALF_LIFE, PREFIX_W_RECENCY_FLOOR, state.nowMs);
          const cnt = ctxMatch.freq || 1;
          const mult = (cnt >= 2 ? PREFIX_W_USER_BI_REP_MULT_BASE + Math.min(PREFIX_W_USER_BI_REP_MULT_CAP, Math.log2(cnt + 1) * PREFIX_W_USER_BI_REP_MULT_LOG2) : PREFIX_W_USER_BI_SINGLE_MULT) * recency;
          const floor = Math.round((cnt >= 2 ? PREFIX_W_USER_BI_REP_FLOOR : PREFIX_W_USER_BI_SINGLE_FLOOR) * recency);
          next = Math.max(s * mult, floor);
        } else if (ctxMatch.tier === 'starter_bigram') {
          next = s * PREFIX_W_STARTER_BI_MULT;
        } else if (ctxMatch.tier === 'corpus_bigram') {
          const mult = PREFIX_W_CORPUS_BI_MULT_BASE + Math.min(PREFIX_W_CORPUS_BI_MULT_CAP, Math.log10((ctxMatch.freq || 1) + 1) * PREFIX_W_CORPUS_BI_MULT_LOG10);
          next = s * mult;
        }
        return next - s;
      }
    },
    {
      id: 'prefix.topic_direct',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Прямое совпадение кандидата со словом из текущей темы документа',
      score(cand) {
        if (!cand.hasTopic || cand.dRec) return 0;
        const s = cand.score;
        const next = Math.max(s * PREFIX_W_TOPIC_DIRECT_MULT, PREFIX_W_TOPIC_DIRECT_FLOOR);
        return next - s;
      }
    },
    {
      id: 'prefix.grammar_morph',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Русская падежно-родовая морфология и английская грамматика',
      score(cand, state) {
        const ctxMatch = cand.ctxMatch;
        if (!state.hasGrammarCtx || (ctxMatch && ctxMatch.tier !== 'corpus_bigram' && ctxMatch.tier !== 'starter_bigram')) {
          if (ctxMatch) cand.appliedSource = 'ngram';
          return 0;
        }
        const gMult = cand.gMult;
        const s = cand.score;
        let next = s;
        if (!ctxMatch) {
          next = s * gMult;
          if (gMult > PREFIX_W_MORPH_SRC_MIN_MULT) cand.appliedSource = 'morph';
        } else if (gMult !== 1) {
          if (gMult <= PREFIX_W_GRAMMAR_HARD_PEN_MAX || ((state.prevLower === 'a' || state.prevLower === 'an') && gMult < PREFIX_W_GRAMMAR_EN_ART_PEN_MAX)) {
            next = s * gMult;
          } else {
            next = s * (gMult > 1 ? 1 + (gMult - 1) * PREFIX_W_GRAMMAR_WITH_BI_POS_DAMP : Math.max(PREFIX_W_GRAMMAR_WITH_BI_NEG_FLOOR, gMult));
          }
          cand.appliedSource = 'ngram';
        } else {
          cand.appliedSource = 'ngram';
        }
        return next - s;
      }
    },
    {
      id: 'prefix.skip_governor',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Skip-биграмма и Verb->Object от управляющего глагола/слова через модификатор',
      score(cand, state) {
        if (!cand.isSkipGov) return 0;
        const ctxMatch = cand.ctxMatch;
        const isStrongTriGov =
          ctxMatch && (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'starter_trigram' || ctxMatch.tier === 'corpus_trigram');
        const voStrength = cand.voStrength || 0;
        const semAlignedOrStrongVo =
          !state.semanticCtxVec ||
          cand.semMult >= PREFIX_W_SKIP_GOV_MIN_SEM_MULT ||
          voStrength >= PREFIX_W_VO_SKIP_MIN_STRENGTH;
        if (isStrongTriGov || !semAlignedOrStrongVo) return 0;
        const baseMult = ctxMatch ? PREFIX_W_SKIP_GOV_WITH_CTX_MULT : PREFIX_W_SKIP_GOV_NO_CTX_MULT;
        const mult = voStrength > 0 ? baseMult * (1 + voStrength * PREFIX_W_VO_SKIP_BONUS_SCALE) : baseMult;
        return cand.score * mult - cand.score;
      }
    },
    {
      id: 'prefix.semantic_boost',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Тематический косинусный буст по эмбеддингам контекста',
      score(cand, state) {
        if (!state.semanticCtxVec) return 0;
        const semMult = cand.semMult;
        if (!(semMult > 1)) return 0;
        const ctxMatch = cand.ctxMatch;
        const isStrongTri = ctxMatch && (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'starter_trigram');
        const mult = isStrongTri ? 1 + (semMult - 1) * PREFIX_W_STRONG_TRI_SEM_DAMP : semMult;
        return cand.score * mult - cand.score;
      }
    },
    {
      id: 'prefix.dismissal_penalty',
      pipeline: 'prefix',
      stage: 'scoring',
      description: 'Адаптивный штраф за ранее отклонённые пользователем подсказки',
      score(cand, state) {
        if (!cand.dRec) return 0;
        const mult = computeDismissalMultiplier(cand.dRec, state.nowMs);
        return cand.score * mult - cand.score;
      }
    }
  ]);

  registerPipelineScorers('prefix', [
    {
      id: 'prefix.semantic_floor',
      pipeline: 'prefix',
      stage: 'semantic_floor',
      description: 'Инъекция и семантический floor кандидатов на коротких префиксах (1–2 буквы)'
    },
    {
      id: 'prefix.neural_rerank',
      pipeline: 'prefix',
      stage: 'neural',
      description: 'Локальный 2-слойный int8-трансформер в префиксном ранжировании'
    },
    {
      id: 'prefix.neural_override_floor',
      pipeline: 'prefix',
      stage: 'neural',
      description: 'Порог выхода уверенного нейро-лидера на #1 в префиксном ранжировании'
    },
    {
      id: 'prefix.domain_style',
      pipeline: 'prefix',
      stage: 'neural',
      description: 'Локальная адаптация стиля домена/сайта (on-device centroid bias)'
    }
  ]);

  function resolvePrefixHeadGovernor(prevLower, prev2Lower, prev3Lower, prevIsRu, prevIsEn, ruTargetSlot, context, foldCfg, activeLangSet) {
    const isSkipModifierForGov = Boolean(
      prevLower &&
        (prev2Lower || prev3Lower) &&
        ((prevIsEn &&
          (EN_DETERMINERS.has(prevLower) ||
            EN_ATTRIBUTIVE_ADJS.has(prevLower) ||
            EN_NOUN_MODIFIERS.has(prevLower) ||
            prevLower === 'to')) ||
          (prevIsRu &&
            ruTargetSlot &&
            (ruTargetSlot.prevIsAdj ||
              ruTargetSlot.source === 'prep' ||
              ruTargetSlot.source === 'det' ||
              ruTargetSlot.source === 'num' ||
              ruTargetSlot.source === 'intersect')))
    );
    let headGovWord = '';
    if (isSkipModifierForGov) {
      let candGov = prev2Lower;
      if (candGov && prev3Lower) {
        const candGovFold = prevIsRu && candGov.indexOf('ё') !== -1 ? candGov.replace(/ё/g, 'е') : candGov;
        if (
          SEMANTIC_CTX_STOPWORDS.has(candGovFold) ||
          SEMANTIC_CTX_GENERIC_MODS.has(candGovFold) ||
          (prevIsRu && typeof RU_SKIP_INTENSIFIERS !== 'undefined' && RU_SKIP_INTENSIFIERS.has(candGovFold)) ||
          (prevIsEn && (EN_DETERMINERS.has(candGov) || EN_ATTRIBUTIVE_ADJS.has(candGov)))
        ) {
          candGov = prev3Lower;
        }
      }
      if (candGov && candGov.length >= 3) {
        const cgFold = prevIsRu && candGov.indexOf('ё') !== -1 ? candGov.replace(/ё/g, 'е') : candGov;
        if (!SEMANTIC_CTX_STOPWORDS.has(cgFold) && !SEMANTIC_CTX_GENERIC_MODS.has(cgFold)) {
          headGovWord = candGov;
        }
      }
    }

    let skipGovWords = null;
    let skipVerbObjMap = null;
    if (headGovWord) {
      const govNorm = normalizeWithFold(headGovWord, foldCfg);
      const addSkipGov = (w) => {
        if (!w || w.length < 3) return;
        const wl = String(w).trim().toLowerCase();
        if (!wl || SEMANTIC_CTX_STOPWORDS.has(wl)) return;
        if (!skipGovWords) skipGovWords = new Set();
        skipGovWords.add(wl);
        const wn = normalizeWithFold(wl, foldCfg);
        if (wn && wn !== wl) skipGovWords.add(wn);
      };
      const addSkipVo = (w, strength) => {
        if (!w || w.length < 3 || !(strength > 0)) return;
        const wl = String(w).trim().toLowerCase();
        if (!wl || SEMANTIC_CTX_STOPWORDS.has(wl)) return;
        addSkipGov(wl);
        if (!skipVerbObjMap) skipVerbObjMap = new Map();
        const prevS = skipVerbObjMap.get(wl) || 0;
        if (strength > prevS) skipVerbObjMap.set(wl, strength);
        const wn = normalizeWithFold(wl, foldCfg);
        if (wn && wn !== wl) {
          const prevSn = skipVerbObjMap.get(wn) || 0;
          if (strength > prevSn) skipVerbObjMap.set(wn, strength);
        }
      };
      const gUBi = context.bigramsByPrev && (context.bigramsByPrev.get(headGovWord) || (govNorm !== headGovWord ? context.bigramsByPrev.get(govNorm) : null));
      if (gUBi) {
        for (let i = 0; i < gUBi.length; i += 1) addSkipGov(gUBi[i].next);
      }
      const gSBi = context.starterBigramsByPrev && (context.starterBigramsByPrev.get(headGovWord) || (context.starterBigramsByNorm ? context.starterBigramsByNorm.get(govNorm) : null));
      if (gSBi) {
        for (let i = 0; i < gSBi.length; i += 1) addSkipGov(gSBi[i]);
      }
      if (context.corpusNgrams && typeof forEachCorpusBigram === 'function') {
        forEachCorpusBigram(context.corpusNgrams, headGovWord, govNorm, true, activeLangSet, (w) => {
          addSkipGov(w);
        });
        if (typeof forEachCorpusVerbObject === 'function') {
          forEachCorpusVerbObject(context.corpusNgrams, headGovWord, govNorm, true, activeLangSet, (objW, strength) => {
            addSkipVo(objW, strength);
          });
        }
      } else {
        const gCBi = context.corpusBigramsByPrev && (context.corpusBigramsByPrev.get(headGovWord) || (context.corpusBigramsByNorm ? context.corpusBigramsByNorm.get(govNorm) : null));
        if (gCBi) {
          for (let i = 0; i < gCBi.length; i += 1) {
            if (!activeLangSet || !gCBi[i].lang || activeLangSet.has(gCBi[i].lang)) {
              addSkipGov(gCBi[i].word);
            }
          }
        }
      }
    }
    return { headGovWord, skipGovWords, skipVerbObjMap };
  }

  function buildPrefixContext(index, normPrefix, lowerPrefix, limit, options, ctx) {
    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const hyphenSupport = opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLang = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const prevLower = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const prev3Lower = opts.prev3Word ? String(opts.prev3Word).trim().toLowerCase() : '';
    const prev4Lower = opts.prev4Word ? String(opts.prev4Word).trim().toLowerCase() : '';
    const prevPunct = opts.prevPunct ? String(opts.prevPunct).trim() : '';
    const prevClauseLower = opts.prevClauseWord ? String(opts.prevClauseWord).trim().toLowerCase() : '';
    const isBOS = Boolean(opts.isBOS);
    const sessionWords = Array.isArray(opts.sessionWords) ? opts.sessionWords : [];
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const disabledScorers = normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers);

    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < PREFIX_W_TOPIC_MAX_WORDS; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }
    let distinctTopicCount = 0;
    if (topicSet && topicSet.size > 0) {
      for (const tw of topicSet) {
        if (tw !== prevLower) distinctTopicCount += 1;
      }
    }
    const activeLangSet = index && index.activeLangSet ? index.activeLangSet : null;
    const nowMs =
      Number.isFinite(context.nowMs)
        ? context.nowMs
        : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now());
    const ctxLookup = prevLower
      ? buildQueryContextLookup(prev2Lower, prevLower, context, foldCfg, activeLangSet)
      : null;

    const ruMorph = context.ruMorph || null;
    const extraSlotCtx =
      prev3Lower || prev4Lower || prevPunct || prevClauseLower
        ? { prev3Word: prev3Lower, prev4Word: prev4Lower, prevPunct, prevClauseWord: prevClauseLower }
        : null;
    const ruTargetSlot =
      (prevLower || (prevPunct === ',' && prevClauseLower)) &&
      ruMorph &&
      (!activeLangSet || activeLangSet.has('ru')) &&
      typeof inferRuTargetSlot === 'function'
        ? inferRuTargetSlot(prev2Lower, prevLower, ruMorph, extraSlotCtx)
        : null;

    const prevIsRu = Boolean(
      (prevLower && prevLower.charCodeAt(0) >= 1040) ||
        (ruTargetSlot && ruTargetSlot.source === 'rel_clause')
    );
    const prevIsEn = Boolean(prevLower && prevLower.charCodeAt(0) <= 122);
    const hasGrammarCtx = Boolean(prevLower || (ruTargetSlot && ruTargetSlot.source === 'rel_clause'));

    const semanticEnabled =
      !opts.disableSemanticBoost &&
      (opts.semanticRerank !== undefined ? opts.semanticRerank !== false : settings.semanticRerank !== false);
    const neuralEnabled =
      !opts.disableSemanticBoost &&
      (opts.neuralRerank !== undefined
        ? opts.neuralRerank !== false
        : opts.semanticRerank === false
          ? false
          : settings.neuralRerank !== false);
    const siteStyleEnabled =
      !opts.disableSemanticBoost &&
      (opts.siteStyleAdaptation !== undefined
        ? opts.siteStyleAdaptation !== false
        : settings.siteStyleAdaptation !== false);
    const domainProfile =
      siteStyleEnabled && opts.siteHost && typeof classifySiteDomain === 'function'
        ? classifySiteDomain(opts.siteHost)
        : '';

    const { headGovWord, skipGovWords, skipVerbObjMap } = resolvePrefixHeadGovernor(
      prevLower, prev2Lower, prev3Lower, prevIsRu, prevIsEn, ruTargetSlot, context, foldCfg, activeLangSet
    );

    let semanticCtxVec = null;
    let semanticLangId = '';
    let headGovRow = -1;
    if (
      semanticEnabled &&
      context.semanticEmbeddings &&
      (prevLower || prev2Lower || topicWords.length > 0)
    ) {
      const detectedLang = detectQueryLanguage(normPrefix, index.activeLangs);
      semanticLangId = detectedLang
        ? detectedLang.id
        : detectWordLangIdForUserEntry(normPrefix, context.registry, foldCfg);
      if (semanticLangId === 'ru' || semanticLangId === 'en') {
        semanticCtxVec = buildSemanticContextVector(
          topicWords,
          headGovWord || prev2Lower,
          prevLower,
          context.semanticEmbeddings,
          semanticLangId,
          semanticLangId === 'ru' ? ruMorph : null
        );
        if (headGovWord && typeof lookupSemanticVectorRow === 'function') {
          headGovRow = lookupSemanticVectorRow(
            context.semanticEmbeddings,
            semanticLangId,
            headGovWord,
            semanticLangId === 'ru' ? ruMorph : null
          );
        }
      }
    }

    const dismissalBucket =
      context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0
        ? context.dismissalsByPrefix.get(normPrefix) || null
        : null;

    return {
      index,
      normPrefix,
      lowerPrefix,
      len: normPrefix.length,
      limit,
      opts,
      context,
      foldCfg,
      settings,
      yoMode,
      hyphenSupport,
      priorityLang,
      prevLower,
      prev2Lower,
      prev3Lower,
      prev4Lower,
      prevPunct,
      prevClauseLower,
      isBOS,
      sessionWords,
      topicWords,
      topicSet,
      distinctTopicCount,
      hasDistinctTopicWord: distinctTopicCount > 0,
      activeLangSet,
      learningEnabled: settings.learningEnabled !== false,
      strictYoEnabled: yoMode === 'force',
      foldEquivalence: yoMode !== 'off',
      userDict: context.userDict || {},
      userDictEntries: context.userDictEntries || [],
      userBoosts: context.userBoosts || {},
      userBoostTimestamps: context.userBoostTimestamps || null,
      ignoredWordsSet: context.ignoredWordsSet,
      nowMs,
      ctxLookup,
      ruMorph,
      ruTargetSlot,
      prevIsRu,
      prevIsEn,
      hasGrammarCtx,
      semanticEnabled,
      neuralEnabled,
      siteStyleEnabled,
      domainProfile,
      neuralMeta: null,
      headGovWord,
      headGovRow,
      skipGovWords,
      skipVerbObjMap,
      semanticCtxVec,
      semanticLangId,
      dismissalBucket,
      disabledScorers,
      scoredMap: new Map(),
      protectedCtxScoreMin: Infinity,
      bigramCtxWords: new Set(),
      personalProtectedWords: new Set(),
      starterTriWords: new Set(),
      sourceMap: new Map(),
      lastAppliedSource: '',
      scratchCand: {
        score: 0,
        displayWord: '',
        rawWord: '',
        candNormHint: '',
        ctxMatch: null,
        dRec: null,
        hasTopic: false,
        gMult: 1,
        semMult: 1,
        isSkipGov: false,
        voStrength: 0,
        appliedSource: ''
      }
    };
  }

  function getPrefixRuGrammarMult(state, word) {
    if (!state.prevIsRu) return 1;
    if (state.ruTargetSlot && state.ruMorph && typeof scoreRuSlotAgreement === 'function') {
      const m = scoreRuSlotAgreement(word, state.ruTargetSlot, state.ruMorph);
      if (m !== 1) {
        if (m > 1 && state.prevLower === 'по') {
          const oldM = getRuGrammarCaseMultiplier(state.prev2Lower, state.prevLower, word);
          if (oldM > m) return oldM;
        }
        return m;
      }
    }
    return getRuGrammarCaseMultiplier(state.prev2Lower, state.prevLower, word);
  }

  function pickPrefixDisplayWord(state, word, normHint) {
    if (state.strictYoEnabled && (normHint !== undefined ? normHint === word : normalizeWithFold(word, state.foldCfg) === word)) {
      const yoForm = state.index.strictYoMap.get(word);
      if (yoForm && !Object.prototype.hasOwnProperty.call(state.userDict, word) && !isIgnored(yoForm, state.ignoredWordsSet)) {
        return yoForm;
      }
    }
    return word;
  }

  // Этап 2 + Этап 3: извлечение признаков и прогон конвейера PREFIX_SCORERS
  function extractAndScorePrefixCandidate(state, baseScore, displayWord, rawWord, candNormHint, baseFreqHint, hasUserBoost) {
    const cand = state.scratchCand;
    cand.score = baseScore;
    cand.displayWord = displayWord;
    cand.rawWord = rawWord;
    cand.candNormHint = candNormHint || '';
    cand.appliedSource = '';

    let ctxMatch = null;
    if (state.ctxLookup) {
      const candNorm = candNormHint || normalizeWithFold(displayWord, state.foldCfg);
      ctxMatch = lookupContextMatch(state.ctxLookup, displayWord, candNorm, state.foldCfg);
      if (!ctxMatch && rawWord !== displayWord) {
        ctxMatch = lookupContextMatch(state.ctxLookup, rawWord, null, state.foldCfg);
      }
    }
    cand.ctxMatch = ctxMatch;

    const dRec = state.dismissalBucket
      ? state.dismissalBucket.get(displayWord) ||
        (rawWord !== displayWord ? state.dismissalBucket.get(rawWord) : null)
      : null;
    cand.dRec = dRec;
    cand.hasTopic = Boolean(state.topicSet && (state.topicSet.has(displayWord) || state.topicSet.has(rawWord)));

    let gMult = 1;
    if (
      state.hasGrammarCtx &&
      (!ctxMatch || ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram')
    ) {
      gMult =
        (state.prevIsRu ? getPrefixRuGrammarMult(state, displayWord) : 1) *
        (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, displayWord) : 1);
    }
    cand.gMult = gMult;

    let semMult = 1;
    if (state.semanticCtxVec) {
      semMult = computeSemanticBoost(
        state.semanticCtxVec,
        displayWord,
        state.context.semanticEmbeddings,
        state.semanticLangId,
        state.semanticLangId === 'ru' ? state.ruMorph : null
      );
    }
    cand.semMult = semMult;
    cand.isSkipGov = Boolean(
      state.skipGovWords && (state.skipGovWords.has(displayWord) || (candNormHint && state.skipGovWords.has(candNormHint)))
    );
    cand.voStrength =
      cand.isSkipGov && state.skipVerbObjMap
        ? (state.skipVerbObjMap.get(displayWord) || (candNormHint ? state.skipVerbObjMap.get(candNormHint) : 0) || 0)
        : 0;

    const score = runScorerPipeline(PREFIX_SCORERS, cand, state, state.disabledScorers);
    state.lastAppliedSource = cand.appliedSource;

    if (!dRec && ctxMatch) {
      if (ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram') {
        state.bigramCtxWords.add(displayWord);
      } else if (
        (ctxMatch.tier === 'user_trigram' ||
          ctxMatch.tier === 'starter_trigram' ||
          ctxMatch.tier === 'corpus_trigram' ||
          ctxMatch.tier === 'user_bigram') &&
        score > 0 &&
        score < state.protectedCtxScoreMin
      ) {
        state.protectedCtxScoreMin = score;
      }
      if (ctxMatch.tier === 'user_trigram' || ctxMatch.tier === 'user_bigram') {
        state.personalProtectedWords.add(displayWord);
      } else if (ctxMatch.tier === 'starter_trigram') {
        state.starterTriWords.add(displayWord);
      }
    }

    return score;
  }

  function considerPrefixCandidateIdx(state, idx) {
    const index = state.index;
    const rawWord = index.words[idx];
    if (!state.hyphenSupport && rawWord.indexOf('-') !== -1) return false;
    if (!state.foldEquivalence && !rawWord.startsWith(state.lowerPrefix)) return false;

    const displayWord = pickPrefixDisplayWord(state, rawWord, index.norms[idx]);
    if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet) || isIgnored(rawWord, state.ignoredWordsSet)) {
      return false;
    }

    const baseFreq = index.freqs[idx];
    let boostCount = 0;
    let boostTs = 0;
    if (state.learningEnabled) {
      if (state.userBoosts[displayWord]) {
        boostCount = state.userBoosts[displayWord];
        boostTs = state.userBoostTimestamps ? (state.userBoostTimestamps[displayWord] || 0) : 0;
      } else if (state.userBoosts[rawWord]) {
        boostCount = state.userBoosts[rawWord];
        boostTs = state.userBoostTimestamps ? (state.userBoostTimestamps[rawWord] || 0) : 0;
      }
    }
    const prioMult = resolveWordLangPriorityWeight(getWordLangId(index, idx), state.priorityLang);
    const baseScore = (baseFreq + computeEffectiveBoostScore(boostCount, boostTs, state.nowMs)) * prioMult;
    const score = extractAndScorePrefixCandidate(
      state,
      baseScore,
      displayWord,
      rawWord,
      index.norms[idx],
      baseFreq,
      boostCount > 0
    );

    const prevScore = state.scoredMap.get(displayWord) || 0;
    if (score > prevScore) {
      state.scoredMap.set(displayWord, score);
      if (state.lastAppliedSource) {
        const curSrc = state.sourceMap.get(displayWord);
        if (curSrc !== 'userDict' && curSrc !== 'session') {
          state.sourceMap.set(displayWord, state.lastAppliedSource);
        }
      }
    }
    return true;
  }

  function injectPrefixContextWord(state, rawCandWord, isTopicWord) {
    if (!rawCandWord) return;
    const w = String(rawCandWord).trim().toLowerCase();
    if (!w || (!state.hyphenSupport && w.indexOf('-') !== -1)) return;
    const wNorm = normalizeWithFold(w, state.foldCfg);
    if (state.foldEquivalence ? !wNorm.startsWith(state.normPrefix) : !w.startsWith(state.lowerPrefix)) return;

    const candLang = detectWordLangIdForUserEntry(w, state.context.registry, state.foldCfg);
    if (state.activeLangSet && candLang && !state.activeLangSet.has(candLang)) return;

    const exactIdx = findExactWordIndexByNorm(state.index, w, wNorm);
    if (exactIdx !== -1) {
      considerPrefixCandidateIdx(state, exactIdx);
      return;
    }

    const normIndices = state.foldEquivalence ? lookupNormIndices(state.index, wNorm) : null;
    if (normIndices && normIndices.length > 0) {
      considerPrefixCandidateIdx(state, normIndices[0]);
      return;
    }

    if (isTopicWord) {
      const displayWord = pickPrefixDisplayWord(state, w);
      if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet)) return;
      const prioMult = resolveWordLangPriorityWeight(candLang, state.priorityLang);
      const boost = state.learningEnabled ? (state.userBoosts[displayWord] || 0) : 0;
      const boostTs = state.learningEnabled && boost > 0 && state.userBoostTimestamps ? (state.userBoostTimestamps[displayWord] || 0) : 0;
      const wTopicOovBaseFreq = T9_WEIGHTS.PREFIX_TOPIC_OOV_BASE_FREQ;
      const baseScore = (wTopicOovBaseFreq + computeEffectiveBoostScore(boost, boostTs, state.nowMs)) * prioMult;
      const score = extractAndScorePrefixCandidate(state, baseScore, displayWord, w, wNorm, wTopicOovBaseFreq, boost > 0);
      const prevScore = state.scoredMap.get(displayWord) || 0;
      if (score > prevScore) {
        state.scoredMap.set(displayWord, score);
      }
    }
  }

  // Этап 1A: словарные кандидаты (hotShortBuckets + склонение hot + бинарный диапазон префикса)
  function generatePrefixDictCandidates(state) {
    const index = state.index;
    const normPrefix = state.normPrefix;
    const lowerPrefix = state.lowerPrefix;
    let handledFast = false;

    if (state.len <= 2) {
      const hot = index.hotShortBuckets.get(normPrefix);
      if (hot && hot.length > 0) {
        let validCount = 0;
        const earlyStopCap = state.prevLower || state.semanticCtxVec
          ? hot.length
          : state.limit * T9_WEIGHTS.PREFIX_HOT_EARLY_STOP_FACTOR;
        for (let i = 0; i < hot.length; i += 1) {
          if (considerPrefixCandidateIdx(state, hot[i])) {
            validCount += 1;
            if (validCount >= earlyStopCap) break;
          }
        }
        if (state.scoredMap.size >= state.limit || hot.length < SHORT_BUCKET_CAP) {
          handledFast = true;
        }
        if (
          state.ruTargetSlot &&
          state.ruMorph &&
          state.ruTargetSlot.readings &&
          state.ruTargetSlot.readings.length > 0 &&
          (state.ruTargetSlot.strength === 'strong' ||
            (!state.ruTargetSlot.prevIsAdj && state.ruTargetSlot.source === 'verb' && state.ruTargetSlot.caseMask !== 0 && !state.ruTargetSlot.isInfinitive)) &&
          typeof inflectRuToSlot === 'function'
        ) {
          const canInflectNounHot = state.ruTargetSlot.strength === 'strong';
          const canInflectAdjHot = !state.ruTargetSlot.prevIsAdj && typeof inflectRuAdjToSlot === 'function';
          const outIdxs = [];
          const infOptsHot = {
            yoMode: state.yoMode,
            hyphenSupport: state.hyphenSupport,
            prefixNorm: state.foldEquivalence ? normPrefix : '',
            _outIndices: outIdxs,
            _skipExistingSet: state.scoredMap
          };
          for (let i = 0; i < hot.length; i += 1) {
            const hotIdx = hot[i];
            if (getWordLangId(index, hotIdx) !== 'ru') continue;
            const rawW = index.words[hotIdx];
            const foldedW = index.norms[hotIdx];
            outIdxs.length = 0;
            let infList = null;
            if (canInflectNounHot && state.ruMorph.nounMap.has(foldedW)) {
              infList = inflectRuToSlot(foldedW, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, infOptsHot, state.context);
            } else if (canInflectAdjHot && state.ruMorph.adjMap.has(foldedW)) {
              infList = inflectRuAdjToSlot(foldedW, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, infOptsHot, state.context);
            }
            if (!infList || infList.length === 0) continue;
            for (let k = 0; k < infList.length; k += 1) {
              const infW = infList[k];
              if (infW && infW !== rawW && !state.scoredMap.has(infW)) {
                const foundIdx = outIdxs[k];
                if (foundIdx !== undefined && foundIdx >= 0) {
                  if (state.foldEquivalence || index.words[foundIdx].startsWith(lowerPrefix)) {
                    considerPrefixCandidateIdx(state, foundIdx);
                  }
                } else {
                  const infNorm = normalizeWithFold(infW, state.foldCfg);
                  if (state.foldEquivalence ? infNorm.startsWith(normPrefix) : infW.startsWith(lowerPrefix)) {
                    const exactInfIdx = findExactWordIndexByNorm(index, infW, infNorm);
                    if (exactInfIdx !== -1) {
                      considerPrefixCandidateIdx(state, exactInfIdx);
                    } else if (state.foldEquivalence) {
                      const normIdxs = lookupNormIndices(index, infNorm);
                      if (normIdxs && normIdxs.length > 0) considerPrefixCandidateIdx(state, normIdxs[0]);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    if (handledFast) return;

    const range = findPrefixRange(index.norms, index.sortedIndices, normPrefix);
    const span = range.end - range.start;
    const wDirectScanMaxSpan = T9_WEIGHTS.PREFIX_DIRECT_SCAN_MAX_SPAN;
    if (span <= wDirectScanMaxSpan) {
      for (let p = range.start; p < range.end; p += 1) {
        considerPrefixCandidateIdx(state, index.sortedIndices[p]);
      }
      return;
    }

    const wKeepCtxFactor = T9_WEIGHTS.PREFIX_SCAN_KEEP_CTX_FACTOR;
    const wKeepCtxMin = T9_WEIGHTS.PREFIX_SCAN_KEEP_CTX_MIN;
    const wKeepPlainFactor = T9_WEIGHTS.PREFIX_SCAN_KEEP_PLAIN_FACTOR;
    const wKeepPlainMin = T9_WEIGHTS.PREFIX_SCAN_KEEP_PLAIN_MIN;
    const wPruneSemFactor = T9_WEIGHTS.PREFIX_SCAN_PRUNE_SEM_FACTOR;
    const wPrunePrevFactor = T9_WEIGHTS.PREFIX_SCAN_PRUNE_PREV_FACTOR;
    const wScanCtxPrelimMult = T9_WEIGHTS.PREFIX_SCAN_CTX_PRELIM_MULT;
    const useNgramScan = !isScorerDisabled(state.disabledScorers, 'prefix.ngram_context');
    const useGramScan = !isScorerDisabled(state.disabledScorers, 'prefix.grammar_morph');
    const useSemScan = !isScorerDisabled(state.disabledScorers, 'prefix.semantic_boost');
    const maxKeep = state.prevLower || state.semanticCtxVec
      ? Math.max(state.limit * wKeepCtxFactor, wKeepCtxMin)
      : Math.max(state.limit * wKeepPlainFactor, wKeepPlainMin);
    const topIdx = [];
    const topScore = [];
    let minScore = -1;
    let minSlot = 0;

    for (let p = range.start; p < range.end; p += 1) {
      const idx = index.sortedIndices[p];
      const prioMult = resolveWordLangPriorityWeight(getWordLangId(index, idx), state.priorityLang);
      const rawScore = index.freqs[idx] * prioMult;
      if (
        topIdx.length >= maxKeep &&
        (!state.prevLower
          ? (state.semanticCtxVec ? rawScore * wPruneSemFactor <= minScore : rawScore <= minScore)
          : rawScore * wPrunePrevFactor <= minScore)
      ) {
        continue;
      }

      const rawWord = index.words[idx];
      if (!state.hyphenSupport && rawWord.indexOf('-') !== -1) continue;
      if (!state.foldEquivalence && !rawWord.startsWith(lowerPrefix)) continue;

      const displayWord = pickPrefixDisplayWord(state, rawWord, index.norms[idx]);
      if (displayWord === lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet) || isIgnored(rawWord, state.ignoredWordsSet)) {
        continue;
      }

      let scanScore = rawScore;
      if (state.hasGrammarCtx) {
        if (state.ctxLookup && state.ctxLookup.has(index.norms[idx])) {
          if (useNgramScan) scanScore *= wScanCtxPrelimMult;
        } else if (useGramScan) {
          const gMult =
            (state.prevIsRu ? getPrefixRuGrammarMult(state, displayWord) : 1) *
            (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, displayWord) : 1);
          if (gMult !== 1) scanScore *= gMult;
        }
      }
      if (state.semanticCtxVec && useSemScan) {
        const semMult = computeSemanticBoost(
          state.semanticCtxVec,
          displayWord,
          state.context.semanticEmbeddings,
          state.semanticLangId,
          state.semanticLangId === 'ru' ? state.ruMorph : null
        );
        if (semMult > 1) scanScore *= semMult;
      }
      if (topIdx.length >= maxKeep && scanScore <= minScore) continue;

      if (topIdx.length < maxKeep) {
        const slot = topIdx.length;
        topIdx.push(idx);
        topScore.push(scanScore);
        if (slot === 0 || scanScore < minScore) {
          minScore = scanScore;
          minSlot = slot;
        }
      } else {
        topIdx[minSlot] = idx;
        topScore[minSlot] = scanScore;
        minScore = topScore[0];
        minSlot = 0;
        for (let t = 1; t < maxKeep; t += 1) {
          if (topScore[t] < minScore) {
            minScore = topScore[t];
            minSlot = t;
          }
        }
      }
    }

    for (let i = 0; i < topIdx.length; i += 1) {
      considerPrefixCandidateIdx(state, topIdx[i]);
    }
  }

  // Этап 1B: персональные бусты и личный словарь (userDict с эвристическим автосклонением)
  function generatePrefixUserCandidates(state) {
    const firstNormChar = state.normPrefix[0];
    if (state.learningEnabled) {
      const indexedBoostBucket =
        state.context.userBoostsByFirstChar && firstNormChar
          ? state.context.userBoostsByFirstChar.get(firstNormChar)
          : null;
      if (indexedBoostBucket) {
        for (let i = 0; i < indexedBoostBucket.length; i += 1) {
          const item = indexedBoostBucket[i];
          const word = item.word;
          const boost = item.boost;
          if (!boost || boost <= 0) continue;
          if (!state.hyphenSupport && word.indexOf('-') !== -1) continue;
          const displayWord = pickPrefixDisplayWord(state, word);
          if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet)) continue;
          const norm = displayWord === word ? item.norm : normalizeWithFold(displayWord, state.foldCfg);
          if (state.foldEquivalence ? !norm.startsWith(state.normPrefix) : !displayWord.startsWith(state.lowerPrefix)) continue;

          const baseFreq = getBaseFrequency(state.index, word, state.foldCfg);
          const langId =
            displayWord === word && item.langId
              ? item.langId
              : detectWordLangIdForUserEntry(displayWord, state.context.registry, state.foldCfg);
          const prioMult = resolveWordLangPriorityWeight(langId, state.priorityLang);
          const boostTs = item.updatedAt || (state.userBoostTimestamps ? (state.userBoostTimestamps[word] || 0) : 0);
          const baseScore = (baseFreq + computeEffectiveBoostScore(boost, boostTs, state.nowMs)) * prioMult;
          const nextScore = extractAndScorePrefixCandidate(state, baseScore, displayWord, word, norm, baseFreq, true);
          const prevScore = state.scoredMap.get(displayWord) || 0;
          if (nextScore > prevScore) {
            state.scoredMap.set(displayWord, nextScore);
            if (state.lastAppliedSource) {
              const curSrc = state.sourceMap.get(displayWord);
              if (curSrc !== 'userDict' && curSrc !== 'session') {
                state.sourceMap.set(displayWord, state.lastAppliedSource);
              }
            }
          }
        }
      } else if (!state.context.userBoostsByFirstChar) {
        const boostKeys = Object.keys(state.userBoosts);
        for (let i = 0; i < boostKeys.length; i += 1) {
          const word = boostKeys[i];
          const boost = state.userBoosts[word];
          if (!boost || boost <= 0) continue;
          if (!state.hyphenSupport && word.indexOf('-') !== -1) continue;
          const displayWord = pickPrefixDisplayWord(state, word);
          if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet)) continue;
          const norm = normalizeWithFold(displayWord, state.foldCfg);
          if (state.foldEquivalence ? !norm.startsWith(state.normPrefix) : !displayWord.startsWith(state.lowerPrefix)) continue;

          const baseFreq = getBaseFrequency(state.index, word, state.foldCfg);
          const prioMult = resolveWordLangPriorityWeight(
            detectWordLangIdForUserEntry(displayWord, state.context.registry, state.foldCfg),
            state.priorityLang
          );
          const boostTs = state.userBoostTimestamps ? (state.userBoostTimestamps[word] || 0) : 0;
          const baseScore = (baseFreq + computeEffectiveBoostScore(boost, boostTs, state.nowMs)) * prioMult;
          const nextScore = extractAndScorePrefixCandidate(state, baseScore, displayWord, word, norm, baseFreq, true);
          const prevScore = state.scoredMap.get(displayWord) || 0;
          if (nextScore > prevScore) {
            state.scoredMap.set(displayWord, nextScore);
            if (state.lastAppliedSource) {
              const curSrc = state.sourceMap.get(displayWord);
              if (curSrc !== 'userDict' && curSrc !== 'session') {
                state.sourceMap.set(displayWord, state.lastAppliedSource);
              }
            }
          }
        }
      }
    }

    const userDictBucket =
      state.context.userDictByFirstChar && firstNormChar
        ? state.context.userDictByFirstChar.get(firstNormChar)
        : state.userDictEntries;
    if (!userDictBucket || userDictBucket.length === 0) return;

    const canInflectUserRu =
      state.ruTargetSlot &&
      state.ruMorph &&
      state.ruTargetSlot.readings &&
      state.ruTargetSlot.readings.length > 0 &&
      (!state.activeLangSet || state.activeLangSet.has('ru')) &&
      typeof inflectRuToSlot === 'function';
    const userInfOpts = canInflectUserRu
      ? {
          yoMode: state.yoMode,
          hyphenSupport: state.hyphenSupport,
          allowInflectedInput: false,
          allowUnindexed: true,
          prefixNorm: state.foldEquivalence ? state.normPrefix : '',
          maxForms: 2
        }
      : null;
    const wUserInfPrimaryMult = T9_WEIGHTS.PREFIX_USER_INFLECT_PRIMARY_MULT;
    const wUserInfSecondaryMult = T9_WEIGHTS.PREFIX_USER_INFLECT_SECONDARY_MULT;

    for (let i = 0; i < userDictBucket.length; i += 1) {
      const entry = userDictBucket[i];
      if (isIgnored(entry.word, state.ignoredWordsSet)) continue;
      if (!state.hyphenSupport && entry.word.indexOf('-') !== -1) continue;

      const langId = entry.langId || detectWordLangIdForUserEntry(entry.word, state.context.registry, state.foldCfg);
      const directMatch = state.foldEquivalence
        ? entry.norm.startsWith(state.normPrefix)
        : entry.word.startsWith(state.lowerPrefix);
      const stemMatch =
        !directMatch &&
        canInflectUserRu &&
        langId === 'ru' &&
        state.len >= 3 &&
        entry.norm.length >= state.len &&
        entry.norm.startsWith(state.normPrefix.slice(0, -1));
      if (!directMatch && !stemMatch) continue;

      const boost = state.learningEnabled ? (state.userBoosts[entry.word] || 0) : 0;
      const boostTs = state.learningEnabled && boost > 0 && state.userBoostTimestamps ? (state.userBoostTimestamps[entry.word] || 0) : 0;
      const prioMult = resolveWordLangPriorityWeight(langId, state.priorityLang);
      const baseUserScore =
        (computeUserDictScore(entry.count, entry.addedAt, state.nowMs) +
          computeEffectiveBoostScore(boost, boostTs, state.nowMs)) *
        prioMult;

      if (directMatch && entry.word !== state.lowerPrefix) {
        const score = extractAndScorePrefixCandidate(state, baseUserScore, entry.word, entry.word, entry.norm, baseUserScore, boost > 0);
        const prevScore = state.scoredMap.get(entry.word) || 0;
        if (score > prevScore) {
          state.scoredMap.set(entry.word, score);
        }
        state.sourceMap.set(entry.word, 'userDict');
        state.personalProtectedWords.add(entry.word);
      }

      if (canInflectUserRu && langId === 'ru') {
        const infForms = inflectRuToSlot(entry.norm, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, userInfOpts, state.context);
        const isCapEntry = Boolean(entry.word && entry.word[0] !== entry.word[0].toLowerCase());
        for (let k = 0; k < infForms.length; k += 1) {
          const rawInf = infForms[k];
          if (!rawInf || rawInf === entry.norm) continue;
          const infDisplay = isCapEntry ? rawInf[0].toUpperCase() + rawInf.slice(1) : rawInf;
          const infLower = infDisplay.toLowerCase();
          if (infLower === state.lowerPrefix || isIgnored(infLower, state.ignoredWordsSet)) continue;
          const infNorm = state.foldEquivalence ? normalizeWithFold(infLower, state.foldCfg) : infLower;
          if (state.foldEquivalence ? !infNorm.startsWith(state.normPrefix) : !infLower.startsWith(state.lowerPrefix)) continue;
          const infMult = k === 0 ? wUserInfPrimaryMult : wUserInfSecondaryMult;
          const infScore = extractAndScorePrefixCandidate(
            state,
            baseUserScore * infMult,
            infDisplay,
            infLower,
            infNorm,
            baseUserScore,
            boost > 0
          );
          const prevInfSc = state.scoredMap.get(infDisplay) || 0;
          if (infScore > prevInfSc) {
            state.scoredMap.set(infDisplay, infScore);
          }
          state.sourceMap.set(infDisplay, 'userDict');
          state.personalProtectedWords.add(infDisplay);
        }
      }
    }
  }

  // Этап 1C: прямая инъекция N-грамм, skip-глаголов, темы и Session Vocabulary
  function generatePrefixContextAndSessionCandidates(state) {
    const context = state.context;
    const activeLangSet = state.activeLangSet;

    if (state.prevLower) {
      const prevNorm = normalizeWithFold(state.prevLower, state.foldCfg);
      if (state.prev2Lower) {
        const prev2Norm = normalizeWithFold(state.prev2Lower, state.foldCfg);
        const pairKey = `${state.prev2Lower}\t${state.prevLower}`;
        const pairNorm = `${prev2Norm}\t${prevNorm}`;
        const uTri = context.trigramsByPair && (context.trigramsByPair.get(pairKey) || (pairNorm !== pairKey ? context.trigramsByPair.get(pairNorm) : null));
        if (uTri) {
          for (let i = 0; i < uTri.length; i += 1) injectPrefixContextWord(state, uTri[i].next, false);
        }
        const sTri = context.starterTrigramsByPair && (context.starterTrigramsByPair.get(pairKey) || (context.starterTrigramsByNorm ? context.starterTrigramsByNorm.get(pairNorm) : null));
        if (sTri) {
          for (let i = 0; i < sTri.length; i += 1) injectPrefixContextWord(state, sTri[i], false);
        }
        if (context.corpusNgrams && typeof forEachCorpusTrigram === 'function') {
          forEachCorpusTrigram(
            context.corpusNgrams,
            state.prev2Lower,
            prev2Norm,
            state.prevLower,
            prevNorm,
            state.foldEquivalence,
            activeLangSet,
            (w) => {
              injectPrefixContextWord(state, w, false);
            }
          );
        } else {
          const cTri = context.corpusTrigramsByPair && (context.corpusTrigramsByPair.get(pairKey) || (context.corpusTrigramsByNorm ? context.corpusTrigramsByNorm.get(pairNorm) : null));
          if (cTri) {
            for (let i = 0; i < cTri.length; i += 1) {
              if (!activeLangSet || !cTri[i].lang || activeLangSet.has(cTri[i].lang)) {
                injectPrefixContextWord(state, cTri[i].word, false);
              }
            }
          }
        }
      }
      const uBi = context.bigramsByPrev && (context.bigramsByPrev.get(state.prevLower) || (prevNorm !== state.prevLower ? context.bigramsByPrev.get(prevNorm) : null));
      if (uBi) {
        for (let i = 0; i < uBi.length; i += 1) injectPrefixContextWord(state, uBi[i].next, false);
      }
      const sBi = context.starterBigramsByPrev && (context.starterBigramsByPrev.get(state.prevLower) || (context.starterBigramsByNorm ? context.starterBigramsByNorm.get(prevNorm) : null));
      if (sBi) {
        for (let i = 0; i < sBi.length; i += 1) injectPrefixContextWord(state, sBi[i], false);
      }
      if (context.corpusNgrams && typeof forEachCorpusBigram === 'function') {
        forEachCorpusBigram(
          context.corpusNgrams,
          state.prevLower,
          prevNorm,
          state.foldEquivalence,
          activeLangSet,
          (w) => {
            injectPrefixContextWord(state, w, false);
          }
        );
      } else {
        const cBi = context.corpusBigramsByPrev && (context.corpusBigramsByPrev.get(state.prevLower) || (context.corpusBigramsByNorm ? context.corpusBigramsByNorm.get(prevNorm) : null));
        if (cBi) {
          for (let i = 0; i < cBi.length; i += 1) {
            if (!activeLangSet || !cBi[i].lang || activeLangSet.has(cBi[i].lang)) {
              injectPrefixContextWord(state, cBi[i].word, false);
            }
          }
        }
      }
    }

    if (state.skipGovWords) {
      for (const gw of state.skipGovWords) {
        if (gw[0] === state.normPrefix[0] || (state.foldEquivalence && gw[0] === 'ё' && state.normPrefix[0] === 'е')) {
          injectPrefixContextWord(state, gw, false);
        }
      }
    }

    if (state.topicSet) {
      const canInflectTopicRu =
        state.ruTargetSlot &&
        state.ruMorph &&
        state.ruTargetSlot.readings &&
        state.ruTargetSlot.readings.length > 0 &&
        (!activeLangSet || activeLangSet.has('ru')) &&
        typeof inflectRuToSlot === 'function';
      const topicInfOpts = canInflectTopicRu
        ? { yoMode: state.yoMode, hyphenSupport: state.hyphenSupport, allowInflectedInput: true, prefixNorm: state.foldEquivalence ? state.normPrefix : '' }
        : null;
      for (const tw of state.topicSet) {
        injectPrefixContextWord(state, tw, true);
        if (canInflectTopicRu) {
          const twFolded = tw.indexOf('ё') !== -1 ? tw.replace(/ё/g, 'е') : tw;
          const matchesFirstChar = twFolded[0] === state.normPrefix[0];
          const isSupp =
            !matchesFirstChar &&
            ((state.ruMorph.suppletiveLemmasSet && state.ruMorph.suppletiveLemmasSet.has(twFolded)) ||
              (state.ruMorph.suppletiveFormMap && state.ruMorph.suppletiveFormMap.has(twFolded)));
          if (matchesFirstChar || isSupp) {
            let infTopic = inflectRuToSlot(twFolded, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, topicInfOpts, context);
            if (
              infTopic.length === 0 &&
              !state.ruTargetSlot.prevIsAdj &&
              typeof inflectRuAdjToSlot === 'function'
            ) {
              infTopic = inflectRuAdjToSlot(twFolded, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, topicInfOpts, context);
            }
            for (let t = 0; t < infTopic.length; t += 1) {
              if (infTopic[t] !== tw) {
                injectPrefixContextWord(state, infTopic[t], true);
              }
            }
          }
        }
      }
    }

    if (state.sessionWords.length > 0) {
      generatePrefixSessionCandidates(state);
    }
  }

  function generatePrefixSessionCandidates(state) {
    const canInflectSessionRu =
      state.ruTargetSlot &&
      state.ruMorph &&
      state.ruTargetSlot.readings &&
      state.ruTargetSlot.readings.length > 0 &&
      (!state.activeLangSet || state.activeLangSet.has('ru')) &&
      typeof inflectRuToSlot === 'function';
    const sessInfOpts = canInflectSessionRu
      ? { yoMode: state.yoMode, hyphenSupport: state.hyphenSupport, allowInflectedInput: true, prefixNorm: state.foldEquivalence ? state.normPrefix : '' }
      : null;
    const wSessMaxWords = T9_WEIGHTS.PREFIX_SESSION_MAX_WORDS;
    const wSessBaseLen3 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN3;
    const wSessBaseLen2 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN2;
    const wSessBaseLen1 = T9_WEIGHTS.PREFIX_SESSION_BASE_LEN1;
    const wSessCountStep = T9_WEIGHTS.PREFIX_SESSION_COUNT_STEP;
    const wSessCountCap = T9_WEIGHTS.PREFIX_SESSION_COUNT_CAP;
    const wSessProperBonus = T9_WEIGHTS.PREFIX_SESSION_PROPER_BONUS;
    const wSessInflectMult = T9_WEIGHTS.PREFIX_SESSION_INFLECT_MULT;
    const useGram = !isScorerDisabled(state.disabledScorers, 'prefix.grammar_morph');
    const useDismiss = !isScorerDisabled(state.disabledScorers, 'prefix.dismissal_penalty');
    const capSess = Math.min(state.sessionWords.length, wSessMaxWords);

    for (let i = 0; i < capSess; i += 1) {
      const item = state.sessionWords[i];
      const rawSw = typeof item === 'string' ? item.trim() : (item && item.word ? String(item.word).trim() : '');
      if (!rawSw || rawSw.length < 3 || (!state.hyphenSupport && rawSw.indexOf('-') !== -1)) continue;
      const lowerSw = rawSw.toLowerCase();
      const normSw = state.foldEquivalence ? normalizeWithFold(lowerSw, state.foldCfg) : lowerSw;
      if (!normSw || isIgnored(lowerSw, state.ignoredWordsSet)) continue;

      const swLang = detectWordLangIdForUserEntry(normSw, state.context.registry, state.foldCfg);
      if (state.activeLangSet && swLang && !state.activeLangSet.has(swLang)) continue;
      const isProper = typeof item === 'object' && item.isProper !== undefined
        ? Boolean(item.isProper)
        : /^[А-ЯЁA-Z]/.test(rawSw);
      const hasMixedCase = /[A-ZА-ЯЁ]/.test(rawSw);
      const countHint = typeof item === 'object' ? (Number(item.count) || 1) : 1;
      const baseSessScore =
        ((state.len >= 3 ? wSessBaseLen3 : state.len === 2 ? wSessBaseLen2 : wSessBaseLen1) +
          Math.min(wSessCountCap, countHint * wSessCountStep) +
          (isProper ? wSessProperBonus : 0)) *
        resolveWordLangPriorityWeight(swLang, state.priorityLang);

      const pushSessCandidate = (candWord, candLower, candNorm, extraMult) => {
        if (!candWord || candLower === state.lowerPrefix || isIgnored(candLower, state.ignoredWordsSet)) return;
        if (state.foldEquivalence ? !candNorm.startsWith(state.normPrefix) : !candLower.startsWith(state.lowerPrefix)) return;
        const dRec = state.dismissalBucket
          ? state.dismissalBucket.get(candWord) || state.dismissalBucket.get(candLower)
          : null;
        let sc = baseSessScore * (extraMult || 1);
        if (state.hasGrammarCtx && useGram) {
          const gMult =
            (state.prevIsRu ? getPrefixRuGrammarMult(state, candLower) : 1) *
            (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, candLower) : 1);
          sc *= gMult;
        }
        if (dRec && useDismiss) sc *= computeDismissalMultiplier(dRec, state.nowMs);
        const existing = state.scoredMap.get(candWord) || state.scoredMap.get(candLower) || 0;
        if (sc > existing) {
          if (candWord !== candLower && state.scoredMap.has(candLower)) {
            state.scoredMap.delete(candLower);
          }
          state.scoredMap.set(candWord, sc);
        }
        state.sourceMap.set(candWord, 'session');
        state.personalProtectedWords.add(candWord);
      };

      let addedInflected = false;
      if (canInflectSessionRu && swLang === 'ru' && normSw[0] === state.normPrefix[0]) {
        const swFolded = lowerSw.indexOf('ё') !== -1 ? lowerSw.replace(/ё/g, 'е') : lowerSw;
        const infList = inflectRuToSlot(swFolded, state.ruTargetSlot, state.ruMorph, state.index, state.foldCfg, sessInfOpts, state.context);
        if (infList.length === 0 && isProper && swFolded.length >= 3) {
          const pCase = state.ruTargetSlot.primaryCase || state.ruTargetSlot.caseMask;
          const cands = [];
          const last = swFolded[swFolded.length - 1];
          const stem = swFolded.slice(0, -1);
          if (/[бвгджзклмнпрстфхцчшщ]$/.test(swFolded)) {
            if (pCase & (RU_CASE_GEN | RU_CASE_ACC)) cands.push(swFolded + 'а');
            if (pCase & RU_CASE_DAT) cands.push(swFolded + 'у');
            if (pCase & RU_CASE_INS) cands.push(swFolded + 'ом');
            if (pCase & RU_CASE_PRE) cands.push(swFolded + 'е');
          } else if (last === 'й') {
            if (pCase & (RU_CASE_GEN | RU_CASE_ACC)) cands.push(stem + 'я');
            if (pCase & RU_CASE_DAT) cands.push(stem + 'ю');
            if (pCase & RU_CASE_INS) cands.push(stem + 'ем');
            if (pCase & RU_CASE_PRE) cands.push(stem + 'е');
          } else if (last === 'а') {
            const prevC = stem[stem.length - 1];
            const isVelSib = /[гкхжшчщ]/.test(prevC);
            if (pCase & RU_CASE_GEN) cands.push(stem + (isVelSib ? 'и' : 'ы'));
            if (pCase & (RU_CASE_DAT | RU_CASE_PRE)) cands.push(stem + 'е');
            if (pCase & RU_CASE_ACC) cands.push(stem + 'у');
            if (pCase & RU_CASE_INS) cands.push(stem + 'ой');
          } else if (last === 'я') {
            const isIya = swFolded.endsWith('ия');
            if (pCase & RU_CASE_GEN) cands.push(stem + 'и');
            if (pCase & (RU_CASE_DAT | RU_CASE_PRE)) cands.push(stem + (isIya ? 'и' : 'е'));
            if (pCase & RU_CASE_ACC) cands.push(stem + 'ю');
            if (pCase & RU_CASE_INS) cands.push(stem + 'ей');
          }
          for (let c = 0; c < cands.length; c += 1) {
            const cf = cands[c];
            if (lookupNormIndices(state.index, cf)) {
              infList.push(cf);
              break;
            }
          }
        }
        for (let k = 0; k < infList.length; k += 1) {
          const iw = infList[k];
          const iwDisplay = isProper && iw ? iw[0].toUpperCase() + iw.slice(1) : iw;
          const iwNorm = state.foldEquivalence ? normalizeWithFold(iw, state.foldCfg) : iw;
          pushSessCandidate(iwDisplay, iw.toLowerCase(), iwNorm, wSessInflectMult);
          addedInflected = true;
        }
      }

      const displaySw = hasMixedCase ? rawSw : lowerSw;
      if (!addedInflected || !state.ruTargetSlot || scoreRuSlotAgreement(lowerSw, state.ruTargetSlot, state.ruMorph) >= 1) {
        pushSessCandidate(displaySw, lowerSw, normSw, 1);
      }
    }
  }

  // Этап 3B: семантический floor кандидатов на коротких префиксах (1–2 буквы)
  function applyPrefixSemanticFloor(state) {
    if (
      isScorerDisabled(state.disabledScorers, 'prefix.semantic_floor') ||
      !state.semanticCtxVec ||
      !state.hasDistinctTopicWord ||
      state.len > 2 ||
      !state.context.semanticEmbeddings ||
      typeof findSemanticPrefixCandidates !== 'function'
    ) {
      return;
    }

    const index = state.index;
    const hasStrongRuNominalSlot =
      state.semanticLangId === 'ru' &&
      state.ruMorph &&
      state.ruTargetSlot?.strength === 'strong' &&
      state.ruTargetSlot.expectsNominal;
    const semCandCap = hasStrongRuNominalSlot
      ? T9_WEIGHTS.PREFIX_SEM_FLOOR_RU_STRONG_SLOT_CAP
      : T9_WEIGHTS.PREFIX_SEM_FLOOR_CAND_CAP;
    const semCands = findSemanticPrefixCandidates(
      state.semanticCtxVec,
      state.normPrefix,
      state.context.semanticEmbeddings,
      state.semanticLangId,
      semCandCap,
      state.semanticLangId === 'ru' ? state.ruMorph : null,
      state.ruTargetSlot?.source === 'num'
    );
    const prioMult = resolveWordLangPriorityWeight(state.semanticLangId, state.priorityLang);
    const wSfVerbCosMin = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_COS_MIN;
    const wSfVerbCosSlope = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_COS_SLOPE;
    const wSfVerbBonusCap = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_BONUS_CAP;
    const wSfSkipGovAdd = T9_WEIGHTS.PREFIX_SEM_FLOOR_SKIP_GOV_ADD;
    const wSfVerbTotalCap = T9_WEIGHTS.PREFIX_SEM_FLOOR_VERB_TOTAL_CAP;
    const wSfProtectedCapRatio = T9_WEIGHTS.PREFIX_SEM_FLOOR_PROTECTED_CAP_RATIO;
    const wSfGrammarMin = T9_WEIGHTS.PREFIX_SEM_FLOOR_GRAMMAR_MIN;
    const wSfGrammarPosDamp = T9_WEIGHTS.PREFIX_SEM_FLOOR_GRAMMAR_POS_DAMP;
    const wSfFreqBase = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_BASE;
    const wSfFreqLog10 = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_LOG10;
    const wSfFreqCap = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_CAP;
    const wSfFreqMinVal = T9_WEIGHTS.PREFIX_SEM_FLOOR_FREQ_MIN_VAL;
    const wSfA1GrammarStrong = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_GRAMMAR_STRONG;
    const wSfA1GrammarRatio = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_GRAMMAR_RATIO;
    const wSfA1GrammarWrong = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_GRAMMAR_WRONG;
    const wSfStrongMarginTopics = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_TOPICS;
    const wSfStrongMarginFreq = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_FREQ;
    const wSfStrongMarginCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_COS;
    const wSfStrongMarginDelta = T9_WEIGHTS.PREFIX_SEM_FLOOR_STRONG_MARGIN_DELTA;
    const wSfA1SemWeakMax = T9_WEIGHTS.PREFIX_SEM_FLOOR_A1_SEM_WEAK_MAX;
    const wSfL2HighCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_COS;
    const wSfL2HighSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_SPAN;
    const wSfL2HighLo = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_LO;
    const wSfL2HighHi = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_HIGH_HI;
    const wSfL2MidCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_COS;
    const wSfL2MidSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_SPAN;
    const wSfL2MidA2Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_A2_RATIO;
    const wSfL2MidA1Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MID_A1_RATIO;
    const wSfL2A3Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_A3_RATIO;
    const wSfL2LowCos = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_LOW_COS;
    const wSfL2LowSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_LOW_SPAN;
    const wSfL2A4Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_A4_RATIO;
    const wSfL2MarginSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MARGIN_SPAN;
    const wSfL2MarginLo = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MARGIN_LO;
    const wSfL2MarginHi = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_MARGIN_HI;
    const wSfL2GuardedSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_GUARDED_SPAN;
    const wSfL2GuardedA1Cap = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_GUARDED_A1_CAP;
    const wSfL2BiA2Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_BI_A2_RATIO;
    const wSfL2OtherA2Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L2_OTHER_A2_RATIO;
    const wSfStaticCosBase = T9_WEIGHTS.PREFIX_SEM_FLOOR_STATIC_COS_BASE;
    const wSfStaticScaleEn = T9_WEIGHTS.PREFIX_SEM_FLOOR_STATIC_SCALE_EN;
    const wSfStaticScaleRu = T9_WEIGHTS.PREFIX_SEM_FLOOR_STATIC_SCALE_RU;
    const wSfL1CosBase = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_COS_BASE;
    const wSfL1CosSpan = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_COS_SPAN;
    const wSfL1A4Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_A4_RATIO;
    const wSfL1A3Ratio = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_A3_RATIO;
    const wSfL1A2Cap = T9_WEIGHTS.PREFIX_SEM_FLOOR_L1_A2_CAP;

    let s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0;
    let bestWord1 = '';
    for (const [k, val] of state.scoredMap.entries()) {
      if (val > s1) { s5 = s4; s4 = s3; s3 = s2; s2 = s1; s1 = val; bestWord1 = k; }
      else if (val > s2) { s5 = s4; s4 = s3; s3 = s2; s2 = val; }
      else if (val > s3) { s5 = s4; s4 = s3; s3 = val; }
      else if (val > s4) { s5 = s4; s4 = val; }
      else if (val > s5) { s5 = val; }
    }
    const a1 = s1;
    const a2 = s2 || a1;
    const a3 = s3 || a2;
    const a4 = s4 || a3;
    const a1HasBigram = Boolean(bestWord1 && state.bigramCtxWords.has(bestWord1));
    const a1GrammarMult =
      bestWord1 && state.prevLower
        ? getPrefixRuGrammarMult(state, bestWord1) *
          getEnGrammarMultiplier(state.prev2Lower, state.prevLower, bestWord1)
        : 1;
    const a1CosSim =
      bestWord1 && typeof computeSemanticCosSim === 'function'
        ? computeSemanticCosSim(
            state.semanticCtxVec, bestWord1, state.context.semanticEmbeddings,
            state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
          )
        : 0;
    const a1VerbCos =
      bestWord1 && state.headGovRow >= 0 && typeof computeWordPairCosSimByRow === 'function'
        ? computeWordPairCosSimByRow(
            state.headGovRow, bestWord1, state.context.semanticEmbeddings,
            state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
          )
        : 0;
    const a1EffCos = a1CosSim + (a1VerbCos > wSfVerbCosMin ? (a1VerbCos - wSfVerbCosMin) * wSfVerbCosSlope : 0);
    const a1SemBoost = bestWord1
      ? computeSemanticBoost(
          state.semanticCtxVec, bestWord1, state.context.semanticEmbeddings,
          state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
        )
      : 1;
    const protectedCap = Number.isFinite(state.protectedCtxScoreMin)
      ? Math.floor(state.protectedCtxScoreMin * wSfProtectedCapRatio)
      : Infinity;

    const isOpenModifierForSemFloor = Boolean(
      (state.prevIsEn &&
        (EN_DETERMINERS.has(state.prevLower) ||
          EN_ATTRIBUTIVE_ADJS.has(state.prevLower) ||
          EN_NOUN_MODIFIERS.has(state.prevLower) ||
          EN_TRANSITIVE_VERBS.has(state.prevLower) ||
          state.prevLower === 'to' || state.prevLower === 'in' || state.prevLower === 'on' ||
          state.prevLower === 'for' || state.prevLower === 'with')) ||
        (state.prevIsRu &&
          state.ruTargetSlot &&
          (state.ruTargetSlot.prevIsAdj ||
            state.ruTargetSlot.source === 'prep' ||
            state.ruTargetSlot.source === 'det' ||
            state.ruTargetSlot.source === 'intersect' ||
            state.ruTargetSlot.source === 'num' ||
            (state.ruTargetSlot.source === 'verb' && state.ruTargetSlot.caseMask !== 0)))
    );

    const applyFloorToWord = (targetRawWord, candCosSim, knownIdx) => {
      if (!targetRawWord || (!state.hyphenSupport && targetRawWord.indexOf('-') !== -1)) return;
      let idx = knownIdx !== undefined ? knownIdx : -1;
      let targetNorm = '';
      if (idx >= 0) {
        targetNorm = index.norms[idx];
        if (state.foldEquivalence ? !targetNorm.startsWith(state.normPrefix) : !index.words[idx].startsWith(state.lowerPrefix)) return;
      } else {
        targetNorm = normalizeWithFold(targetRawWord, state.foldCfg);
        if (state.foldEquivalence ? !targetNorm.startsWith(state.normPrefix) : !targetRawWord.startsWith(state.lowerPrefix)) return;
        idx = findExactWordIndexByNorm(index, targetRawWord, targetNorm);
        if (idx === -1 && state.foldEquivalence) {
          const normIndices = lookupNormIndices(index, targetNorm);
          if (normIndices && normIndices.length > 0) idx = normIndices[0];
        }
      }
      const rawForDisplay = idx >= 0 ? index.words[idx] : targetRawWord;
      const displayWord = pickPrefixDisplayWord(state, rawForDisplay, targetNorm);
      if (displayWord === state.lowerPrefix || isIgnored(displayWord, state.ignoredWordsSet) || isIgnored(rawForDisplay, state.ignoredWordsSet)) return;
      const dRec = state.dismissalBucket
        ? state.dismissalBucket.get(displayWord) || (rawForDisplay !== displayWord ? state.dismissalBucket.get(rawForDisplay) : null)
        : null;
      if (dRec) return;

      let curScore = state.scoredMap.get(displayWord) || 0;
      if (!(curScore > 0)) {
        if (idx >= 0) considerPrefixCandidateIdx(state, idx);
        else injectPrefixContextWord(state, targetRawWord, false);
        curScore = state.scoredMap.get(displayWord) || 0;
        if (!(curScore > 0)) return;
      }

      const gMult = state.prevLower
        ? (state.prevIsRu ? getPrefixRuGrammarMult(state, displayWord) : 1) *
          (state.prevIsEn ? getEnGrammarMultiplier(state.prev2Lower, state.prevLower, displayWord) : 1)
        : 1;
      if (gMult < wSfGrammarMin) return;
      const gMultEff = gMult > 1 ? 1 + (gMult - 1) * wSfGrammarPosDamp : gMult;
      const baseFreq = idx >= 0 ? index.freqs[idx] : getBaseFrequency(index, targetRawWord, state.foldCfg);
      const freqFactor = Math.min(wSfFreqCap, wSfFreqBase + Math.log10(Math.max(wSfFreqMinVal, baseFreq)) * wSfFreqLog10);

      let headVerbBonus = 0;
      if (state.headGovRow >= 0 && typeof computeWordPairCosSimByRow === 'function') {
        const vCos = computeWordPairCosSimByRow(
          state.headGovRow, displayWord, state.context.semanticEmbeddings,
          state.semanticLangId, state.semanticLangId === 'ru' ? state.ruMorph : null
        );
        if (vCos > wSfVerbCosMin) {
          headVerbBonus = Math.min(wSfVerbBonusCap, (vCos - wSfVerbCosMin) * wSfVerbCosSlope);
        }
      }
      if (state.skipGovWords && (state.skipGovWords.has(displayWord) || state.skipGovWords.has(targetNorm))) {
        headVerbBonus = Math.min(wSfVerbTotalCap, headVerbBonus + wSfSkipGovAdd);
      }
      const effCos = candCosSim + headVerbBonus;

      let rawFloor = 0;
      if (state.len === 2) {
        let relFloor = 0;
        let canOvertakeA1 = false;
        const a1GrammarProtected = a1GrammarMult >= wSfA1GrammarStrong && gMult < a1GrammarMult * wSfA1GrammarRatio;
        const a1WrongGrammar = a1GrammarMult < wSfA1GrammarWrong && gMult >= wSfA1GrammarStrong;
        const strongSemMargin =
          isOpenModifierForSemFloor &&
          state.distinctTopicCount >= wSfStrongMarginTopics &&
          baseFreq >= wSfStrongMarginFreq &&
          effCos >= wSfStrongMarginCos &&
          effCos >= a1EffCos + wSfStrongMarginDelta;
        if ((!a1HasBigram && !a1GrammarProtected && a1SemBoost < wSfA1SemWeakMax) || a1WrongGrammar) {
          if (effCos >= wSfL2HighCos) {
            canOvertakeA1 = true;
            const t = Math.min(1, (effCos - wSfL2HighCos) / wSfL2HighSpan);
            relFloor = a1 * wSfL2HighLo + (a1 * wSfL2HighHi - a1 * wSfL2HighLo) * t;
          } else if (effCos >= wSfL2MidCos) {
            if (a1WrongGrammar) canOvertakeA1 = true;
            const t = (effCos - wSfL2MidCos) / wSfL2MidSpan;
            const midHi = Math.max(a2 * wSfL2MidA2Ratio, a1 * wSfL2MidA1Ratio);
            relFloor = a3 * wSfL2A3Ratio + (midHi - a3 * wSfL2A3Ratio) * t;
          } else {
            const t = Math.max(0, (effCos - wSfL2LowCos) / wSfL2LowSpan);
            relFloor = a4 * wSfL2A4Ratio + (a3 * wSfL2A3Ratio - a4 * wSfL2A4Ratio) * t;
          }
        } else if (!a1GrammarProtected && strongSemMargin) {
          canOvertakeA1 = true;
          const t = Math.min(1, (effCos - wSfStrongMarginCos) / wSfL2MarginSpan);
          relFloor = a1 * wSfL2MarginLo + (a1 * wSfL2MarginHi - a1 * wSfL2MarginLo) * t;
        } else if (a1HasBigram && !a1GrammarProtected && a1SemBoost < wSfA1SemWeakMax) {
          const t = Math.max(0, Math.min(1, (effCos - wSfL2LowCos) / wSfL2GuardedSpan));
          const capHi = Math.min(a1 * wSfL2GuardedA1Cap, a2 * wSfL2BiA2Ratio);
          relFloor = a4 * wSfL2A4Ratio + (Math.max(a4 * wSfL2A4Ratio, capHi) - a4 * wSfL2A4Ratio) * t;
        } else {
          const t = Math.max(0, Math.min(1, (effCos - wSfL2LowCos) / wSfL2GuardedSpan));
          const capHi = Math.min(a1 * wSfL2GuardedA1Cap, a2 * wSfL2OtherA2Ratio);
          relFloor = a4 * wSfL2A4Ratio + (Math.max(a4 * wSfL2A4Ratio, capHi) - a4 * wSfL2A4Ratio) * t;
        }
        const staticFloor = Math.round((effCos - wSfStaticCosBase) * (state.semanticLangId === 'en' ? wSfStaticScaleEn : wSfStaticScaleRu));
        rawFloor = Math.round(Math.max(relFloor, staticFloor) * prioMult * gMultEff * freqFactor);
        if (!canOvertakeA1 && a1 > 0 && rawFloor >= a1) {
          rawFloor = Math.floor(a1 * wSfL2GuardedA1Cap);
        }
      } else {
        const t = Math.max(0, Math.min(1, (candCosSim - wSfL1CosBase) / wSfL1CosSpan));
        const relFloor = a4 * wSfL1A4Ratio + (a3 * wSfL1A3Ratio - a4 * wSfL1A4Ratio) * t;
        rawFloor = Math.round(relFloor * prioMult * gMultEff * freqFactor);
        if (a2 > 0) rawFloor = Math.min(rawFloor, Math.floor(a2 * wSfL1A2Cap));
      }
      if (rawFloor > protectedCap) rawFloor = protectedCap;
      if (rawFloor > curScore) state.scoredMap.set(displayWord, rawFloor);
    };

    const semOutIdxs = [];
    const seenSemFloor = new Set();
    const semInfOpts =
      state.semanticLangId === 'ru' &&
      state.ruTargetSlot &&
      state.ruMorph &&
      state.ruTargetSlot.readings &&
      state.ruTargetSlot.readings.length > 0 &&
      typeof inflectRuToSlot === 'function'
        ? {
            yoMode: state.yoMode,
            hyphenSupport: state.hyphenSupport,
            allowInflectedInput: true,
            prefixNorm: state.foldEquivalence ? state.normPrefix : '',
            _outIndices: semOutIdxs
          }
        : null;
    for (let i = 0; i < semCands.length; i += 1) {
      const sc = semCands[i];
      const w = sc.word;
      if (!w) continue;
      if (semInfOpts) {
        semOutIdxs.length = 0;
        let inflected = inflectRuToSlot(w, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, semInfOpts, state.context);
        if (inflected.length === 0 && !state.ruTargetSlot.prevIsAdj && typeof inflectRuAdjToSlot === 'function') {
          semOutIdxs.length = 0;
          inflected = inflectRuAdjToSlot(w, state.ruTargetSlot, state.ruMorph, index, state.foldCfg, semInfOpts, state.context);
        }
        if (inflected.length > 0) {
          for (let k = 0; k < inflected.length; k += 1) {
            const iw = inflected[k];
            if (!seenSemFloor.has(iw)) {
              seenSemFloor.add(iw);
              applyFloorToWord(iw, sc.cosSim, semOutIdxs[k]);
            }
          }
          continue;
        }
      }
      if (!seenSemFloor.has(w)) {
        seenSemFloor.add(w);
        applyFloorToWord(w, sc.cosSim, -1);
      }
    }
  }

  // Дополняет список тематических слов до 4 in-vocab терминами из Session Vocabulary
  function collectNeuralTopicWithSession(state, neuralLangId, neuralRuMorph) {
    const base = Array.isArray(state.topicWords) ? state.topicWords.slice(0, 16) : [];
    const model = state.context.neuralLm;
    if (!model || base.length >= 10 || !Array.isArray(state.sessionWords) || state.sessionWords.length === 0) {
      return base;
    }
    const seen = new Set(base.map((w) => String(w || '').trim().toLowerCase()));
    let added = 0;
    for (let i = 0; i < state.sessionWords.length && added < 4 && base.length < 12; i += 1) {
      const it = state.sessionWords[i];
      const sw = (typeof it === 'string' ? it : (it && it.word ? it.word : '')).trim().toLowerCase();
      if (!sw || sw.length < 3 || seen.has(sw)) continue;
      const hit = lookupNeuralWordId(model, sw, neuralLangId, neuralRuMorph);
      if (hit && hit.id >= model.specialCount) {
        seen.add(sw);
        base.push(sw);
        added += 1;
      }
    }
    return base;
  }

  function applyPrefixNeuralOverrideFloor(state, candWords, candBaseScores, preRanked, logits, mults, cfg) {
    if (cfg.bestNeuralIdx <= 0 || isScorerDisabled(state.disabledScorers, 'prefix.neural_override_floor')) return;
    const bestW = candWords[cfg.bestNeuralIdx];
    const bestBaseSc = candBaseScores[cfg.bestNeuralIdx];
    const gapOverPostTop = Number.isFinite(logits[cfg.postTopIdx]) ? cfg.bestNeuralLogit - logits[cfg.postTopIdx] : cfg.gapOverTop0;
    const isTopRuNominalMismatch = Boolean(
      cfg.strongRuNominalMismatch &&
        !cfg.topIsHardProtected &&
        cfg.bestRuGram >= 2.0 &&
        cfg.gapOverTop0 >= 0.3
    );
    const canNeuralOverrideTop1 =
      (!cfg.topIsProtected && (cfg.neuralMargin >= cfg.wNOverrideMarginMin || cfg.gapOverTop0 >= cfg.wNOverrideGapOpen)) ||
      (!cfg.topIsHardProtected && cfg.hasTwoWordCtx && cfg.gapOverTop0 >= cfg.wNOverrideGapBi2) ||
      (cfg.richLeftCtx && cfg.gapOverTop0 >= cfg.wNOverrideGapRich) ||
      isTopRuNominalMismatch;
    const postTopOk =
      gapOverPostTop >= cfg.wNOverridePostGap ||
      (isTopRuNominalMismatch && (cfg.postTopIdx === 0 || cfg.postTopRuGram < 0.25));
    if (
      !cfg.weakSingleCtx &&
      !cfg.topIsHardProtected &&
      !cfg.topSemBlocked &&
      canNeuralOverrideTop1 &&
      postTopOk &&
      !state.personalProtectedWords.has(bestW) &&
      !state.starterTriWords.has(bestW)
    ) {
      const leadStrength = Math.max(cfg.neuralMargin, cfg.gapOverTop0);
      let floorTarget = cfg.maxUnprotectedNextSc * (leadStrength >= cfg.wNOverrideStrongLead ? cfg.wNOverrideFloorStrong : cfg.wNOverrideFloorNormal);
      if (Number.isFinite(cfg.protectedCap) && bestBaseSc < preRanked[0][1] && floorTarget > cfg.protectedCap) {
        floorTarget = Math.max(bestBaseSc, cfg.protectedCap);
      }
      const curBestSc = state.scoredMap.get(bestW) || bestBaseSc;
      if (floorTarget > curBestSc) {
        state.scoredMap.set(bestW, floorTarget);
        if (state.sourceMap.get(bestW) !== 'userDict' && state.sourceMap.get(bestW) !== 'session') {
          state.sourceMap.set(bestW, 'neural');
        }
      }
    }
  }

  // Этап 4: нейро-смешивание (2-layer int8 Transformer + защитный override floor + domain style)
  function applyPrefixNeuralRerank(state) {
    if (
      isScorerDisabled(state.disabledScorers, 'prefix.neural_rerank') ||
      !state.neuralEnabled ||
      !state.context.neuralLm ||
      typeof computeNeuralContextQuery !== 'function' ||
      typeof scoreNeuralCandidates !== 'function'
    ) {
      return;
    }

    let neuralLangId = state.semanticLangId;
    if (!neuralLangId) {
      const detLang = detectQueryLanguage(state.normPrefix, state.index.activeLangs);
      neuralLangId = detLang
        ? detLang.id
        : detectWordLangIdForUserEntry(state.normPrefix, state.context.registry, state.foldCfg);
    }
    if (neuralLangId !== 'ru' && neuralLangId !== 'en') return;

    let leftWords = null;
    if (Array.isArray(state.opts.leftContext) && state.opts.leftContext.length > 0) {
      leftWords = state.opts.leftContext;
    } else {
      const assembled = [];
      if (state.prev4Lower) assembled.push(state.prev4Lower);
      if (state.prev3Lower) assembled.push(state.prev3Lower);
      if (state.prev2Lower) assembled.push(state.prev2Lower);
      if (state.prevLower) assembled.push(state.prevLower);
      leftWords = assembled;
    }
    if (leftWords.length === 0 && state.prevPunct !== ',' && !state.isBOS) return;

    const neuralRuMorph = neuralLangId === 'ru' ? state.ruMorph : null;
    const ctxIds = buildNeuralContextIds(
      state.context.neuralLm,
      leftWords,
      state.prevPunct,
      state.prevClauseLower,
      state.isBOS,
      neuralLangId,
      neuralRuMorph
    );
    if (!ctxIds) return;
    const neuralTopics = collectNeuralTopicWithSession(state, neuralLangId, neuralRuMorph);
    const qVec = computeNeuralContextQuery(
      state.context.neuralLm,
      ctxIds,
      neuralTopics,
      neuralLangId,
      neuralRuMorph
    );
    if (!qVec) return;

    const wNRescueCap = T9_WEIGHTS.PREFIX_NEURAL_RESCUE_CAP;
    const wNTemp = T9_WEIGHTS.PREFIX_NEURAL_TEMPERATURE;
    const neuralRescuedWords = [];
    if (state.len <= 2 && typeof findNeuralPrefixCandidates === 'function') {
      const nPrefCands = findNeuralPrefixCandidates(
        state.context.neuralLm, qVec, state.normPrefix, neuralLangId, wNRescueCap, wNTemp
      );
      for (let i = 0; i < nPrefCands.length; i += 1) {
        const nw = nPrefCands[i].word;
        if (!nw) continue;
        if (!state.scoredMap.has(nw)) injectPrefixContextWord(state, nw, false);
        const displayNw = state.scoredMap.has(nw)
          ? nw
          : (state.strictYoEnabled && state.index.strictYoMap && state.index.strictYoMap.has(nw) && state.scoredMap.has(state.index.strictYoMap.get(nw))
            ? state.index.strictYoMap.get(nw)
            : '');
        if (displayNw) neuralRescuedWords.push(displayNw);
      }
    }
    if (state.scoredMap.size < 2) return;

    const wNBaseRerankK = T9_WEIGHTS.PREFIX_NEURAL_BASE_RERANK_K;
    const wNRescuedAddMax = T9_WEIGHTS.PREFIX_NEURAL_RESCUED_ADD_MAX;
    const wNTopStrongSemMin = T9_WEIGHTS.PREFIX_NEURAL_TOP_STRONG_SEM_MIN;
    const wNProtectedCapRatio = T9_WEIGHTS.PREFIX_NEURAL_PROTECTED_CAP_RATIO;
    const wNPersonalTopCapRatio = T9_WEIGHTS.PREFIX_NEURAL_PERSONAL_TOP_CAP_RATIO;
    const wNLeaderRuGrammarMin = T9_WEIGHTS.PREFIX_NEURAL_LEADER_RU_GRAMMAR_MIN;
    const wNSemUnblockFewTopicsGap = T9_WEIGHTS.PREFIX_NEURAL_SEM_UNBLOCK_FEW_TOPICS_GAP;
    const wNSemUnblockLargeGap = T9_WEIGHTS.PREFIX_NEURAL_SEM_UNBLOCK_LARGE_GAP;
    const wNSemUnblockTop0MaxLogit = T9_WEIGHTS.PREFIX_NEURAL_SEM_UNBLOCK_TOP0_MAX_LOGIT;
    const wNPersonalPosDamp = T9_WEIGHTS.PREFIX_NEURAL_PERSONAL_POS_DAMP;
    const wNPersonalSynergyDamp = T9_WEIGHTS.PREFIX_NEURAL_PERSONAL_SYNERGY_DAMP;
    const wNStarterTriMinMult = T9_WEIGHTS.PREFIX_NEURAL_STARTER_TRI_MIN_MULT;
    const wNStarterTriMaxMult = T9_WEIGHTS.PREFIX_NEURAL_STARTER_TRI_MAX_MULT;
    const wNRuMorphBlockBelow = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_BLOCK_BELOW;
    const wNRuMorphDampBelow = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_DAMP_BELOW;
    const wNRuMorphDampFactor = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_DAMP_FACTOR;
    const wNRuMorphProtectAt = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_PROTECT_AT;
    const wNRuMorphPenFloor = T9_WEIGHTS.PREFIX_NEURAL_RU_MORPH_PEN_FLOOR;
    const wNSemProtectAt = T9_WEIGHTS.PREFIX_NEURAL_SEM_PROTECT_AT;
    const wNSemPenFloor = T9_WEIGHTS.PREFIX_NEURAL_SEM_PEN_FLOOR;
    const wNNonTopicSemMax = T9_WEIGHTS.PREFIX_NEURAL_NON_TOPIC_SEM_MAX;
    const wNNonTopicBoostCap = T9_WEIGHTS.PREFIX_NEURAL_NON_TOPIC_BOOST_CAP;
    const wNMicroLogitGuard = T9_WEIGHTS.PREFIX_NEURAL_MICRO_LOGIT_GUARD;
    const wNSourceMinMult = T9_WEIGHTS.PREFIX_NEURAL_SOURCE_MIN_MULT;

    const preRanked = Array.from(state.scoredMap.entries()).sort((a, b) => b[1] - a[1]);
    const baseRerankK = Math.min(wNBaseRerankK, preRanked.length);
    const candWords = [];
    const candBaseScores = [];
    const inCandSet = new Set();
    for (let i = 0; i < baseRerankK; i += 1) {
      candWords.push(preRanked[i][0]);
      candBaseScores.push(preRanked[i][1]);
      inCandSet.add(preRanked[i][0]);
    }
    let rescuedAdded = 0;
    for (let i = 0; i < neuralRescuedWords.length && rescuedAdded < wNRescuedAddMax; i += 1) {
      const rw = neuralRescuedWords[i];
      if (!inCandSet.has(rw) && state.scoredMap.has(rw)) {
        candWords.push(rw);
        candBaseScores.push(state.scoredMap.get(rw));
        inCandSet.add(rw);
        rescuedAdded += 1;
      }
    }
    const candCount = candWords.length;
    const logits = scoreNeuralCandidates(
      state.context.neuralLm, qVec, candWords, neuralLangId, neuralRuMorph, wNTemp
    );
    if (
      state.domainProfile &&
      state.context.semanticEmbeddings &&
      !isScorerDisabled(state.disabledScorers, 'prefix.domain_style') &&
      typeof applyDomainStyleBiasToLogits === 'function'
    ) {
      applyDomainStyleBiasToLogits(logits, candWords, state.context.semanticEmbeddings, state.domainProfile, neuralLangId, neuralRuMorph);
    }

    const topWord0 = candWords[0];
    const topIsHardProtected = state.personalProtectedWords.has(topWord0) || state.starterTriWords.has(topWord0);
    const topIsProtected = topIsHardProtected || state.bigramCtxWords.has(topWord0);
    const topHasStrongSem =
      Boolean(state.semanticCtxVec && state.hasDistinctTopicWord) &&
      computeSemanticBoost(
        state.semanticCtxVec, topWord0, state.context.semanticEmbeddings, neuralLangId, neuralRuMorph
      ) >= wNTopStrongSemMin;
    const hasTwoWordCtx = leftWords.length >= 2;
    const richLeftCtx = leftWords.length >= 3;
    const weakSingleCtx = leftWords.length <= 1 && !state.hasDistinctTopicWord && state.prevPunct !== ',';

    let maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_DEF_MAX_BOOST;
    let minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_DEF_MIN_PEN;
    let zGain = T9_WEIGHTS.PREFIX_NEURAL_DEF_ZGAIN;
    if (weakSingleCtx) {
      maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_WEAK_MAX_BOOST;
      minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_WEAK_MIN_PEN;
      zGain = T9_WEIGHTS.PREFIX_NEURAL_WEAK_ZGAIN;
    } else if (state.len <= 2) {
      if (richLeftCtx || (!topIsProtected && !topHasStrongSem)) {
        maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_SHORT_OPEN_MAX_BOOST;
        minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_SHORT_OPEN_MIN_PEN;
        zGain = T9_WEIGHTS.PREFIX_NEURAL_SHORT_OPEN_ZGAIN;
      } else {
        maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_SHORT_GUARD_MAX_BOOST;
        minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_SHORT_GUARD_MIN_PEN;
        zGain = T9_WEIGHTS.PREFIX_NEURAL_SHORT_GUARD_ZGAIN;
      }
    } else if (richLeftCtx) {
      maxNeuralBoost = T9_WEIGHTS.PREFIX_NEURAL_RICH_MAX_BOOST;
      minNeuralPen = T9_WEIGHTS.PREFIX_NEURAL_RICH_MIN_PEN;
      zGain = T9_WEIGHTS.PREFIX_NEURAL_RICH_ZGAIN;
    }

    const mults = computeNeuralRerankMultipliers(logits, maxNeuralBoost, minNeuralPen, zGain);
    let protectedCap = Number.isFinite(state.protectedCtxScoreMin)
      ? Math.floor(state.protectedCtxScoreMin * wNProtectedCapRatio)
      : Infinity;
    if (state.personalProtectedWords.has(topWord0) && preRanked[0][1] > 0) {
      protectedCap = Math.min(protectedCap, Math.floor(preRanked[0][1] * wNPersonalTopCapRatio));
    }

    let bestNeuralIdx = -1;
    let bestNeuralLogit = -1e30;
    let secondNeuralLogit = -1e30;
    for (let i = 0; i < candCount; i += 1) {
      const lv = logits[i];
      if (!Number.isFinite(lv)) continue;
      if (state.prevIsRu && state.ruTargetSlot && getPrefixRuGrammarMult(state, candWords[i]) < wNLeaderRuGrammarMin) continue;
      if (lv > bestNeuralLogit) {
        secondNeuralLogit = bestNeuralLogit;
        bestNeuralLogit = lv;
        bestNeuralIdx = i;
      } else if (lv > secondNeuralLogit) {
        secondNeuralLogit = lv;
      }
    }
    const neuralMargin = bestNeuralIdx >= 0 && secondNeuralLogit > -1e20 ? bestNeuralLogit - secondNeuralLogit : 0;
    const gapOverTop0 = bestNeuralIdx > 0 && Number.isFinite(logits[0]) ? bestNeuralLogit - logits[0] : 0;
    const topSemBlocked =
      topHasStrongSem &&
      !(richLeftCtx &&
        ((state.distinctTopicCount < 3 && gapOverTop0 >= wNSemUnblockFewTopicsGap) ||
          (gapOverTop0 >= wNSemUnblockLargeGap && Number.isFinite(logits[0]) && logits[0] < wNSemUnblockTop0MaxLogit))) &&
      !(hasTwoWordCtx &&
        !topIsHardProtected &&
        gapOverTop0 >= wNSemUnblockLargeGap &&
        Number.isFinite(logits[0]) &&
        logits[0] < wNSemUnblockTop0MaxLogit);

    let maxUnprotectedNextSc = preRanked[0][1];
    let postTopIdx = 0;

    for (let i = 0; i < candCount; i += 1) {
      const w = candWords[i];
      const baseSc = candBaseScores[i];
      let m = mults[i];
      if (!Number.isFinite(m) || m === 1.0) continue;

      const srcNow = state.sourceMap.get(w);
      if (state.personalProtectedWords.has(w)) {
        if (m < 1.0) continue;
        const damp = srcNow === 'userDict' || srcNow === 'session' ? wNPersonalSynergyDamp : wNPersonalPosDamp;
        m = 1.0 + (m - 1.0) * damp;
      } else if (state.starterTriWords.has(w)) {
        m = Math.max(wNStarterTriMinMult, Math.min(wNStarterTriMaxMult, m));
      }

      if (state.prevIsRu && state.ruTargetSlot) {
        const gMult = getPrefixRuGrammarMult(state, w);
        if (m > 1.0) {
          if (gMult < wNRuMorphBlockBelow) m = 1.0;
          else if (gMult < wNRuMorphDampBelow) m = 1.0 + (m - 1.0) * wNRuMorphDampFactor;
        } else if (gMult >= wNRuMorphProtectAt) {
          m = Math.max(wNRuMorphPenFloor, m);
        }
      }
      if (state.semanticCtxVec && state.hasDistinctTopicWord) {
        const sBoost = computeSemanticBoost(
          state.semanticCtxVec, w, state.context.semanticEmbeddings, neuralLangId, neuralRuMorph
        );
        if (m < 1.0 && sBoost >= wNSemProtectAt) {
          m = Math.max(wNSemPenFloor, m);
        } else if (m > 1.0 && topHasStrongSem && state.distinctTopicCount >= 3 && sBoost < wNNonTopicSemMax) {
          m = Math.min(wNNonTopicBoostCap, m);
        }
        if (
          i > 0 &&
          leftWords.length <= 1 &&
          topHasStrongSem &&
          Number.isFinite(logits[0]) &&
          Number.isFinite(logits[i]) &&
          logits[i] - logits[0] < wNMicroLogitGuard &&
          m > mults[0]
        ) {
          m = mults[0];
        }
      }

      let nextSc = baseSc * m;
      if (
        !state.personalProtectedWords.has(w) &&
        !state.starterTriWords.has(w) &&
        Number.isFinite(protectedCap) &&
        baseSc < preRanked[0][1] &&
        nextSc > protectedCap
      ) {
        nextSc = Math.max(baseSc, protectedCap);
      }
      state.scoredMap.set(w, nextSc);
      if (
        nextSc > baseSc &&
        m >= wNSourceMinMult &&
        !state.personalProtectedWords.has(w) &&
        srcNow !== 'userDict' &&
        srcNow !== 'session'
      ) {
        state.sourceMap.set(w, 'neural');
      }
      if (!state.personalProtectedWords.has(w) && !state.starterTriWords.has(w) && nextSc > maxUnprotectedNextSc) {
        maxUnprotectedNextSc = nextSc;
        postTopIdx = i;
      }
    }

    const isStrongRuNominalSlot = Boolean(
      state.prevIsRu &&
        state.ruTargetSlot &&
        state.ruTargetSlot.strength === 'strong' &&
        state.ruTargetSlot.expectsNominal
    );
    const top0RuGram = isStrongRuNominalSlot ? getPrefixRuGrammarMult(state, topWord0) : 1;
    const bestRuGram = isStrongRuNominalSlot && bestNeuralIdx > 0 ? getPrefixRuGrammarMult(state, candWords[bestNeuralIdx]) : 1;
    const postTopRuGram = isStrongRuNominalSlot ? getPrefixRuGrammarMult(state, candWords[postTopIdx]) : 1;

    applyPrefixNeuralOverrideFloor(state, candWords, candBaseScores, preRanked, logits, mults, {
      bestNeuralIdx, bestNeuralLogit, neuralMargin, gapOverTop0, postTopIdx, maxUnprotectedNextSc,
      protectedCap, topIsProtected, topIsHardProtected, topSemBlocked, hasTwoWordCtx, richLeftCtx, weakSingleCtx,
      strongRuNominalMismatch: isStrongRuNominalSlot && top0RuGram < 0.25,
      bestRuGram, postTopRuGram,
      wNOverrideMarginMin: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_MARGIN_MIN,
      wNOverrideGapOpen: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_OPEN,
      wNOverrideGapBi2: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_BI2,
      wNOverrideGapRich: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_GAP_RICH,
      wNOverridePostGap: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_POST_GAP,
      wNOverrideStrongLead: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_STRONG_LEAD,
      wNOverrideFloorStrong: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_FLOOR_STRONG,
      wNOverrideFloorNormal: T9_WEIGHTS.PREFIX_NEURAL_OVERRIDE_FLOOR_NORMAL
    });

    if (state.opts.ghostCompose) {
      state.neuralMeta = {
        ctxIds,
        topicWords: neuralTopics,
        langId: neuralLangId,
        margin: neuralMargin
      };
    }
  }

  // Этап 5: финализация и выдача top-N префиксных подсказок
  function finalizePrefixCandidates(state) {
    const ranked = Array.from(state.scoredMap.entries()).sort((a, b) => b[1] - a[1]);
    const words = [];
    const scores = [];
    const sources = [];
    for (let i = 0; i < ranked.length && i < state.limit; i += 1) {
      const rw = ranked[i][0];
      words.push(rw);
      scores.push(ranked[i][1]);
      sources.push(state.sourceMap.get(rw) || '');
    }
    const bestFreq = ranked.length > 0 ? ranked[0][1] : 0;
    const bestWord = ranked.length > 0 ? ranked[0][0] : '';
    const secondFreq = ranked.length > 1 ? ranked[1][1] : 0;
    return {
      words,
      scores,
      sources,
      bestFreq,
      bestWord,
      secondFreq,
      semanticCtxVec: state.semanticCtxVec,
      semanticLangId: state.semanticLangId,
      neuralMeta: state.neuralMeta
    };
  }

  function collectPrefixMatches(index, normPrefix, lowerPrefix, limit, options, ctx) {
    const state = buildPrefixContext(index, normPrefix, lowerPrefix, limit, options, ctx);
    generatePrefixDictCandidates(state);
    generatePrefixUserCandidates(state);
    generatePrefixContextAndSessionCandidates(state);
    applyPrefixSemanticFloor(state);
    applyPrefixNeuralRerank(state);
    return finalizePrefixCandidates(state);
  }

  // === Нечёткий префиксный поиск (collectFuzzyPrefixMatches) ===
  const FUZZY_PREFIX_KEY_NEIGHBORS = Object.create(null);
  const EN_FUZZY_PREFIX_SUBS = Object.freeze({
    a: ['e', 'o'],
    e: ['a', 'i'],
    i: ['e', 'y'],
    o: ['a', 'u'],
    u: ['o', 'e'],
    y: ['i'],
    c: ['s', 'k'],
    s: ['c', 'z'],
    z: ['s'],
    k: ['c'],
    f: ['v'],
    v: ['f']
  });

  function getFuzzyPrefixKeyNeighbors(lang) {
    if (!lang || !lang.id || !lang.keyPositions) return null;
    if (FUZZY_PREFIX_KEY_NEIGHBORS[lang.id]) {
      return FUZZY_PREFIX_KEY_NEIGHBORS[lang.id];
    }
    const posMap = lang.keyPositions;
    const keys = Object.keys(posMap);
    const neighbors = Object.create(null);
    const wMaxDist = T9_WEIGHTS.FUZZY_PREFIX_KEY_NEIGHBOR_MAX_DIST;
    const wMaxCount = T9_WEIGHTS.FUZZY_PREFIX_KEY_NEIGHBOR_MAX_COUNT;
    for (let i = 0; i < keys.length; i += 1) {
      const a = keys[i];
      if (lang.singleLangLowerRe && !lang.singleLangLowerRe.test(a)) continue;
      const list = [];
      for (let j = 0; j < keys.length; j += 1) {
        if (i === j) continue;
        const b = keys[j];
        if (lang.singleLangLowerRe && !lang.singleLangLowerRe.test(b)) continue;
        const d = getKeyDistance(a, b, lang);
        if (d <= wMaxDist) list.push({ ch: b, d });
      }
      list.sort((x, y) => x.d - y.d);
      neighbors[a] = list.slice(0, wMaxCount).map((x) => x.ch);
    }
    FUZZY_PREFIX_KEY_NEIGHBORS[lang.id] = neighbors;
    return neighbors;
  }

  function generateFuzzyPrefixVariants(normPrefix, lang) {
    const len = normPrefix.length;
    const maxVariants = T9_WEIGHTS.FUZZY_PREFIX_MAX_VARIANTS;
    const wCostTranspose = T9_WEIGHTS.FUZZY_PREFIX_COST_TRANSPOSE;
    const wCostDupDel = T9_WEIGHTS.FUZZY_PREFIX_COST_DUP_DELETE;
    const wCostSingleDel = T9_WEIGHTS.FUZZY_PREFIX_COST_SINGLE_DELETE;
    const wCostSubFirst = T9_WEIGHTS.FUZZY_PREFIX_COST_SUB_FIRST;
    const wCostSubInner = T9_WEIGHTS.FUZZY_PREFIX_COST_SUB_INNER;
    const wCostKeyNeighbor = T9_WEIGHTS.FUZZY_PREFIX_COST_KEY_NEIGHBOR;
    const variants = [];
    const seenVariants = new Set([normPrefix]);

    const addVariant = (prefixStr, cost) => {
      if (variants.length >= maxVariants || !prefixStr || prefixStr.length < 3) return;
      if (seenVariants.has(prefixStr)) return;
      seenVariants.add(prefixStr);
      variants.push({ prefix: prefixStr, cost });
    };

    for (let i = 0; i < len - 1 && variants.length < maxVariants; i += 1) {
      if (normPrefix[i] !== normPrefix[i + 1]) {
        addVariant(normPrefix.slice(0, i) + normPrefix[i + 1] + normPrefix[i] + normPrefix.slice(i + 2), wCostTranspose);
      }
    }
    if (len >= 5) {
      for (let i = 1; i < len && variants.length < maxVariants; i += 1) {
        if (normPrefix[i] === normPrefix[i - 1]) {
          addVariant(normPrefix.slice(0, i) + normPrefix.slice(i + 1), wCostDupDel);
        }
      }
      for (let i = 1; i < len && variants.length < maxVariants; i += 1) {
        addVariant(normPrefix.slice(0, i) + normPrefix.slice(i + 1), wCostSingleDel);
      }
    }
    for (let i = 0; i < len && variants.length < maxVariants; i += 1) {
      const ch = normPrefix[i];
      if (lang.id === 'ru') {
        const subRow = RU_SUB_COST_MAP[ch];
        if (subRow) {
          const repChars = Object.keys(subRow);
          for (let r = 0; r < repChars.length && variants.length < maxVariants; r += 1) {
            if (i === 0 && len < 5) continue;
            addVariant(normPrefix.slice(0, i) + repChars[r] + normPrefix.slice(i + 1), i === 0 ? wCostSubFirst : wCostSubInner);
          }
        }
      } else {
        const subList = EN_FUZZY_PREFIX_SUBS[ch];
        if (subList) {
          for (let r = 0; r < subList.length && variants.length < maxVariants; r += 1) {
            if (i === 0 && len < 5) continue;
            addVariant(normPrefix.slice(0, i) + subList[r] + normPrefix.slice(i + 1), i === 0 ? wCostSubFirst : wCostSubInner);
          }
        }
      }
    }
    const keyNeighbors = getFuzzyPrefixKeyNeighbors(lang);
    if (keyNeighbors) {
      for (let i = 1; i < len && variants.length < maxVariants; i += 1) {
        const list = keyNeighbors[normPrefix[i]];
        if (!list) continue;
        for (let r = 0; r < list.length && variants.length < maxVariants; r += 1) {
          addVariant(normPrefix.slice(0, i) + list[r] + normPrefix.slice(i + 1), wCostKeyNeighbor);
        }
      }
    }
    return variants;
  }

  function considerFuzzyPrefixIdx(fpState, idx, editCost) {
    const index = fpState.index;
    if (getWordLangId(index, idx) !== fpState.lang.id) return;
    const candNorm = index.norms[idx];
    if (!candNorm || candNorm.length < fpState.len + 1) return;
    const rawWord = index.words[idx];
    if (!fpState.hyphenSupport && rawWord.indexOf('-') !== -1) return;
    if (!fpState.foldEquivalence && rawWord.indexOf('ё') !== -1 && fpState.lowerPrefix.indexOf('ё') === -1) return;

    let displayWord = rawWord;
    if (fpState.strictYoEnabled && candNorm === rawWord) {
      const yoForm = index.strictYoMap.get(rawWord);
      if (yoForm && !Object.prototype.hasOwnProperty.call(fpState.userDict, rawWord) && !isIgnored(yoForm, fpState.ignoredWordsSet)) {
        displayWord = yoForm;
      }
    }
    if (displayWord === fpState.lowerPrefix || isIgnored(displayWord, fpState.ignoredWordsSet) || isIgnored(rawWord, fpState.ignoredWordsSet)) {
      return;
    }

    const baseFreq = index.freqs[idx];
    let boostCount = 0;
    let boostTs = 0;
    if (fpState.learningEnabled) {
      if (fpState.userBoosts[displayWord]) {
        boostCount = fpState.userBoosts[displayWord];
        boostTs = fpState.userBoostTimestamps ? (fpState.userBoostTimestamps[displayWord] || 0) : 0;
      } else if (fpState.userBoosts[rawWord]) {
        boostCount = fpState.userBoosts[rawWord];
        boostTs = fpState.userBoostTimestamps ? (fpState.userBoostTimestamps[rawWord] || 0) : 0;
      }
    }

    let ctxMatch = null;
    if (fpState.ctxLookup) {
      ctxMatch = lookupContextMatch(fpState.ctxLookup, displayWord, candNorm, fpState.foldCfg);
      if (!ctxMatch && rawWord !== displayWord) {
        ctxMatch = lookupContextMatch(fpState.ctxLookup, rawWord, null, fpState.foldCfg);
      }
    }
    const hasTopic = Boolean(fpState.topicSet && (fpState.topicSet.has(displayWord) || fpState.topicSet.has(rawWord)));
    if (baseFreq < fpState.w.minBaseFreq && boostCount <= 0 && !ctxMatch && !hasTopic) return;

    const prioMult = resolveWordLangPriorityWeight(fpState.lang.id, fpState.priorityLang);
    let score = (baseFreq + computeEffectiveBoostScore(boostCount, boostTs, fpState.nowMs)) * prioMult;
    const w = fpState.w;
    if (ctxMatch) {
      if (ctxMatch.tier === 'user_trigram') {
        const recency = computeRecencyDecay(ctxMatch.updatedAt, w.recencyHalfLife, w.recencyFloor, fpState.nowMs);
        score = Math.max(score * w.userTriMult * recency, w.userTriFloor * recency);
      } else if (ctxMatch.tier === 'starter_trigram') {
        score = Math.max(score * w.starterTriMult, w.starterTriFloor);
      } else if (ctxMatch.tier === 'corpus_trigram') {
        score = Math.max(score * w.corpusTriMult, w.corpusTriFloor);
      } else if (ctxMatch.tier === 'user_bigram') {
        const recency = computeRecencyDecay(ctxMatch.updatedAt, w.recencyHalfLife, w.recencyFloor, fpState.nowMs);
        score = Math.max(score * w.userBiMult * recency, w.userBiFloor * recency);
      } else if (ctxMatch.tier === 'starter_bigram') {
        score *= w.starterBiMult;
      } else if (ctxMatch.tier === 'corpus_bigram') {
        score *= w.corpusBiBase + Math.min(w.corpusBiCap, Math.log10((ctxMatch.freq || 1) + 1) * w.corpusBiLog10);
      }
    }
    if (hasTopic) {
      score = Math.max(score * w.topicMult, w.topicFloor);
    }
    if (fpState.prevLower) {
      let ruG = getRuGrammarCaseMultiplier(fpState.prev2Lower, fpState.prevLower, displayWord);
      if (fpState.ruFuzzySlot && fpState.ruMorphFuzzy && typeof scoreRuSlotAgreement === 'function') {
        const m = scoreRuSlotAgreement(displayWord, fpState.ruFuzzySlot, fpState.ruMorphFuzzy);
        if (m !== 1) ruG = (m > 1 && fpState.prevLower === 'по' && ruG > m) ? ruG : m;
      }
      const gMult = ruG * getEnGrammarMultiplier(fpState.prev2Lower, fpState.prevLower, displayWord);
      if (!ctxMatch) {
        score *= gMult;
      } else if (ctxMatch.tier === 'corpus_bigram' || ctxMatch.tier === 'starter_bigram') {
        if (gMult !== 1) {
          if ((fpState.prevLower === 'a' || fpState.prevLower === 'an') && gMult < w.enArtPenMax) {
            score *= gMult;
          } else {
            score *= gMult > 1 ? 1 + (gMult - 1) * w.grammarPosDamp : Math.max(w.grammarNegFloor, gMult);
          }
        }
      }
    }

    score *= Math.max(w.editPenFloor, 1 - editCost * w.editPenSlope) * w.globalDiscount;
    if (fpState.dismissalBucket) {
      const dRec =
        fpState.dismissalBucket.get(displayWord) ||
        (rawWord !== displayWord ? fpState.dismissalBucket.get(rawWord) : null);
      if (dRec) score *= computeDismissalMultiplier(dRec, fpState.nowMs);
    }

    const prevScore = fpState.scoredMap.get(displayWord) || 0;
    if (score > prevScore) fpState.scoredMap.set(displayWord, score);
  }

  function probeFuzzyPrefixRange(fpState, range, editCost, filterTail, filterAt) {
    const span = range.end - range.start;
    if (span <= 0 || fpState.checkedCandidates >= fpState.maxCheckedCandidates) return;
    const index = fpState.index;
    if (span <= fpState.w.directSpanMax && !filterTail) {
      for (let p = range.start; p < range.end; p += 1) {
        if (fpState.checkedCandidates >= fpState.maxCheckedCandidates) break;
        fpState.checkedCandidates += 1;
        considerFuzzyPrefixIdx(fpState, index.sortedIndices[p], editCost);
      }
      return;
    }
    const scanCap = filterTail ? Math.min(span, fpState.w.scanCapTail) : Math.min(span, fpState.w.scanCapPlain);
    const maxKeep = fpState.w.topKeep;
    const topIdx = [];
    const topFreq = [];
    let minFreq = -1;
    let minSlot = 0;

    for (let off = 0; off < scanCap; off += 1) {
      if (fpState.checkedCandidates >= fpState.maxCheckedCandidates) break;
      fpState.checkedCandidates += 1;
      const idx = index.sortedIndices[range.start + off];
      const f = index.freqs[idx];
      if (topIdx.length >= maxKeep && f <= minFreq) continue;
      if (getWordLangId(index, idx) !== fpState.lang.id) continue;
      const candNorm = index.norms[idx];
      if (filterTail) {
        if (candNorm.length < fpState.len + 2 || !candNorm.startsWith(filterTail, filterAt)) continue;
      } else if (candNorm.length < fpState.len + 1) {
        continue;
      }
      if (topIdx.length < maxKeep) {
        const slot = topIdx.length;
        topIdx.push(idx);
        topFreq.push(f);
        if (slot === 0 || f < minFreq) { minFreq = f; minSlot = slot; }
      } else {
        topIdx[minSlot] = idx;
        topFreq[minSlot] = f;
        minFreq = topFreq[0];
        minSlot = 0;
        for (let t = 1; t < maxKeep; t += 1) {
          if (topFreq[t] < minFreq) { minFreq = topFreq[t]; minSlot = t; }
        }
      }
    }
    for (let i = 0; i < topIdx.length; i += 1) {
      considerFuzzyPrefixIdx(fpState, topIdx[i], editCost);
    }
  }

  function collectFuzzyPrefixMatches(index, normPrefix, lowerPrefix, limit, options, ctx) {
    if (!index || !normPrefix || normPrefix.length < T9_WEIGHTS.FUZZY_PREFIX_MIN_LEN || normPrefix.length > T9_WEIGHTS.FUZZY_PREFIX_MAX_LEN) {
      return { words: [], entries: [] };
    }
    const startedAt = performance.now();
    const lang = detectQueryLanguage(normPrefix, index.activeLangs);
    if (!lang) return { words: [], entries: [] };

    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const prevLower = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < PREFIX_W_TOPIC_MAX_WORDS; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }
    const ruMorphFuzzy = context.ruMorph || null;
    const fpState = {
      index,
      lang,
      normPrefix,
      lowerPrefix,
      len: normPrefix.length,
      foldCfg,
      hyphenSupport: opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false,
      priorityLang: opts.priorityLanguage || settings.priorityLanguage || 'auto',
      prevLower,
      prev2Lower,
      topicSet,
      learningEnabled: settings.learningEnabled !== false,
      strictYoEnabled: yoMode === 'force',
      foldEquivalence: yoMode !== 'off',
      userDict: context.userDict || {},
      userBoosts: context.userBoosts || {},
      userBoostTimestamps: context.userBoostTimestamps || null,
      ignoredWordsSet: context.ignoredWordsSet,
      ruMorphFuzzy,
      ruFuzzySlot: prevLower && lang.id === 'ru' && ruMorphFuzzy && typeof inferRuTargetSlot === 'function'
        ? inferRuTargetSlot(prev2Lower, prevLower, ruMorphFuzzy)
        : null,
      nowMs: Number.isFinite(context.nowMs) ? context.nowMs : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()),
      maxCheckedCandidates: T9_WEIGHTS.FUZZY_PREFIX_MAX_CHECKED_CANDIDATES,
      checkedCandidates: 0,
      ctxLookup: prevLower ? buildQueryContextLookup(prev2Lower, prevLower, context, foldCfg, index.activeLangSet || null) : null,
      dismissalBucket: context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0 ? context.dismissalsByPrefix.get(normPrefix) || null : null,
      scoredMap: new Map(),
      w: {
        minBaseFreq: T9_WEIGHTS.FUZZY_PREFIX_MIN_BASE_FREQ,
        recencyHalfLife: PREFIX_W_RECENCY_HALF_LIFE,
        recencyFloor: PREFIX_W_RECENCY_FLOOR,
        userTriMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_TRI_MULT,
        userTriFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_TRI_FLOOR,
        starterTriMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_TRI_MULT,
        starterTriFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_TRI_FLOOR,
        corpusTriMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_TRI_MULT,
        corpusTriFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_TRI_FLOOR,
        userBiMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_BI_MULT,
        userBiFloor: T9_WEIGHTS.FUZZY_PREFIX_CTX_USER_BI_FLOOR,
        starterBiMult: T9_WEIGHTS.FUZZY_PREFIX_CTX_STARTER_BI_MULT,
        corpusBiBase: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_BASE,
        corpusBiCap: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_CAP,
        corpusBiLog10: T9_WEIGHTS.FUZZY_PREFIX_CTX_CORPUS_BI_LOG10,
        topicMult: T9_WEIGHTS.FUZZY_PREFIX_TOPIC_MULT,
        topicFloor: T9_WEIGHTS.FUZZY_PREFIX_TOPIC_FLOOR,
        enArtPenMax: PREFIX_W_GRAMMAR_EN_ART_PEN_MAX,
        grammarPosDamp: PREFIX_W_GRAMMAR_WITH_BI_POS_DAMP,
        grammarNegFloor: PREFIX_W_GRAMMAR_WITH_BI_NEG_FLOOR,
        editPenFloor: T9_WEIGHTS.FUZZY_PREFIX_EDIT_PENALTY_FLOOR,
        editPenSlope: T9_WEIGHTS.FUZZY_PREFIX_EDIT_PENALTY_SLOPE,
        globalDiscount: T9_WEIGHTS.FUZZY_PREFIX_GLOBAL_DISCOUNT,
        directSpanMax: T9_WEIGHTS.FUZZY_PREFIX_DIRECT_SPAN_MAX,
        scanCapTail: T9_WEIGHTS.FUZZY_PREFIX_SCAN_CAP_TAIL,
        scanCapPlain: T9_WEIGHTS.FUZZY_PREFIX_SCAN_CAP_PLAIN,
        topKeep: T9_WEIGHTS.FUZZY_PREFIX_TOP_KEEP
      }
    };

    const emergencyTimeoutMs = T9_WEIGHTS.FUZZY_PREFIX_EMERGENCY_MS;
    const wCostMissingChar = T9_WEIGHTS.FUZZY_PREFIX_COST_MISSING_CHAR;
    const variants = generateFuzzyPrefixVariants(normPrefix, lang);
    for (let i = 0; i < variants.length; i += 1) {
      if (fpState.checkedCandidates >= fpState.maxCheckedCandidates) break;
      if ((i & 3) === 3 && performance.now() - startedAt > emergencyTimeoutMs) break;
      const v = variants[i];
      const range = findPrefixRange(index.norms, index.sortedIndices, v.prefix);
      if (range.end > range.start) probeFuzzyPrefixRange(fpState, range, v.cost, '', 0);
    }

    if (
      fpState.checkedCandidates < fpState.maxCheckedCandidates &&
      performance.now() - startedAt <= emergencyTimeoutMs &&
      fpState.scoredMap.size < limit * 2
    ) {
      const freqChars = lang.id === 'ru' ? 'оеаинтрс' : 'etaoinrs';
      const minSplit = Math.max(3, fpState.len - 3);
      for (let k = fpState.len - 1; k >= minSplit; k -= 1) {
        if (fpState.checkedCandidates >= fpState.maxCheckedCandidates || performance.now() - startedAt > emergencyTimeoutMs) break;
        const head = normPrefix.slice(0, k);
        const tail = normPrefix.slice(k);
        const range = findPrefixRange(index.norms, index.sortedIndices, head);
        const span = range.end - range.start;
        if (span <= 0) continue;
        if (span <= fpState.w.scanCapTail) {
          probeFuzzyPrefixRange(fpState, range, wCostMissingChar, tail, k + 1);
        } else {
          for (let c = 0; c < freqChars.length; c += 1) {
            if (fpState.checkedCandidates >= fpState.maxCheckedCandidates || performance.now() - startedAt > emergencyTimeoutMs) break;
            const subRange = findPrefixRange(index.norms, index.sortedIndices, head + freqChars[c] + tail);
            if (subRange.end > subRange.start) probeFuzzyPrefixRange(fpState, subRange, wCostMissingChar, '', 0);
          }
        }
      }
    }

    if (fpState.scoredMap.size === 0) return { words: [], entries: [] };
    const ranked = Array.from(fpState.scoredMap.entries()).sort((a, b) => b[1] - a[1]);
    const words = [];
    const entries = [];
    for (let i = 0; i < ranked.length && i < limit; i += 1) {
      words.push(ranked[i][0]);
      entries.push({ word: ranked[i][0], score: ranked[i][1] });
    }
    return { words, entries };
  }
  // === Пороговые режимы, разделение склеек, защита сленга и конвейер findFuzzyAndLayoutCandidates ===

  function getAggressivenessThresholds(level, wordLen) {
    const isShort = wordLen <= 4;
    if (level === 'soft') {
      return {
        minFreq: isShort ? T9_WEIGHTS.AGG_SOFT_MIN_FREQ_SHORT : T9_WEIGHTS.AGG_SOFT_MIN_FREQ_LONG,
        maxCost: isShort ? T9_WEIGHTS.AGG_SOFT_MAX_COST_SHORT : T9_WEIGHTS.AGG_SOFT_MAX_COST_LONG,
        highFreqMaxCost: isShort ? T9_WEIGHTS.AGG_SOFT_HIGH_FREQ_MAX_COST_SHORT : T9_WEIGHTS.AGG_SOFT_HIGH_FREQ_MAX_COST_LONG,
        autoMinScore: isShort ? T9_WEIGHTS.AGG_SOFT_AUTO_MIN_SCORE_SHORT : T9_WEIGHTS.AGG_SOFT_AUTO_MIN_SCORE_LONG,
        extraMinScore: T9_WEIGHTS.AGG_SOFT_EXTRA_MIN_SCORE,
        prefixDominanceFactor: T9_WEIGHTS.AGG_SOFT_PREFIX_DOM_FACTOR
      };
    }
    if (level === 'strict') {
      return {
        minFreq: isShort ? T9_WEIGHTS.AGG_STRICT_MIN_FREQ_SHORT : T9_WEIGHTS.AGG_STRICT_MIN_FREQ_LONG,
        maxCost: isShort ? T9_WEIGHTS.AGG_STRICT_MAX_COST_SHORT : T9_WEIGHTS.AGG_STRICT_MAX_COST_LONG,
        highFreqMaxCost: isShort ? T9_WEIGHTS.AGG_STRICT_HIGH_FREQ_MAX_COST_SHORT : T9_WEIGHTS.AGG_STRICT_HIGH_FREQ_MAX_COST_LONG,
        autoMinScore: isShort ? T9_WEIGHTS.AGG_STRICT_AUTO_MIN_SCORE_SHORT : T9_WEIGHTS.AGG_STRICT_AUTO_MIN_SCORE_LONG,
        extraMinScore: T9_WEIGHTS.AGG_STRICT_EXTRA_MIN_SCORE,
        prefixDominanceFactor: T9_WEIGHTS.AGG_STRICT_PREFIX_DOM_FACTOR
      };
    }
    return {
      minFreq: isShort ? T9_WEIGHTS.AGG_NORMAL_MIN_FREQ_SHORT : T9_WEIGHTS.AGG_NORMAL_MIN_FREQ_LONG,
      maxCost: isShort ? T9_WEIGHTS.AGG_NORMAL_MAX_COST_SHORT : T9_WEIGHTS.AGG_NORMAL_MAX_COST_LONG,
      highFreqMaxCost: isShort ? T9_WEIGHTS.AGG_NORMAL_HIGH_FREQ_MAX_COST_SHORT : T9_WEIGHTS.AGG_NORMAL_HIGH_FREQ_MAX_COST_LONG,
      autoMinScore: isShort ? T9_WEIGHTS.AGG_NORMAL_AUTO_MIN_SCORE_SHORT : T9_WEIGHTS.AGG_NORMAL_AUTO_MIN_SCORE_LONG,
      extraMinScore: T9_WEIGHTS.AGG_NORMAL_EXTRA_MIN_SCORE,
      prefixDominanceFactor: T9_WEIGHTS.AGG_NORMAL_PREFIX_DOM_FACTOR
    };
  }

  function resolveSplitPairWords(index, rawLeft, rawRight, activeLangId, strictYoEnabled, ctx, foldCfg) {
    const leftIdxs = lookupNormIndices(index, rawLeft);
    let rightLookupNorm = rawRight;
    let enAposRight = '';
    if (
      activeLangId === 'en' &&
      ctx.allowEnAposSplit &&
      Object.prototype.hasOwnProperty.call(EN_SPLIT_RIGHT_APOSTROPHE, rawRight)
    ) {
      enAposRight = EN_SPLIT_RIGHT_APOSTROPHE[rawRight];
      rightLookupNorm = enAposRight;
    }
    const rightIdxs = lookupNormIndices(index, rightLookupNorm);
    if (!leftIdxs || !rightIdxs) return null;

    const ignoredWordsSet = ctx.ignoredWordsSet;
    const hyphenSupport = ctx.hyphenSupport;
    const yoMode = ctx.yoMode;
    const ruMorph = ctx.ruMorph || null;
    const validLeft = [];
    const validRight = [];

    for (let i = 0; i < leftIdxs.length; i += 1) {
      const idx = leftIdxs[i];
      if (getWordLangId(index, idx) !== activeLangId) continue;
      const w = index.words[idx];
      if (yoMode === 'off' && w !== rawLeft) continue;
      if (!hyphenSupport && w.indexOf('-') !== -1) continue;
      if (isIgnored(w, ignoredWordsSet)) continue;
      validLeft.push({ word: w, freq: index.freqs[idx] });
    }
    for (let j = 0; j < rightIdxs.length; j += 1) {
      const idx = rightIdxs[j];
      if (getWordLangId(index, idx) !== activeLangId) continue;
      const w = index.words[idx];
      if (yoMode === 'off' && !enAposRight && w !== rawRight) continue;
      if (!hyphenSupport && w.indexOf('-') !== -1) continue;
      if (isIgnored(w, ignoredWordsSet)) continue;
      validRight.push({ word: w, freq: index.freqs[idx] });
    }
    if (validLeft.length === 0 || validRight.length === 0) return null;

    const wSplitMorphAgreeMin = T9_WEIGHTS.SPLIT_MORPH_AGREE_MIN;
    const wSplitBgMinFreq = T9_WEIGHTS.SPLIT_BG_MIN_FREQ;
    const wSplitEnAposLeftMin = T9_WEIGHTS.SPLIT_EN_APOS_LEFT_MIN_FREQ;
    const wSplitEnAposRightMin = T9_WEIGHTS.SPLIT_EN_APOS_RIGHT_MIN_FREQ;
    const wSplitMorphL1LeftMin = T9_WEIGHTS.SPLIT_MORPH_L1_LEFT_MIN_FREQ;
    const wSplitMorphL3LeftMin = T9_WEIGHTS.SPLIT_MORPH_L3_LEFT_MIN_FREQ;
    const wSplitMorphRightMin = T9_WEIGHTS.SPLIT_MORPH_RIGHT_MIN_FREQ;
    const wSplitPlainL1LeftMin = T9_WEIGHTS.SPLIT_PLAIN_L1_LEFT_MIN_FREQ;
    const wSplitPlainL1RightMin = T9_WEIGHTS.SPLIT_PLAIN_L1_RIGHT_MIN_FREQ;
    const wSplitPlainL2Min = T9_WEIGHTS.SPLIT_PLAIN_L2_MIN_FREQ;
    const wSplitPlainL3Min = T9_WEIGHTS.SPLIT_PLAIN_L3_MIN_FREQ;
    const wSplitPlainLongMin = T9_WEIGHTS.SPLIT_PLAIN_LONG_MIN_FREQ;
    const wSplitRankMinFreqW = T9_WEIGHTS.SPLIT_RANK_MIN_FREQ_WEIGHT;
    const wSplitRankGeomFreqW = T9_WEIGHTS.SPLIT_RANK_GEOM_FREQ_WEIGHT;
    const wSplitRankUserBg = T9_WEIGHTS.SPLIT_RANK_BONUS_USER_BG;
    const wSplitRankStarterBg = T9_WEIGHTS.SPLIT_RANK_BONUS_STARTER_BG;
    const wSplitRankCorpusBg = T9_WEIGHTS.SPLIT_RANK_BONUS_CORPUS_BG;
    const wSplitRankMorph = T9_WEIGHTS.SPLIT_RANK_BONUS_MORPH;
    const wSplitRankEnApos = T9_WEIGHTS.SPLIT_RANK_BONUS_EN_APOS;

    let bestPair = null;
    for (let i = 0; i < validLeft.length; i += 1) {
      let w1 = validLeft[i].word;
      const f1 = validLeft[i].freq;
      if (strictYoEnabled && normalizeWithFold(w1, foldCfg) === w1 && validLeft.length === 1) {
        const yo1 = index.strictYoMap.get(rawLeft);
        if (yo1 && !isIgnored(yo1, ignoredWordsSet)) w1 = yo1;
      }
      const leftSlot =
        activeLangId === 'ru' &&
        ruMorph &&
        typeof inferRuTargetSlot === 'function' &&
        typeof scoreRuSlotAgreement === 'function'
          ? inferRuTargetSlot('', w1, ruMorph)
          : null;
      const hasStrongLeftSlot = Boolean(leftSlot && leftSlot.strength === 'strong');

      for (let j = 0; j < validRight.length; j += 1) {
        let w2 = validRight[j].word;
        const f2 = validRight[j].freq;
        if (strictYoEnabled && normalizeWithFold(w2, foldCfg) === w2 && validRight.length === 1) {
          const yo2 = index.strictYoMap.get(rightLookupNorm);
          if (yo2 && !isIgnored(yo2, ignoredWordsSet)) w2 = yo2;
        }

        const bgType = getBigramMatchType(w1, w2, normalizeWithFold(w2, foldCfg), ctx, foldCfg);
        const morphConfirmed =
          !bgType &&
          hasStrongLeftSlot &&
          w2.length >= 3 &&
          scoreRuSlotAgreement(w2, leftSlot, ruMorph) >= wSplitMorphAgreeMin;
        const minF = Math.min(f1, f2);
        if (bgType) {
          if (minF < wSplitBgMinFreq) continue;
        } else if (enAposRight) {
          if (f1 < wSplitEnAposLeftMin || f2 < wSplitEnAposRightMin) continue;
        } else if (morphConfirmed) {
          if (rawLeft.length === 1) {
            if (f1 < wSplitMorphL1LeftMin || f2 < wSplitMorphRightMin) continue;
          } else if (rawLeft.length <= 3) {
            if (f1 < wSplitMorphL3LeftMin || f2 < wSplitMorphRightMin) continue;
          } else if (minF < wSplitMorphRightMin) {
            continue;
          }
        } else if (rawLeft.length === 1) {
          if (f1 < wSplitPlainL1LeftMin || f2 < wSplitPlainL1RightMin) continue;
        } else if (rawLeft.length <= 2 || rawRight.length <= 2) {
          if (minF < wSplitPlainL2Min) continue;
        } else if (rawLeft.length === 3 || rawRight.length === 3) {
          if (minF < wSplitPlainL3Min) continue;
        } else {
          if (minF < wSplitPlainLongMin) continue;
        }

        const rankVal =
          Math.log10(minF + 1) * wSplitRankMinFreqW +
          Math.log10(Math.sqrt(f1 * f2) + 1) * wSplitRankGeomFreqW +
          (bgType === 'user'
            ? wSplitRankUserBg
            : bgType === 'starter'
              ? wSplitRankStarterBg
              : bgType === 'corpus'
                ? wSplitRankCorpusBg
                : morphConfirmed
                  ? wSplitRankMorph
                  : enAposRight
                    ? wSplitRankEnApos
                    : 0);
        if (!bestPair || rankVal > bestPair.rankVal) {
          bestPair = { w1, w2, f1, f2, bgType, morphConfirmed: Boolean(morphConfirmed || enAposRight), rankVal };
        }
      }
    }

    return bestPair;
  }

  function findFusedTripleSplit(index, normQuery, activeLangId, ignoredWordsSet) {
    if (!normQuery || normQuery.length < 7 || normQuery.length > 24) return null;
    if (activeLangId === 'ru') {
      if (!/^[а-яё]+$/.test(normQuery)) return null;
    } else if (activeLangId === 'en') {
      if (!/^[a-z]+$/.test(normQuery)) return null;
    } else {
      return null;
    }
    const minTokenFreq = T9_WEIGHTS.FUSED_TRIPLE_MIN_TOKEN_FREQ;
    const tokenFreq = (token) => {
      if (!token) return 0;
      const idxs = lookupNormIndices(index, token);
      if (!idxs) return 0;
      let bestFreq = 0;
      for (let i = 0; i < idxs.length; i += 1) {
        const idx = idxs[i];
        if (getWordLangId(index, idx) !== activeLangId) continue;
        if (isIgnored(index.words[idx], ignoredWordsSet)) continue;
        if (index.freqs[idx] > bestFreq) bestFreq = index.freqs[idx];
      }
      return bestFreq;
    };
    let best = null;
    const n = normQuery.length;
    for (let i = 1; i <= n - 4; i += 1) {
      const t1 = normQuery.slice(0, i);
      if (t1.length === 1 && !SINGLE_CHAR_SPLIT_HEADS.has(t1)) continue;
      const f1 = tokenFreq(t1);
      if (f1 < minTokenFreq) continue;
      for (let j = i + 1; j <= n - 2; j += 1) {
        const t2 = normQuery.slice(i, j);
        const t3 = normQuery.slice(j);
        if (t2.length < 2) continue;
        if (t3.length < 2) continue;
        if (!COMMON_SPLIT_HEADS.has(t1) && !COMMON_SPLIT_HEADS.has(t2)) continue;
        const f2 = tokenFreq(t2);
        if (f2 < minTokenFreq) continue;
        const f3 = tokenFreq(t3);
        if (f3 < minTokenFreq) continue;
        const minF = Math.min(f1, f2, f3);
        const geom = Math.cbrt(f1 * f2 * f3);
        const score =
          Math.log10(minF + 1) * T9_WEIGHTS.SPLIT_RANK_MIN_FREQ_WEIGHT +
          Math.log10(geom + 1) * T9_WEIGHTS.SPLIT_RANK_GEOM_FREQ_WEIGHT +
          T9_WEIGHTS.FUSED_TRIPLE_SCORE_BASE;
        if (!best || score > best.score) {
          best = { word: `${t1} ${t2} ${t3}`, freq: minF, score };
        }
      }
    }
    return best;
  }

  const RU_LAUGH_RE = /^(?:а?ха(?:ха)+х?|[пб]ха(?:ха)+х?|хе(?:хе)+х?|хи(?:хи)+х?|гы(?:гы)+|бу(?:га)+га+)$/;
  const EN_LAUGH_RE = /^(?:a?ha(?:ha)+h?|he(?:he)+h?|lo(?:lo)+l*|ja(?:ja)+j?)$/;
  const SINGLE_CHAR_REPEAT_RE = /^([а-яёa-z])\1{2,}$/;
  const STRETCHED_FILLER_RE =
    /^(?:п+ф+|х+м+|б+р+|т+с+|м+д+а+|у+г+у+|а+г+а+|о+г+о+|н+у+|ш+ш+|z+z+|h+m+|u+m+|u+h+|b+r+|s+h+)$/;
  const HAS_TRIPLE_CHAR_RE = /(.)\1{2,}/;

  function isLaughterOrInterjection(lowerWord) {
    if (!lowerWord || lowerWord.length < 3) return false;
    if (RU_LAUGH_RE.test(lowerWord) || EN_LAUGH_RE.test(lowerWord)) return true;
    if (SINGLE_CHAR_REPEAT_RE.test(lowerWord)) return true;
    if (HAS_TRIPLE_CHAR_RE.test(lowerWord) && STRETCHED_FILLER_RE.test(lowerWord)) return true;
    return false;
  }

  function isProtectedSlangWord(lowerWord, normWord, opts, ctx) {
    if (!lowerWord) return false;
    const context = ctx || {};
    const settings = context.settings || {};
    const protectSlang =
      opts && opts.protectSlang !== undefined
        ? opts.protectSlang !== false
        : settings.protectSlang !== false;
    if (!protectSlang) return false;

    if (isLaughterOrInterjection(lowerWord)) return true;
    if (context.slangWordsSet && context.slangWordsSet.has(lowerWord)) return true;
    const yoMode = (opts && opts.yoMode) || settings.yoMode || 'force';
    if (
      yoMode !== 'off' &&
      normWord &&
      context.slangWordsNormSet &&
      context.slangWordsNormSet.has(normWord)
    ) {
      return true;
    }
    return false;
  }

  // === Конвейер скореров автокоррекции (FUZZY_SCORERS) ===
  const FUZZY_W_BG_USER_TRI = T9_WEIGHTS.FUZZY_BG_BONUS_USER_TRI;
  const FUZZY_W_BG_STARTER_TRI = T9_WEIGHTS.FUZZY_BG_BONUS_STARTER_TRI;
  const FUZZY_W_BG_CORPUS_TRI = T9_WEIGHTS.FUZZY_BG_BONUS_CORPUS_TRI;
  const FUZZY_W_BG_USER_BI = T9_WEIGHTS.FUZZY_BG_BONUS_USER_BI;
  const FUZZY_W_BG_STARTER_BI = T9_WEIGHTS.FUZZY_BG_BONUS_STARTER_BI;
  const FUZZY_W_BG_CORPUS_BI = T9_WEIGHTS.FUZZY_BG_BONUS_CORPUS_BI;
  const FUZZY_W_CTX_MULT_USER_TRI = T9_WEIGHTS.FUZZY_CTX_MULT_USER_TRI;
  const FUZZY_W_CTX_MULT_STARTER_TRI = T9_WEIGHTS.FUZZY_CTX_MULT_STARTER_TRI;
  const FUZZY_W_CTX_MULT_CORPUS_TRI = T9_WEIGHTS.FUZZY_CTX_MULT_CORPUS_TRI;
  const FUZZY_W_CTX_MULT_USER_BI = T9_WEIGHTS.FUZZY_CTX_MULT_USER_BI;
  const FUZZY_W_CTX_MULT_STARTER_BI = T9_WEIGHTS.FUZZY_CTX_MULT_STARTER_BI;
  const FUZZY_W_CTX_MULT_CORPUS_BI = T9_WEIGHTS.FUZZY_CTX_MULT_CORPUS_BI;
  const FUZZY_W_TOPIC_MAX_COST = T9_WEIGHTS.FUZZY_TOPIC_MAX_COST;
  const FUZZY_W_TOPIC_BONUS = T9_WEIGHTS.FUZZY_TOPIC_BONUS;
  const FUZZY_W_GRAM_POS_CAP = T9_WEIGHTS.FUZZY_GRAMMAR_POS_CAP;
  const FUZZY_W_GRAM_POS_SCALE = T9_WEIGHTS.FUZZY_GRAMMAR_POS_SCALE;
  const FUZZY_W_GRAM_NEG_FLOOR = T9_WEIGHTS.FUZZY_GRAMMAR_NEG_FLOOR;
  const FUZZY_W_GRAM_NEG_SCALE = T9_WEIGHTS.FUZZY_GRAMMAR_NEG_SCALE;
  const FUZZY_W_PHON_MIN_COST = T9_WEIGHTS.FUZZY_PHONETIC_MIN_COST;
  const FUZZY_W_PHON_MIN_FREQ = T9_WEIGHTS.FUZZY_PHONETIC_MIN_FREQ;
  const FUZZY_W_PHON_BONUS = T9_WEIGHTS.FUZZY_PHONETIC_BONUS;
  const FUZZY_W_FIRST_SAME = T9_WEIGHTS.FUZZY_FIRST_SAME_BONUS;
  const FUZZY_W_FIRST_SWAP = T9_WEIGHTS.FUZZY_FIRST_SWAP_BONUS;
  const FUZZY_W_PRIO_LANG = T9_WEIGHTS.FUZZY_PRIO_LANG_BONUS;
  const FUZZY_W_EN_APOS_MIN_FREQ = T9_WEIGHTS.FUZZY_EN_APOS_MIN_FREQ;
  const FUZZY_W_EN_APOS_BONUS = T9_WEIGHTS.FUZZY_EN_APOS_BONUS;
  const FUZZY_W_SCORE_COST_SLOPE = T9_WEIGHTS.FUZZY_SCORE_COST_SLOPE;
  const FUZZY_W_EDGE_EDIT_BONUS = T9_WEIGHTS.FUZZY_EDGE_EDIT_BONUS;

  const FUZZY_SCORERS = registerPipelineScorers('fuzzy', [
    {
      id: 'fuzzy.base_freq',
      pipeline: 'fuzzy',
      stage: 'scoring',
      ablatable: false,
      description: 'Базовый логарифм частоты кандидата автокоррекции',
      score(cand) {
        return Math.log10(cand.effectiveFreq + 1);
      }
    },
    {
      id: 'fuzzy.first_char_match',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус за совпадение или транспозицию первых букв при опечатке',
      score(cand) {
        return cand.sameFirst ? FUZZY_W_FIRST_SAME : cand.firstTwoSwap ? FUZZY_W_FIRST_SWAP : 0;
      }
    },
    {
      id: 'fuzzy.priority_lang',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус приоритетного языка пользователя в автокоррекции',
      score(cand, state) {
        return state.priorityLang !== 'auto' && cand.langId === state.priorityLang ? FUZZY_W_PRIO_LANG : 0;
      }
    },
    {
      id: 'fuzzy.ngram_context',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус N-граммного контекста кандидата автокоррекции',
      score(cand) {
        const ctxMatch = cand.ctxMatch;
        if (!ctxMatch) return 0;
        if (ctxMatch.tier === 'user_trigram') return FUZZY_W_BG_USER_TRI;
        if (ctxMatch.tier === 'starter_trigram') return FUZZY_W_BG_STARTER_TRI;
        if (ctxMatch.tier === 'corpus_trigram') return FUZZY_W_BG_CORPUS_TRI;
        if (ctxMatch.tier === 'user_bigram') return FUZZY_W_BG_USER_BI;
        if (ctxMatch.tier === 'starter_bigram') return FUZZY_W_BG_STARTER_BI;
        return FUZZY_W_BG_CORPUS_BI;
      }
    },
    {
      id: 'fuzzy.ru_grammar',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Русский падежно-грамматический бонус/штраф автокоррекции',
      score(cand) {
        const g = cand.grammarMult;
        if (g > 1) return Math.min(FUZZY_W_GRAM_POS_CAP, Math.log10(g) * FUZZY_W_GRAM_POS_SCALE);
        if (g < 1) return Math.max(FUZZY_W_GRAM_NEG_FLOOR, Math.log10(g) * FUZZY_W_GRAM_NEG_SCALE);
        return 0;
      }
    },
    {
      id: 'fuzzy.topic_match',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус совпадения кандидата опечатки с темой документа',
      score(cand) {
        return cand.hasTopicMatch ? FUZZY_W_TOPIC_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.ru_phonetic',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Фонетический бонус для русских слов с совпавшим фонетическим ключом',
      score(cand) {
        return cand.isPhoneticIdentity ? FUZZY_W_PHON_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.en_apostrophe',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус восстановления пропущенного апострофа в EN (dont -> don\'t)',
      score(cand) {
        return cand.isEnApostropheExact ? FUZZY_W_EN_APOS_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.personal_tie',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Персональный тайбрейк по тепловой карте соседних клавиш пользователя',
      score(cand) {
        return cand.personalTieBonus || 0;
      }
    },
    {
      id: 'fuzzy.edge_edit',
      pipeline: 'fuzzy',
      stage: 'scoring',
      description: 'Бонус уверенности для одиночной замены в первой или последней букве',
      score(cand) {
        return cand.isEdgeEdit ? FUZZY_W_EDGE_EDIT_BONUS : 0;
      }
    },
    {
      id: 'fuzzy.edit_cost',
      pipeline: 'fuzzy',
      stage: 'scoring',
      ablatable: false,
      description: 'Штраф за взвешенную стоимость редактирования (клавиатурный Дамерау-Левенштейн)',
      score(cand) {
        return -cand.adjCost * FUZZY_W_SCORE_COST_SLOPE;
      }
    }
  ]);

  function buildFuzzyContext(index, lowerQuery, normQuery, bestPrefixFreq, options, ctx) {
    const opts = options || {};
    const context = ctx || {};
    const reg = getRegistry(context.registry);
    const foldCfg = context.foldCfg || buildFoldConfig(reg);
    const settings = context.settings || {};
    const allowTypos = opts.allowTypos !== false;
    const allowLayout = opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const strictYoEnabled = yoMode === 'force' && opts.autoYo !== false;
    const foldEquivalence = yoMode !== 'off';
    const minAutoLen = Math.min(
      Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2),
      5
    );
    const keyboardProximity =
      opts.keyboardProximity !== undefined ? opts.keyboardProximity !== false : settings.keyboardProximity !== false;
    const adaptiveAutocorrect =
      opts.adaptiveAutocorrect !== undefined ? opts.adaptiveAutocorrect !== false : settings.adaptiveAutocorrect !== false;
    const personalKeyDiscounts =
      adaptiveAutocorrect && context.personalKeyDiscounts && typeof context.personalKeyDiscounts === 'object'
        ? context.personalKeyDiscounts
        : null;
    const hyphenSupport =
      opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const ignoreUppercase =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;
    const priorityLang = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const layoutDirection = opts.layoutDirection || settings.layoutDirection || 'both';
    const aggressiveness = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const prevLower = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Lower = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const wFuzzyTopicMax = T9_WEIGHTS.PREFIX_TOPIC_MAX_WORDS;
    let topicSet = null;
    if (topicWords.length > 0) {
      topicSet = new Set();
      for (let i = 0; i < topicWords.length && i < wFuzzyTopicMax; i += 1) {
        const tw = String(topicWords[i] || '').trim().toLowerCase();
        if (tw) topicSet.add(tw);
      }
    }
    const rawToken = opts.rawWord ? String(opts.rawWord).trim() : '';
    const activeLangSet = index && index.activeLangSet ? index.activeLangSet : null;

    return {
      index,
      lowerQuery,
      normQuery,
      bestPrefixFreq,
      opts,
      context,
      reg,
      foldCfg,
      settings,
      userDict: context.userDict || {},
      userDictEntries: context.userDictEntries || [],
      userBoosts: context.userBoosts || {},
      userBoostTimestamps: context.userBoostTimestamps || null,
      ignoredWordsSet: context.ignoredWordsSet,
      learningEnabled: settings.learningEnabled !== false,
      allowTypos,
      allowLayout,
      yoMode,
      strictYoEnabled,
      foldEquivalence,
      minAutoLen,
      keyboardProximity,
      personalKeyDiscounts,
      hyphenSupport,
      ignoreUppercase,
      priorityLang,
      layoutDirection,
      aggressiveness,
      prevLower,
      prev2Lower,
      topicSet,
      activeLangSet,
      thresholds: getAggressivenessThresholds(aggressiveness, normQuery.length),
      rawToken,
      isDoubleCapsToken: allowTypos && isAccidentalDoubleCaps(rawToken),
      isMidSentenceCapitalized: isMidSentenceProperNoun(rawToken, prevLower),
      isTitleCaseWord: isTitleCaseToken(rawToken),
      isTechnicalToken: isProtectedTechnicalToken(rawToken),
      sessionWordsList: Array.isArray(opts.sessionWords) ? opts.sessionWords : [],
      nowMs: Number.isFinite(context.nowMs) ? context.nowMs : (Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()),
      disabledScorers: normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers),
      inUser: false,
      knownFreq: 0,
      deferredStrictYoWord: '',
      activeMatchEarly: null,
      activeMatch: null,
      anyMatch: null,
      overrideMode: false,
      overrideMinRatio: 0,
      overrideTrailingOnly: false,
      overrideEnStrict: false,
      ctxLookup: null,
      queryPhonKey: '',
      seenIdx: new Set(),
      fuzzyCandidates: []
    };
  }

  // Детерминированные ранние защиты, жёсткое «ё», склейки, EN-контекст и RU морфо-фиксы
  function runFuzzyEarlyGuardsAndRules(state) {
    const { index, lowerQuery, normQuery, rawToken, foldCfg, userDict, ignoredWordsSet } = state;

    if (rawToken && state.ignoreUppercase && isProtectedUppercaseToken(rawToken)) {
      return { autocorrect: null, extras: [] };
    }
    if (
      (!state.allowTypos && !state.allowLayout && !state.strictYoEnabled) ||
      normQuery.length < state.minAutoLen ||
      isIgnored(lowerQuery, ignoredWordsSet) ||
      isProtectedSlangWord(lowerQuery, normQuery, state.opts, state.context)
    ) {
      return { autocorrect: null, extras: [] };
    }

    state.inUser = isInUserDict(lowerQuery, normQuery, state.yoMode, state.context);
    state.knownFreq = getBestKnownFrequency(index, lowerQuery, normQuery, state.yoMode);

    // Keep an unknown Pascal-style name intact. Double Shift is still
    // corrected when the entire lower-case spelling is attested.
    if (state.isDoubleCapsToken && !state.inUser && !state.knownFreq && /^[A-Z]/.test(rawToken)) {
      return {autocorrect: null, extras: []};
    }
    if (state.isDoubleCapsToken && (state.inUser || state.knownFreq >= T9_WEIGHTS.FUZZY_DOUBLE_CAPS_MIN_FREQ)) {
      let fixedWord = lowerQuery;
      if (
        state.strictYoEnabled &&
        normalizeWithFold(lowerQuery, foldCfg) === lowerQuery &&
        !Object.prototype.hasOwnProperty.call(userDict, lowerQuery)
      ) {
        const strictYoWord = index.strictYoMap.get(normQuery);
        if (strictYoWord && !isIgnored(strictYoWord, ignoredWordsSet)) fixedWord = strictYoWord;
      }
      if (!isIgnored(fixedWord, ignoredWordsSet)) {
        return {
          autocorrect: { word: fixedWord, reason: 'typo', freq: Math.max(state.knownFreq, USER_DICT_BASE_WEIGHT) },
          extras: [fixedWord]
        };
      }
    }

    if (
      state.strictYoEnabled &&
      normalizeWithFold(lowerQuery, foldCfg) === lowerQuery &&
      !Object.prototype.hasOwnProperty.call(userDict, lowerQuery)
    ) {
      const strictYoWord = index.strictYoMap.get(normQuery);
      if (strictYoWord && strictYoWord !== lowerQuery && !isIgnored(strictYoWord, ignoredWordsSet)) {
        const strictBaseFreq = state.prevLower ? getBestKnownFrequency(index, strictYoWord, normQuery, 'off') : 999999;
        if (state.prevLower && strictBaseFreq <= T9_WEIGHTS.FUZZY_STRICT_YO_DEFER_MAX_FREQ) {
          state.deferredStrictYoWord = strictYoWord;
        } else {
          return {
            autocorrect: { word: strictYoWord, reason: 'yo', freq: USER_DICT_BASE_WEIGHT },
            extras: []
          };
        }
      }
    }

    if (state.inUser) return { autocorrect: null, extras: [] };

    if (state.sessionWordsList.length > 0) {
      for (let i = 0; i < state.sessionWordsList.length && i < 24; i += 1) {
        const it = state.sessionWordsList[i];
        const sw = typeof it === 'string' ? it.trim() : (it && it.word ? String(it.word).trim() : '');
        if (!sw) continue;
        const swLower = sw.toLowerCase();
        const swNorm = state.foldEquivalence ? normalizeWithFold(swLower, foldCfg) : swLower;
        if (swLower === lowerQuery || swNorm === normQuery) {
          return { autocorrect: null, extras: [] };
        }
      }
    }

    if (state.allowTypos && Object.prototype.hasOwnProperty.call(CURATED_FUSED_CORRECTIONS, normQuery)) {
      let fusedTarget = CURATED_FUSED_CORRECTIONS[normQuery];
      if (state.hyphenSupport || fusedTarget.indexOf('-') === -1) {
        if (state.yoMode === 'off') fusedTarget = normalizeWithFold(fusedTarget, foldCfg);
        if (!isIgnored(fusedTarget, ignoredWordsSet)) {
          return { autocorrect: { word: fusedTarget, reason: 'typo', freq: USER_DICT_BASE_WEIGHT }, extras: [fusedTarget] };
        }
      }
    }

    if (
      state.allowTypos &&
      state.aggressiveness !== 'soft' &&
      Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, normQuery)
    ) {
      let smartFused = CURATED_FUSED_SMART_SPLITS[normQuery];
      if (state.hyphenSupport || smartFused.indexOf('-') === -1) {
        if (state.yoMode === 'off') smartFused = normalizeWithFold(smartFused, foldCfg);
        if (!isIgnored(smartFused.toLowerCase(), ignoredWordsSet) && !isAutocorrectSuppressed(lowerQuery, smartFused, state.context)) {
          return { autocorrect: { word: smartFused, reason: 'typo', freq: USER_DICT_BASE_WEIGHT }, extras: [smartFused] };
        }
      }
    }

    state.activeMatchEarly = detectQueryLanguage(normQuery, index.activeLangs);
    const activeMatchEarly = state.activeMatchEarly;

    if (
      state.allowTypos &&
      activeMatchEarly &&
      activeMatchEarly.id === 'en' &&
      state.aggressiveness !== 'soft' &&
      typeof getEnContextualAutocorrectCandidate === 'function'
    ) {
      const enFix = getEnContextualAutocorrectCandidate(
        index, state.prev2Lower, state.prevLower, lowerQuery, normQuery, state.opts, state.context, foldCfg
      );
      if (enFix && enFix.word) return { autocorrect: enFix, extras: [enFix.word] };
    }

    return runFuzzyRuMorphRules(state);
  }

  function runFuzzyRuMorphRules(state) {
    const { index, lowerQuery, normQuery, activeMatchEarly, foldCfg, userDict, ignoredWordsSet } = state;
    if (!state.allowTypos || !activeMatchEarly || activeMatchEarly.id !== 'ru') return null;

    if (normQuery.length >= 4 && /(?:еш|иш)$/.test(normQuery)) {
      const softHit = pickBestIndexedWordForLang(
        index, normQuery + 'ь', 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
      );
      if (softHit && softHit.freq >= T9_WEIGHTS.FUZZY_RU_SOFTSIGN_MIN_FREQ && softHit.freq >= Math.max(state.knownFreq * T9_WEIGHTS.FUZZY_RU_SOFTSIGN_RATIO, T9_WEIGHTS.FUZZY_RU_SOFTSIGN_MIN_FREQ)) {
        return { autocorrect: { word: softHit.word, reason: 'typo', freq: softHit.freq }, extras: [softHit.word] };
      }
    }

    if (normQuery.length >= 5 && /тса$/.test(normQuery)) {
      const stem = normQuery.slice(0, -3);
      const preferInf = Boolean(state.prevLower && RU_INFINITIVE_TRIGGERS.has(state.prevLower));
      const primaryHit = pickBestIndexedWordForLang(
        index, stem + (preferInf ? 'ться' : 'тся'), 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
      );
      const wRuTsaMinFreq = T9_WEIGHTS.FUZZY_RU_TSA_MIN_FREQ;
      const chosenTsa =
        primaryHit && primaryHit.freq >= wRuTsaMinFreq
          ? primaryHit
          : pickBestIndexedWordForLang(
              index, stem + (preferInf ? 'тся' : 'ться'), 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
            );
      if (chosenTsa && chosenTsa.freq >= wRuTsaMinFreq) {
        return { autocorrect: { word: chosenTsa.word, reason: 'typo', freq: chosenTsa.freq }, extras: [chosenTsa.word] };
      }
    }

    if (state.prevLower) {
      const wRuTsyaMinFreq = T9_WEIGHTS.FUZZY_RU_TSYA_MIN_FREQ;
      if (lowerQuery.endsWith('ться') && lowerQuery.length >= 6) {
        // Preserve the infinitive through an intervening dative pronoun.
        if (state.knownFreq > 0 && RU_DATIVE_IMPERSONAL_SUBJECTS.has(state.prevLower) && RU_INFINITIVE_TRIGGERS.has(state.prev2Lower)) {
          return { autocorrect: null, extras: [] };
        }
        const shouldBeFinite =
          RU_STRICT_FINITE_SUBJECTS.has(state.prevLower) ||
          (RU_DATIVE_IMPERSONAL_SUBJECTS.has(state.prevLower) &&
            RU_DATIVE_IMPERSONAL_TSYA.has(lowerQuery));
        if (shouldBeFinite) {
          const tsyaHit = pickBestIndexedWordForLang(
            index, normQuery.slice(0, -4) + 'тся', 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
          );
          if (tsyaHit && tsyaHit.freq >= wRuTsyaMinFreq) {
            return { autocorrect: { word: tsyaHit.word, reason: 'context', freq: tsyaHit.freq }, extras: [tsyaHit.word] };
          }
        }
      } else if (
        lowerQuery.endsWith('тся') &&
        lowerQuery.length >= 5 &&
        (RU_STRICT_INF_TRIGGERS.has(state.prevLower) || RU_INFINITIVE_TRIGGERS.has(state.prevLower))
      ) {
        const infHit = pickBestIndexedWordForLang(
          index, normQuery.slice(0, -3) + 'ться', 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
        );
        if (infHit && infHit.freq >= wRuTsyaMinFreq) {
          return { autocorrect: { word: infHit.word, reason: 'context', freq: infHit.freq }, extras: [infHit.word] };
        }
      }
    }

    if (
      state.hyphenSupport &&
      normQuery.length >= 4 &&
      normQuery.indexOf('-') === -1 &&
      state.knownFreq <= T9_WEIGHTS.FUZZY_RU_HYPHEN_KNOWN_MAX_FREQ
    ) {
      let bestHyphen = null;
      const minHyphenFreq = state.knownFreq > 0 ? T9_WEIGHTS.FUZZY_RU_HYPHEN_MIN_FREQ_KNOWN : T9_WEIGHTS.FUZZY_RU_HYPHEN_MIN_FREQ_UNKNOWN;
      const wHyphenKnownRatio = T9_WEIGHTS.FUZZY_RU_HYPHEN_KNOWN_RATIO;
      for (let k = 2; k <= normQuery.length - 2; k += 1) {
        const hHit = pickBestIndexedWordForLang(
          index, normQuery.slice(0, k) + '-' + normQuery.slice(k), 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
        );
        if (!hHit || hHit.freq < minHyphenFreq) continue;
        if (state.knownFreq > 0 && hHit.freq < state.knownFreq * wHyphenKnownRatio) continue;
        if (!bestHyphen || hHit.freq > bestHyphen.freq) bestHyphen = hHit;
      }
      if (bestHyphen) {
        return { autocorrect: { word: bestHyphen.word, reason: 'typo', freq: bestHyphen.freq }, extras: [bestHyphen.word] };
      }
    }

    return null;
  }

  // Контекстная коррекция real-word опечаток и падежных ошибок
  function tryFuzzyRealWordContextFix(state) {
    const { index, lowerQuery, normQuery, prevLower, prev2Lower, activeMatchEarly, foldCfg, context, ignoredWordsSet, userDict } = state;
    if (!(state.knownFreq > 0 && state.allowTypos && prevLower && activeMatchEarly && normQuery.length <= MAX_DP_LEN)) {
      return null;
    }
    const maxKnownFreq = state.aggressiveness === 'soft' ? T9_WEIGHTS.FUZZY_REALWORD_MAX_KNOWN_SOFT : T9_WEIGHTS.FUZZY_REALWORD_MAX_KNOWN_NORMAL;
    const minRatio =
      state.aggressiveness === 'soft'
        ? T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_SOFT
        : state.aggressiveness === 'strict'
          ? T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_STRICT
          : T9_WEIGHTS.FUZZY_REALWORD_MIN_RATIO_NORMAL;
    const maxCost =
      state.aggressiveness === 'soft'
        ? T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_SOFT
        : state.aggressiveness === 'strict'
          ? T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_STRICT
          : T9_WEIGHTS.FUZZY_REALWORD_MAX_COST_NORMAL;

    const existingCtxMatch = getContextMatchInfo(prev2Lower, prevLower, lowerQuery, normQuery, context, foldCfg, state.activeLangSet);
    const hasStrongExistingContext = Boolean(
      existingCtxMatch && !(existingCtxMatch.tier === 'user_bigram' && existingCtxMatch.freq < 2)
    );

    if (state.knownFreq <= maxKnownFreq && !hasStrongExistingContext) {
      const wRwUserTriCap = T9_WEIGHTS.FUZZY_REALWORD_USER_TRI_CAP;
      const wRwStarterTriCap = T9_WEIGHTS.FUZZY_REALWORD_STARTER_TRI_CAP;
      const wRwCorpusTriCap = T9_WEIGHTS.FUZZY_REALWORD_CORPUS_TRI_CAP;
      const wRwUserBiCap = T9_WEIGHTS.FUZZY_REALWORD_USER_BI_CAP;
      const wRwCorpusBiCap = T9_WEIGHTS.FUZZY_REALWORD_CORPUS_BI_CAP;
      const wRwTriHighRatio = T9_WEIGHTS.FUZZY_REALWORD_TRI_HIGH_RATIO;
      const wRwTriHighFreq = T9_WEIGHTS.FUZZY_REALWORD_TRI_HIGH_FREQ;
      const wRwTriHighMaxCost = T9_WEIGHTS.FUZZY_REALWORD_TRI_HIGH_MAX_COST;
      const wRwStrongExpectCost = T9_WEIGHTS.FUZZY_REALWORD_STRONG_EXPECT_COST;
      const wRwUserRatioFloor = T9_WEIGHTS.FUZZY_REALWORD_USER_RATIO_FLOOR;
      const wRwUserRatioDiv = T9_WEIGHTS.FUZZY_REALWORD_USER_RATIO_DIV;
      const wRwStrongRatioFloor = T9_WEIGHTS.FUZZY_REALWORD_STRONG_RATIO_FLOOR;
      const wRwStrongRatioMult = T9_WEIGHTS.FUZZY_REALWORD_STRONG_RATIO_MULT;
      const wRwMinCandStrong = T9_WEIGHTS.FUZZY_REALWORD_MIN_CAND_STRONG;
      const wRwMinCandNormal = T9_WEIGHTS.FUZZY_REALWORD_MIN_CAND_NORMAL;
      const wRwRankCostSlope = T9_WEIGHTS.FUZZY_REALWORD_RANK_COST_SLOPE;
      const wRwRankUserBonus = T9_WEIGHTS.FUZZY_REALWORD_RANK_USER_BONUS;
      const wRwRankTriBonus = T9_WEIGHTS.FUZZY_REALWORD_RANK_TRI_BONUS;

      const expectedNext = [];
      const seenCand = new Set();
      const pushExpect = (cand, isUser, count, isTrigram, isStarter) => {
        if (!cand || seenCand.has(cand)) return;
        seenCand.add(cand);
        expectedNext.push({ word: cand, isUser, count, isTrigram, isStarter: Boolean(isStarter) });
      };

      const prevNorm = normalizeWithFold(prevLower, foldCfg);
      if (prev2Lower) {
        const prev2Norm = normalizeWithFold(prev2Lower, foldCfg);
        const pairKey = `${prev2Lower}\t${prevLower}`;
        const pairNorm = `${prev2Norm}\t${prevNorm}`;
        const uTri = context.trigramsByPair && (context.trigramsByPair.get(pairKey) || (pairNorm !== pairKey ? context.trigramsByPair.get(pairNorm) : null));
        if (uTri) {
          for (let i = 0; i < uTri.length && i < wRwUserTriCap; i += 1) pushExpect(uTri[i].next, true, uTri[i].count || 1, true, false);
        }
        const sTri = context.starterTrigramsByPair && (context.starterTrigramsByPair.get(pairKey) || (context.starterTrigramsByNorm ? context.starterTrigramsByNorm.get(pairNorm) : null));
        if (sTri) {
          for (let i = 0; i < sTri.length && i < wRwStarterTriCap; i += 1) pushExpect(sTri[i], false, 1, true, true);
        }
        if (context.corpusNgrams && typeof forEachCorpusTrigram === 'function') {
          let addedTri = 0;
          forEachCorpusTrigram(
            context.corpusNgrams, prev2Lower, prev2Norm, prevLower, prevNorm, true, state.activeLangSet,
            (w) => {
              if (addedTri >= wRwCorpusTriCap) return;
              pushExpect(w, false, 1, true, false);
              addedTri += 1;
            }
          );
        } else {
          const cTri = context.corpusTrigramsByPair && (context.corpusTrigramsByPair.get(pairKey) || (context.corpusTrigramsByNorm ? context.corpusTrigramsByNorm.get(pairNorm) : null));
          if (cTri) {
            for (let i = 0; i < cTri.length && i < wRwCorpusTriCap; i += 1) {
              if (!state.activeLangSet || !cTri[i].lang || state.activeLangSet.has(cTri[i].lang)) pushExpect(cTri[i].word, false, 1, true, false);
            }
          }
        }
      }
      const userBgBucket = context.bigramsByPrev && context.bigramsByPrev.get(prevLower);
      if (userBgBucket) {
        for (let i = 0; i < userBgBucket.length && i < wRwUserBiCap; i += 1) pushExpect(userBgBucket[i].next, true, userBgBucket[i].count || 1, false, false);
      }
      const starterBg =
        (context.starterBigramsByPrev && context.starterBigramsByPrev.get(prevLower)) ||
        (state.yoMode !== 'off' && context.starterBigramsByNorm && context.starterBigramsByNorm.get(prevNorm));
      if (starterBg) {
        for (let i = 0; i < starterBg.length; i += 1) pushExpect(starterBg[i], false, 1, false, true);
      }
      if (context.corpusNgrams && typeof forEachCorpusBigram === 'function') {
        let addedBi = 0;
        forEachCorpusBigram(
          context.corpusNgrams, prevLower, prevNorm, state.yoMode !== 'off', state.activeLangSet,
          (w) => {
            if (addedBi >= wRwCorpusBiCap) return;
            pushExpect(w, false, 1, false, false);
            addedBi += 1;
          }
        );
      } else {
        const corpusBg =
          context.corpusBigramsByPrev &&
          (context.corpusBigramsByPrev.get(prevLower) ||
            (state.yoMode !== 'off' && context.corpusBigramsByNorm && context.corpusBigramsByNorm.get(prevNorm)));
        if (corpusBg) {
          for (let i = 0; i < corpusBg.length && i < wRwCorpusBiCap; i += 1) {
            if (!state.activeLangSet || !corpusBg[i].lang || state.activeLangSet.has(corpusBg[i].lang)) pushExpect(corpusBg[i].word, false, 1, false, false);
          }
        }
      }

      let bestContextCandidate = null;
      for (let i = 0; i < expectedNext.length; i += 1) {
        const item = expectedNext[i];
        const cand = item.word;
        if (cand === lowerQuery || isIgnored(cand, ignoredWordsSet)) continue;
        if (!state.hyphenSupport && cand.indexOf('-') !== -1) continue;
        const candNorm = normalizeWithFold(cand, foldCfg);
        if (candNorm === normQuery || Math.abs(candNorm.length - normQuery.length) > 1) continue;

        const dl = computeWeightedDamerauLevenshtein(normQuery, candNorm, activeMatchEarly, state.keyboardProximity, 1, state.personalKeyDiscounts);
        if (dl.edits !== 1) continue;
        const candFreq = getBestKnownFrequency(index, cand, candNorm, state.yoMode);
        const effectiveMaxCost =
          item.isTrigram && candFreq >= Math.max(state.knownFreq * wRwTriHighRatio, wRwTriHighFreq)
            ? Math.max(maxCost, wRwTriHighMaxCost)
            : maxCost;
        if (dl.cost > effectiveMaxCost) continue;
        const isStrongExpect = (item.isTrigram || item.isStarter) && dl.cost <= wRwStrongExpectCost;
        const effectiveRatio =
          item.isUser && item.count >= 2
            ? Math.max(wRwUserRatioFloor, minRatio / wRwUserRatioDiv)
            : isStrongExpect
              ? Math.max(wRwStrongRatioFloor, minRatio * wRwStrongRatioMult)
              : minRatio;
        const minCandFreq = isStrongExpect ? wRwMinCandStrong : wRwMinCandNormal;
        if (candFreq < Math.max(state.knownFreq * effectiveRatio, minCandFreq)) continue;

        let finalCand = cand;
        if (state.strictYoEnabled && normalizeWithFold(finalCand, foldCfg) === finalCand && !Object.prototype.hasOwnProperty.call(userDict, finalCand)) {
          const yoVariant = index.strictYoMap.get(candNorm);
          if (yoVariant && !isIgnored(yoVariant, ignoredWordsSet)) finalCand = yoVariant;
        }
        const personalTieBonus =
          state.personalKeyDiscounts && dl.edits === 1 && normQuery.length === candNorm.length
            ? computePersonalAdjacentTieBonus(normQuery, candNorm, activeMatchEarly, state.keyboardProximity, state.personalKeyDiscounts)
            : 0;
        const rank =
          Math.log10(candFreq + 1) -
          dl.cost * wRwRankCostSlope +
          (item.isUser ? wRwRankUserBonus : 0) +
          (item.isTrigram ? wRwRankTriBonus : 0) +
          personalTieBonus;
        if (!bestContextCandidate || rank > bestContextCandidate.rank) {
          bestContextCandidate = { word: finalCand, freq: candFreq, rank };
        }
      }
      if (bestContextCandidate) {
        return {
          autocorrect: { word: bestContextCandidate.word, reason: 'context', freq: bestContextCandidate.freq },
          extras: [bestContextCandidate.word]
        };
      }
    }

    if (activeMatchEarly.id === 'ru' && state.aggressiveness !== 'soft' && !state.inUser) {
      const prepFix = getRuPrepositionalCaseCandidate(prev2Lower, prevLower, normQuery);
      if (prepFix && (!hasStrongExistingContext || prepFix.forceOverrideContext)) {
        const prepHit = pickBestIndexedWordForLang(
          index, prepFix.targetNorm, 'ru', state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
        );
        if (prepHit && prepHit.word !== lowerQuery && prepHit.freq >= prepFix.minFreq) {
          return { autocorrect: { word: prepHit.word, reason: 'context', freq: prepHit.freq }, extras: [prepHit.word] };
        }
      }
      if (!existingCtxMatch && !state.isMidSentenceCapitalized && typeof getRuMorphCaseAutocorrectCandidate === 'function') {
        const morphFix = getRuMorphCaseAutocorrectCandidate(
          index, prev2Lower, prevLower, lowerQuery, normQuery, state.opts, context, foldCfg
        );
        if (morphFix && morphFix.word && morphFix.word !== lowerQuery) {
          return { autocorrect: { word: morphFix.word, reason: 'context', freq: morphFix.freq }, extras: [morphFix.word] };
        }
      }
    }
    return null;
  }

  function resolveFuzzyOverrideOrEarlyReturn(state) {
    const { index, lowerQuery, normQuery, knownFreq, activeMatchEarly, foldCfg, context, ignoredWordsSet, userDict } = state;
    if (!(knownFreq > 0)) return null;

    if (knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_RARE_MAX_FREQ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_RARE_RATIO;
      return null;
    }
    if (knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_SHORT_MAX_FREQ && normQuery.length <= 4) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_SHORT_RATIO;
      return null;
    }
    if (activeMatchEarly && activeMatchEarly.id === 'en' && normQuery.length >= 5 && knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_EN_MAX_FREQ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_EN_RATIO;
      state.overrideEnStrict = true;
      return null;
    }
    if (state.opts.isCommittedWord && normQuery.length >= 6 && knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_COMMIT_MAX_FREQ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_COMMIT_RATIO;
      state.overrideTrailingOnly = true;
      return null;
    }
    if (
      state.opts.isCommittedWord &&
      activeMatchEarly &&
      activeMatchEarly.id === 'ru' &&
      normQuery.length >= 6 &&
      knownFreq <= T9_WEIGHTS.FUZZY_OVERRIDE_RU_TAIL_MAX_FREQ &&
      /(?:тс|дн|ьн|чн|льк)$/.test(normQuery)
    ) {
      state.overrideMode = true;
      state.overrideMinRatio = T9_WEIGHTS.FUZZY_OVERRIDE_RU_TAIL_RATIO;
      state.overrideTrailingOnly = true;
      return null;
    }

    if (state.allowTypos && !state.inUser && activeMatchEarly && normQuery.length >= 6 && knownFreq <= T9_WEIGHTS.FUZZY_EARLY_COMPOUND_MAX_KNOWN) {
      const splitCtxEarly = {
        bigramsByPrev: context.bigramsByPrev,
        starterBigramsByPrev: context.starterBigramsByPrev,
        starterBigramsByNorm: context.starterBigramsByNorm,
        corpusNgrams: context.corpusNgrams,
        corpusBigramsByPrev: context.corpusBigramsByPrev,
        corpusBigramsByNorm: context.corpusBigramsByNorm,
        ignoredWordsSet,
        hyphenSupport: state.hyphenSupport,
        yoMode: state.yoMode
      };
      const wEarlyCompMinPair = T9_WEIGHTS.FUZZY_EARLY_COMPOUND_MIN_PAIR;
      const wEarlyCompRatio = T9_WEIGHTS.FUZZY_EARLY_COMPOUND_RATIO;
      let bestCompound = null;
      for (let k = 2; k <= normQuery.length - 2; k += 1) {
        const pair = resolveSplitPairWords(index, normQuery.slice(0, k), normQuery.slice(k), activeMatchEarly.id, state.strictYoEnabled, splitCtxEarly, foldCfg);
        if (!pair || !pair.bgType) continue;
        const pairFreq = Math.min(pair.f1, pair.f2);
        if (pairFreq < wEarlyCompMinPair || pairFreq < knownFreq * wEarlyCompRatio) continue;
        if (!bestCompound || pairFreq > bestCompound.freq) bestCompound = { word: `${pair.w1} ${pair.w2}`, freq: pairFreq };
      }
      if (bestCompound) {
        return { autocorrect: { word: bestCompound.word, reason: 'typo', freq: bestCompound.freq }, extras: [bestCompound.word] };
      }
    }

    if (
      state.allowLayout &&
      state.prevLower &&
      knownFreq <= T9_WEIGHTS.FUZZY_EARLY_LAYOUT_MAX_KNOWN &&
      activeMatchEarly &&
      activeMatchEarly.layoutSwitchTarget &&
      index.activeLangSet &&
      index.activeLangSet.has(activeMatchEarly.layoutSwitchTarget) &&
      isLayoutDirectionAllowed(activeMatchEarly.id, activeMatchEarly.layoutSwitchTarget, state.layoutDirection) &&
      activeMatchEarly.layoutLowerMap
    ) {
      const targetLangObj = state.reg && state.reg.languageMap ? state.reg.languageMap[activeMatchEarly.layoutSwitchTarget] : null;
      if (targetLangObj && targetLangObj.singleLangLowerRe.test(normalizeWithFold(state.prevLower, foldCfg))) {
        const converted = convertLayoutCaseAware(state.rawToken, lowerQuery, activeMatchEarly, state.reg);
        if (converted && !isIgnored(converted, ignoredWordsSet)) {
          const convNorm = normalizeWithFold(converted, foldCfg);
          const crossHit = pickBestIndexedWordForLang(
            index, convNorm, targetLangObj.id, state.strictYoEnabled, state.yoMode, ignoredWordsSet, state.hyphenSupport, foldCfg, userDict
          );
          if (crossHit && crossHit.freq >= T9_WEIGHTS.FUZZY_EARLY_LAYOUT_MIN_HIT && crossHit.freq >= knownFreq * T9_WEIGHTS.FUZZY_EARLY_LAYOUT_RATIO) {
            return { autocorrect: { word: crossHit.word, reason: 'layout', freq: crossHit.freq }, extras: [crossHit.word] };
          }
        }
      }
    }
    return { autocorrect: null, extras: [] };
  }

  // Этап 1A: поиск кандидата при забытой раскладке (точный, userDict, 1-edit SymSpell, префиксы)
  function findFuzzyLayoutCandidate(state) {
    let layoutWord = null;
    let layoutPrefixWords = [];
    const { index, anyMatch, foldCfg, ignoredWordsSet, userDict } = state;

    if (
      state.overrideMode ||
      !state.allowLayout ||
      !anyMatch.layoutSwitchTarget ||
      !index.activeLangSet ||
      !index.activeLangSet.has(anyMatch.layoutSwitchTarget) ||
      !isLayoutDirectionAllowed(anyMatch.id, anyMatch.layoutSwitchTarget, state.layoutDirection) ||
      !anyMatch.layoutLowerMap
    ) {
      return { layoutWord, layoutPrefixWords };
    }

    const converted = convertLayoutCaseAware(state.rawToken, state.lowerQuery, anyMatch, state.reg);
    if (!converted || isIgnored(converted, ignoredWordsSet)) return { layoutWord, layoutPrefixWords };

    const convNorm = normalizeWithFold(converted, foldCfg);
    // Missing final ь in a second-person verb typed on the Latin layout.
    // Require Russian context (possibly still awaiting its own layout response).
    if (anyMatch.id === 'en' && state.allowTypos && state.aggressiveness !== 'soft' &&
        /^[а-яё]{2,}[еи]ш$/u.test(convNorm) && /^(?:как|ты|rfr|ns)$/u.test(state.prevLower) &&
        !state.knownFreq && !userDict[state.lowerQuery] && !userDict[converted]) {
      const verb = convNorm + 'ь';
      const freq = getBestKnownFrequency(index, verb, verb, state.yoMode);
      if (freq >= T9_WEIGHTS.LOOKBACK_RU_LAYOUT_MIN_FREQ && !isIgnored(verb, ignoredWordsSet) &&
          !isAutocorrectSuppressed(state.lowerQuery, verb, state.context)) {
        return {layoutWord: {word: verb, freq, reason: 'layout', missingSoftSign: true}, layoutPrefixWords};
      }
    }

    const exactLayoutIndices = lookupNormIndices(index, convNorm);
    if (exactLayoutIndices && exactLayoutIndices.length > 0) {
      const explicitExactIdx = converted !== convNorm ? findExactWordIndexByNorm(index, converted, convNorm) : -1;
      const idx = explicitExactIdx !== -1 ? explicitExactIdx : exactLayoutIndices[0];
      let layoutCandidateWord = index.words[idx];
      if (
        explicitExactIdx === -1 &&
        state.strictYoEnabled &&
        normalizeWithFold(layoutCandidateWord, foldCfg) === layoutCandidateWord &&
        index.strictYoMap.has(convNorm)
      ) {
        layoutCandidateWord = index.strictYoMap.get(convNorm);
      }
      if (!isIgnored(layoutCandidateWord, ignoredWordsSet) && (state.hyphenSupport || layoutCandidateWord.indexOf('-') === -1)) {
        layoutWord = { word: layoutCandidateWord, freq: index.freqs[idx], reason: 'layout', exact: true };
      }
      return { layoutWord, layoutPrefixWords };
    }

    const userEntry = userDict[converted];
    if (userEntry && !isIgnored(userEntry.word, ignoredWordsSet)) {
      return { layoutWord: { word: userEntry.word, freq: USER_DICT_BASE_WEIGHT, reason: 'layout', exact: true }, layoutPrefixWords };
    }

    const targetLang = state.reg && state.reg.languageMap ? state.reg.languageMap[anyMatch.layoutSwitchTarget] : null;
    if (
      state.allowTypos &&
      targetLang &&
      convNorm.length >= 4 &&
      convNorm.length <= MAX_DP_LEN &&
      targetLang.singleLangLowerRe.test(convNorm)
    ) {
      const seenLayoutFuzzy = new Set();
      const probedLayoutHashes = new Set();
      let bestLayoutFuzzy = null;
      const layoutMaxCost = convNorm.length >= 5 ? T9_WEIGHTS.FUZZY_LAYOUT_MAX_COST_LONG : T9_WEIGHTS.FUZZY_LAYOUT_MAX_COST_SHORT;
      const wLayoutShortCost = T9_WEIGHTS.FUZZY_LAYOUT_MAX_COST_SHORT;
      const wLayoutLowFreqSplit = T9_WEIGHTS.FUZZY_LAYOUT_MIN_FREQ_SHORT;
      const wLayoutRankSlope = T9_WEIGHTS.FUZZY_LAYOUT_RANK_COST_SLOPE;
      const minLayoutFuzzyFreq =
        convNorm.length >= 8
          ? T9_WEIGHTS.FUZZY_LAYOUT_MIN_FREQ_LEN8
          : convNorm.length >= 6
            ? T9_WEIGHTS.FUZZY_LAYOUT_MIN_FREQ_LEN6
            : wLayoutLowFreqSplit;

      const evalLayoutFuzzyIdx = (idx) => {
        if (seenLayoutFuzzy.has(idx)) return;
        seenLayoutFuzzy.add(idx);
        if (getWordLangId(index, idx) !== targetLang.id) return;
        const candFreq = index.freqs[idx];
        if (candFreq < minLayoutFuzzyFreq) return;
        const rawW = index.words[idx];
        if (!state.hyphenSupport && rawW.indexOf('-') !== -1) return;
        const tNorm = !state.foldEquivalence ? rawW : index.norms[idx];
        if (!state.foldEquivalence && rawW !== tNorm) return;
        if (Math.abs(tNorm.length - convNorm.length) > 1) return;
        const dl = computeWeightedDamerauLevenshtein(convNorm, tNorm, targetLang, state.keyboardProximity, 1, state.personalKeyDiscounts);
        const effectiveLayoutMaxCost = candFreq < wLayoutLowFreqSplit ? Math.min(layoutMaxCost, wLayoutShortCost) : layoutMaxCost;
        if (dl.edits !== 1 || dl.cost > effectiveLayoutMaxCost) return;
        let finalW = rawW;
        if (state.strictYoEnabled && normalizeWithFold(finalW, foldCfg) === finalW && !Object.prototype.hasOwnProperty.call(userDict, finalW)) {
          const yoV = index.strictYoMap.get(tNorm);
          if (yoV) finalW = yoV;
        }
        if (isIgnored(finalW, ignoredWordsSet)) return;
        const rank = Math.log10(candFreq + 1) - dl.cost * wLayoutRankSlope;
        if (!bestLayoutFuzzy || rank > bestLayoutFuzzy.rank) {
          bestLayoutFuzzy = { word: finalW, freq: candFreq, rank };
        }
      };

      const probeLayoutHash = (hash) => {
        if (probedLayoutHashes.has(hash)) return;
        probedLayoutHashes.add(hash);
        if (typeof index.delMap.getInto === 'function') {
          const cnt = index.delMap.getInto(hash, DEL_BUCKET_BUF);
          for (let b = 0; b < cnt; b += 1) evalLayoutFuzzyIdx(DEL_BUCKET_BUF[b]);
          return;
        }
        const bucket = index.delMap.get(hash);
        if (bucket === undefined) return;
        if (typeof bucket === 'number') evalLayoutFuzzyIdx(bucket);
        else for (let b = 0; b < bucket.length; b += 1) evalLayoutFuzzyIdx(bucket[b]);
      };

      const probeLayoutStr = (str) => {
        if (!str) return;
        const idxs = lookupNormIndices(index, str);
        if (idxs) {
          for (let m = 0; m < idxs.length; m += 1) evalLayoutFuzzyIdx(idxs[m]);
        }
        const pLen = str.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : str.length;
        if (pLen >= 1) probeLayoutHash(hashSliceSkip(str, pLen, -1, -1));
      };

      for (let i = 0; i < convNorm.length - 1; i += 1) {
        if (convNorm[i] === convNorm[i + 1]) continue;
        probeLayoutStr(convNorm.slice(0, i) + convNorm[i + 1] + convNorm[i] + convNorm.slice(i + 2));
      }
      const convPLen = convNorm.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : convNorm.length;
      probeLayoutHash(hashSliceSkip(convNorm, convPLen, -1, -1));
      for (let j = 0; j < convPLen; j += 1) {
        if (j > 0 && convNorm[j] === convNorm[j - 1]) continue;
        probeLayoutHash(hashSliceSkip(convNorm, convPLen, j, -1));
      }
      for (let j = 0; j < convNorm.length; j += 1) {
        if (j > 0 && convNorm[j] === convNorm[j - 1]) continue;
        probeLayoutStr(convNorm.slice(0, j) + convNorm.slice(j + 1));
      }

      if (bestLayoutFuzzy) {
        layoutWord = { word: bestLayoutFuzzy.word, freq: bestLayoutFuzzy.freq, reason: 'layout' };
      }
    }

    if (!layoutWord && state.bestPrefixFreq === 0) {
      const layoutPrefixes = collectPrefixMatches(
        index, convNorm, converted, 4,
        { yoMode: state.yoMode, hyphenSupport: state.hyphenSupport, priorityLanguage: state.priorityLang },
        state.context
      );
      layoutPrefixWords = layoutPrefixes.words;
    }

    return { layoutWord, layoutPrefixWords };
  }

  // Этап 2 + Этап 3 + Этап 5 (кандидатные фильтры и защиты) для одного fuzzy-кандидата
  function isKnownValidRuWordForm(state, lowerQuery, normQuery, requiredCases = 0) {
    if (!/^[а-яё]+$/.test(lowerQuery) || !state.context || !state.context.ruMorph) return false;
    const ruMorph = state.context.ruMorph;
    if (typeof analyzeRuNominalWord !== 'function') return false;
    const folded = normQuery || lowerQuery;
    const analyses = analyzeRuNominalWord(lowerQuery, folded, ruMorph);
    if (!Array.isArray(analyses) || analyses.length === 0) return false;
    for (let i = 0; i < analyses.length; i += 1) {
      const a = analyses[i];
      if (!a || (a.pos !== 'noun' && a.pos !== 'adj')) continue;
      if (requiredCases && !(a.caseMask & requiredCases)) continue;
      const lemmas = a.pos === 'noun' ? ruMorph.nounLemmas : ruMorph.adjLemmas;
      if (!lemmas || a.lemmaIdx < 0 || a.lemmaIdx >= lemmas.length) continue;
      const lemma = String(lemmas[a.lemmaIdx] || '').toLowerCase();
      if (!lemma) continue;
      const lemmaNorm = normalizeWithFold(lemma, state.foldCfg);
      const freq = getBestKnownFrequency(state.index, lemma, lemmaNorm, state.yoMode);
      if (freq >= T9_WEIGHTS.FUZZY_VALID_FORM_LEMMA_MIN_FREQ) return true;
    }
    return false;
  }

  function scoreAndPushFuzzyCandidate(state, word, freq, adjCost, edits, langId, kindFlags, targetNormForPhon, personalTieBonus) {
    const w = state.fw;
    const normQuery = state.normQuery;
    const boostVal = state.learningEnabled ? (state.userBoosts[word] || 0) : 0;
    const hasBoost = boostVal > 0;
    const boostTs = hasBoost && state.userBoostTimestamps ? (state.userBoostTimestamps[word] || 0) : 0;
    const effectiveFreq = freq + computeEffectiveBoostScore(boostVal, boostTs, state.nowMs);
    const candNorm = targetNormForPhon || normalizeWithFold(word, state.foldCfg);

    if (state.overrideMode) {
      const isMissingSingleTrailing =
        Boolean(state.opts.isCommittedWord) &&
        candNorm.length === normQuery.length + 1 &&
        candNorm.startsWith(normQuery);
      if (state.overrideTrailingOnly && !isMissingSingleTrailing) return;
      if (state.overrideEnStrict) {
        if (effectiveFreq < w.ovEnMinEffFreq) return;
        if (adjCost > (state.knownFreq > w.ovEnKnownSplit ? w.ovEnCostHighKnown : w.ovEnCostLowKnown)) return;
      } else {
        if (adjCost > w.ovMaxCost) return;
        if (normQuery.length >= 6 && kindFlags !== 'phonetic' && !isMissingSingleTrailing && adjCost > w.ovLongMaxCost) return;
      }
      if (effectiveFreq < state.knownFreq * state.overrideMinRatio) return;
    }

    if (normQuery.length === 3 && edits >= 2 && (adjCost > w.len3E2MaxCost || effectiveFreq < w.len3E2MinFreq)) return;
    if (normQuery.length === 4 && edits >= 2 && !kindFlags && (adjCost > w.len4E2MaxCost || (effectiveFreq < w.len4E2MinFreq && !hasBoost))) return;
    if (edits >= 2 && normQuery.length - word.length >= 2 && kindFlags !== 'collapsed' && effectiveFreq < w.shrink2MinFreq && !hasBoost) return;
    if (word.length <= 2 && normQuery.length > word.length && kindFlags !== 'collapsed') return;

    const ctxMatch = state.ctxLookup ? lookupContextMatch(state.ctxLookup, word, candNorm, state.foldCfg) : null;
    if (state.isMidSentenceCapitalized && !hasBoost && !ctxMatch && (adjCost > w.properMaxCost || effectiveFreq < w.properMinFreq)) return;
    if (
      state.isTitleCaseWord &&
      !hasBoost &&
      !ctxMatch &&
      edits >= 2 &&
      adjCost >= 1.45 &&
      kindFlags !== 'phonetic' &&
      kindFlags !== 'collapsed'
    ) {
      return;
    }

    const costLimit = effectiveFreq >= w.highFreqCostThresh || ctxMatch ? state.thresholds.highFreqMaxCost : state.thresholds.maxCost;
    if (adjCost > costLimit && !hasBoost) return;

    const contextMult = !ctxMatch
      ? 1
      : ctxMatch.tier === 'user_trigram'
        ? FUZZY_W_CTX_MULT_USER_TRI
        : ctxMatch.tier === 'starter_trigram'
          ? FUZZY_W_CTX_MULT_STARTER_TRI
          : ctxMatch.tier === 'corpus_trigram'
            ? FUZZY_W_CTX_MULT_CORPUS_TRI
            : ctxMatch.tier === 'user_bigram'
              ? FUZZY_W_CTX_MULT_USER_BI
              : ctxMatch.tier === 'starter_bigram'
                ? FUZZY_W_CTX_MULT_STARTER_BI
                : FUZZY_W_CTX_MULT_CORPUS_BI;
    const grammarMult = state.prevLower && langId === 'ru'
      ? getRuGrammarCaseMultiplier(state.prev2Lower, state.prevLower, word)
      : 1;
    const sameFirst = normQuery[0] === word[0] || normalizeWithFold(normQuery[0], state.foldCfg) === normalizeWithFold(word[0], state.foldCfg);
    const firstTwoSwap =
      normQuery.length >= 2 &&
      word.length >= 2 &&
      normQuery[0] === normalizeWithFold(word[1], state.foldCfg) &&
      normQuery[1] === normalizeWithFold(word[0], state.foldCfg);
    const isEdgeEdit =
      langId === 'en' &&
      edits === 1 &&
      candNorm.length === normQuery.length &&
      (candNorm.slice(1) === normQuery.slice(1) || candNorm.slice(0, -1) === normQuery.slice(0, -1));

    const cand = {
      score: 0,
      word,
      candNorm,
      langId,
      effectiveFreq,
      adjCost,
      edits,
      ctxMatch,
      grammarMult,
      sameFirst,
      firstTwoSwap,
      isEdgeEdit,
      hasTopicMatch: Boolean(state.topicSet && adjCost <= FUZZY_W_TOPIC_MAX_COST && state.topicSet.has(word)),
      isPhoneticIdentity: Boolean(
        state.queryPhonKey &&
          (edits >= 2 || adjCost >= FUZZY_W_PHON_MIN_COST) &&
          effectiveFreq >= FUZZY_W_PHON_MIN_FREQ &&
          targetNormForPhon &&
          ruPhoneticKey(targetNormForPhon) === state.queryPhonKey
      ),
      isEnApostropheExact: Boolean(
        langId === 'en' &&
          edits === 1 &&
          candNorm.length === normQuery.length + 1 &&
          candNorm.indexOf("'") !== -1 &&
          candNorm.replace("'", '') === normQuery &&
          effectiveFreq >= FUZZY_W_EN_APOS_MIN_FREQ
      ),
      personalTieBonus: Number(personalTieBonus) || 0
    };

    const score = runScorerPipeline(FUZZY_SCORERS, cand, state, state.disabledScorers);
    if (!hasBoost && !ctxMatch && score < state.thresholds.extraMinScore) return;

    const protectSlangOpt =
      state.opts.protectSlang !== undefined ? state.opts.protectSlang !== false : state.settings.protectSlang !== false;
    const isDistantUnseenSubstitution =
      protectSlangOpt &&
      state.aggressiveness !== 'strict' &&
      !hasBoost &&
      !ctxMatch &&
      !isEdgeEdit &&
      edits === 1 &&
      ((candNorm.length === normQuery.length && normQuery.length >= 4 && normQuery.length <= 6 && adjCost >= w.guardDistSameCost && effectiveFreq < w.guardDistSameMaxFreq) ||
        (normQuery.length <= 5 && candNorm.length < normQuery.length && adjCost >= w.guardDistShortCost && effectiveFreq < w.guardDistShortMaxFreq));
    const isAggressiveShrinkToTiny =
      protectSlangOpt &&
      state.aggressiveness !== 'strict' &&
      !hasBoost &&
      !ctxMatch &&
      edits >= 2 &&
      normQuery.length - candNorm.length >= 2 &&
      candNorm.length <= 3 &&
      kindFlags !== 'collapsed' &&
      effectiveFreq < w.guardShrinkTinyMaxFreq;
    const isOverAggressiveShortRewrite =
      protectSlangOpt &&
      state.aggressiveness !== 'strict' &&
      !hasBoost &&
      !ctxMatch &&
      normQuery.length <= 4 &&
      edits >= 2 &&
      (kindFlags === 'phonetic' || adjCost >= w.guardShortRewriteCost) &&
      effectiveFreq < w.guardShortRewriteMaxFreq;

    let effectiveMinFreq = state.thresholds.minFreq;
    let effectiveAutoMinScore = state.thresholds.autoMinScore;
    if (normQuery.length >= 10 && state.aggressiveness !== 'soft') {
      if (normQuery.length >= 12 && edits === 1 && adjCost <= w.long12E1MaxCost) {
        effectiveMinFreq = Math.min(effectiveMinFreq, w.long12E1MinFreq);
        effectiveAutoMinScore = Math.min(effectiveAutoMinScore, w.long12E1MinScore);
      } else if (edits === 1 && adjCost <= w.long10E1MaxCost) {
        effectiveMinFreq = Math.min(effectiveMinFreq, w.long10E1MinFreq);
        effectiveAutoMinScore = Math.min(effectiveAutoMinScore, w.long10E1MinScore);
      } else if (edits >= 2 && normQuery.length >= 12 && adjCost <= w.long12E2MaxCost) {
        effectiveAutoMinScore = Math.min(effectiveAutoMinScore, w.long12E2MinScore);
      }
    }

    const protectedKnownRuWord =
      state.knownFreq > 0 && !hasBoost && !ctxMatch && isKnownValidRuWordForm(state, state.lowerQuery, normQuery);
    const canAutocorrect =
      !protectedKnownRuWord &&
      !isDistantUnseenSubstitution &&
      !isAggressiveShrinkToTiny &&
      !isOverAggressiveShortRewrite &&
      (hasBoost ||
        Boolean(ctxMatch && adjCost <= w.ctxAutoMaxCost && effectiveFreq >= w.ctxAutoMinFreq) ||
        (effectiveFreq >= effectiveMinFreq && score >= effectiveAutoMinScore));

    const unconfirmed = protectSlangOpt && !state.knownFreq && !hasBoost &&
      kindFlags !== 'collapsed' && kindFlags !== 'rollover';
    state.fuzzyCandidates.push({
      word,
      candNorm,
      freq: effectiveFreq,
      contextFreq: effectiveFreq * contextMult * Math.max(1, grammarMult),
      hasBigram: Boolean(ctxMatch),
      score,
      canAutocorrect,
      checkEnShape: unconfirmed && langId === 'en' && !ctxMatch,
      checkRuSuffix: unconfirmed && langId === 'ru' && (!ctxMatch || ctxMatch.tier.startsWith('corpus_')),
      needsRuEvidence: unconfirmed && langId === 'ru' && !ctxMatch,
      edits,
      adjCost
    });
  }

  function scoreFuzzyTargetWord(state, rawWord, targetNorm, freq, langId, sourceKind) {
    if (!state.hyphenSupport && rawWord.indexOf('-') !== -1) return;
    const maxLenEdits = sourceKind === 'phonetic' ? 3 : 2;
    const normQuery = state.normQuery;
    if (Math.abs(targetNorm.length - normQuery.length) > maxLenEdits) return;

    const dl = computeWeightedDamerauLevenshtein(
      normQuery, targetNorm, state.activeMatch, state.keyboardProximity, maxLenEdits, state.personalKeyDiscounts
    );
    if (dl.edits === 0 || dl.edits > maxLenEdits) return;

    const sameFirst = normQuery[0] === targetNorm[0];
    const firstTwoSwap =
      normQuery.length >= 2 && targetNorm.length >= 2 && normQuery[0] === targetNorm[1] && normQuery[1] === targetNorm[0];
    const firstPenalty = sameFirst || firstTwoSwap ? 0 : normQuery.length <= 4 ? state.fw.firstPenShort : state.fw.firstPenLong;
    let adjCost = dl.cost + firstPenalty;
    let effKindFlags = sourceKind || '';
    if (dl.edits === 2 && isOneCharShift2(normQuery, targetNorm)) {
      adjCost = state.fw.rolloverBaseCost + firstPenalty;
      effKindFlags = effKindFlags || 'rollover';
    }

    let word = rawWord;
    if (
      state.strictYoEnabled &&
      normalizeWithFold(word, state.foldCfg) === word &&
      !Object.prototype.hasOwnProperty.call(state.userDict, word)
    ) {
      const yoVariant = state.index.strictYoMap.get(targetNorm);
      if (yoVariant) word = yoVariant;
    }
    if (isIgnored(word, state.ignoredWordsSet) || isIgnored(rawWord, state.ignoredWordsSet)) return;

    const personalTieBonus =
      state.personalKeyDiscounts && dl.edits === 1 && normQuery.length === targetNorm.length
        ? computePersonalAdjacentTieBonus(normQuery, targetNorm, state.activeMatch, state.keyboardProximity, state.personalKeyDiscounts)
        : 0;
    scoreAndPushFuzzyCandidate(state, word, freq, adjCost, dl.edits, langId, effKindFlags, targetNorm, personalTieBonus);
  }

  // Этап 1B: генерация кандидатов-опечаток через SymSpell, хвост длинных слов, фонетику, склейки и словари
  function generateFuzzySymSpellAndPhoneticCandidates(state) {
    const { index, normQuery, activeMatch, foldCfg, userDict, ignoredWordsSet } = state;
    const probedHashes = new Set();

    const evaluateIndex = (idx, sourceKind) => {
      if (state.seenIdx.has(idx)) return;
      state.seenIdx.add(idx);
      const rawWord = index.words[idx];
      const targetNorm = !state.foldEquivalence ? rawWord : index.norms[idx];
      if (!state.foldEquivalence && rawWord !== targetNorm) return;
      scoreFuzzyTargetWord(state, rawWord, targetNorm, index.freqs[idx], getWordLangId(index, idx), sourceKind);
    };

    const probeDelHash = (hash) => {
      if (probedHashes.has(hash)) return;
      probedHashes.add(hash);
      if (typeof index.delMap.getInto === 'function') {
        const cnt = index.delMap.getInto(hash, DEL_BUCKET_BUF);
        for (let b = 0; b < cnt; b += 1) evaluateIndex(DEL_BUCKET_BUF[b], '');
        return;
      }
      const bucket = index.delMap.get(hash);
      if (bucket === undefined) return;
      if (typeof bucket === 'number') evaluateIndex(bucket, '');
      else for (let b = 0; b < bucket.length; b += 1) evaluateIndex(bucket[b], '');
    };

    const probeExactString = (str, collapsedCost) => {
      if (!str) return;
      const matches = lookupNormIndices(index, str);
      if (!matches) return;
      for (let m = 0; m < matches.length; m += 1) {
        const idx = matches[m];
        if (collapsedCost !== undefined) {
          if (state.seenIdx.has(idx)) continue;
          state.seenIdx.add(idx);
          let word = index.words[idx];
          if (state.strictYoEnabled && normalizeWithFold(word, foldCfg) === word && !Object.prototype.hasOwnProperty.call(userDict, word)) {
            const yoV = index.strictYoMap.get(index.norms[idx]);
            if (yoV) word = yoV;
          }
          if (!isIgnored(word, ignoredWordsSet) && (state.hyphenSupport || word.indexOf('-') === -1)) {
            scoreAndPushFuzzyCandidate(state, word, index.freqs[idx], collapsedCost, 1, getWordLangId(index, idx), 'collapsed');
          }
        } else {
          evaluateIndex(idx, '');
        }
      }
    };

    const probeStringAndPrefixHash = (str) => {
      probeExactString(str);
      if (str.length >= 1) {
        const pLen = str.length > SYMSPELL_PREFIX_LEN ? SYMSPELL_PREFIX_LEN : str.length;
        probeDelHash(hashSliceSkip(str, pLen, -1, -1));
      }
    };

    // A) Сжатие залипших букв
    if (/(.)\1{2,}/.test(normQuery)) {
      const wCollapsedCost = T9_WEIGHTS.FUZZY_COLLAPSED_REPEAT_COST;
      const col1 = normQuery.replace(/(.)\1{2,}/g, '$1');
      const col2 = normQuery.replace(/(.)\1{2,}/g, '$1$1');
      if (col1.length >= 2) {
        probeExactString(col1, wCollapsedCost);
        if (col1.length > SYMSPELL_PREFIX_LEN) {
          probeDelHash(hashSliceSkip(col1, SYMSPELL_PREFIX_LEN, -1, -1));
        } else if (col1.length >= 3) {
          for (let j = 0; j < col1.length; j += 1) probeDelHash(hashSliceSkip(col1, col1.length, j, -1));
        }
      }
      if (col2 !== col1 && col2.length >= 3) probeExactString(col2, wCollapsedCost);
    }

    // B) Симметричный SymSpell (d <= 2)
    probeStringAndPrefixHash(normQuery);
    for (let i = 0; i < normQuery.length - 1; i += 1) {
      if (normQuery[i] === normQuery[i + 1]) continue;
      probeExactString(normQuery.slice(0, i) + normQuery[i + 1] + normQuery[i] + normQuery.slice(i + 2));
    }
    if (normQuery.length > SYMSPELL_PREFIX_LEN) {
      for (let j = 0; j < SYMSPELL_PREFIX_LEN; j += 1) {
        if (j > 0 && normQuery[j] === normQuery[j - 1]) continue;
        probeDelHash(hashSliceSkip(normQuery, SYMSPELL_PREFIX_LEN, j, -1));
        for (let k = j + 1; k < SYMSPELL_PREFIX_LEN; k += 1) {
          if (k > j + 1 && normQuery[k] === normQuery[k - 1]) continue;
          probeDelHash(hashSliceSkip(normQuery, SYMSPELL_PREFIX_LEN, j, k));
        }
      }
    }
    for (let j = 0; j < normQuery.length; j += 1) {
      if (j > 0 && normQuery[j] === normQuery[j - 1]) continue;
      probeStringAndPrefixHash(normQuery.slice(0, j) + normQuery.slice(j + 1));
    }
    if (normQuery.length >= 3) {
      const qP = Math.min(normQuery.length, SYMSPELL_PREFIX_LEN + 2);
      for (let j = 0; j < qP; j += 1) {
        if (j > 0 && normQuery[j] === normQuery[j - 1]) continue;
        for (let k = j + 1; k < qP; k += 1) {
          if (k > j + 1 && normQuery[k] === normQuery[k - 1]) continue;
          probeStringAndPrefixHash(normQuery.slice(0, j) + normQuery.slice(j + 1, k) + normQuery.slice(k + 1));
        }
      }
    }

    // B2) Скан хвоста длинных слов (>= 8 букв)
    if (normQuery.length >= 8) {
      const scanLongPrefixRange = (prefixStr, maxSpan) => {
        const range = findPrefixRange(index.norms, index.sortedIndices, prefixStr);
        const span = range.end - range.start;
        if (span <= 0 || span > maxSpan) return;
        for (let p = range.start; p < range.end; p += 1) {
          const idx = index.sortedIndices[p];
          if (getWordLangId(index, idx) !== activeMatch.id) continue;
          if (Math.abs(index.norms[idx].length - normQuery.length) > 2) continue;
          evaluateIndex(idx, '');
        }
      };
      scanLongPrefixRange(normQuery.slice(0, 7), T9_WEIGHTS.FUZZY_LONG_TAIL_SCAN7_MAX_SPAN);
      if (normQuery.length >= 9) {
        scanLongPrefixRange(normQuery.slice(0, 6), T9_WEIGHTS.FUZZY_LONG_TAIL_SCAN6_MAX_SPAN);
      }
      // The fixed SymSpell quota can omit a valid rare long word when the
      // lexicon is rebuilt. Recover a bounded one-vowel prefix error using
      // the existing phonetic-equivalence notion, only after ordinary lookup
      // has found no autocorrectable candidate. Keep the existing scoring.
      if (activeMatch.id === 'ru' && normQuery.length >= 12 &&
          state.knownFreq === 0 && !state.fuzzyCandidates.some(c => c.canAutocorrect)) {
        const vowels = 'аеёиоуыэюя';
        const prefix = normQuery.slice(0, 6);
        let budget = 256;
        for (let j = 0; j < prefix.length && budget > 0; j += 1) {
          if (!vowels.includes(prefix[j])) continue;
          for (const v of vowels) {
            if (v === prefix[j] || budget <= 0) continue;
            const candidatePrefix = prefix.slice(0, j) + v + prefix.slice(j + 1);
            const range = findPrefixRange(index.norms, index.sortedIndices, candidatePrefix);
            const span = range.end - range.start;
            if (span <= 0 || span > T9_WEIGHTS.FUZZY_LONG_TAIL_SCAN6_MAX_SPAN || span > budget) continue;
            budget -= span;
            for (let k = range.start; k < range.end; k += 1) {
              const idx = index.sortedIndices[k];
              if (getWordLangId(index, idx) !== activeMatch.id ||
                  Math.abs(index.norms[idx].length - normQuery.length) > 2 ||
                  ruPhoneticKey(index.norms[idx]) !== state.queryPhonKey) continue;
              evaluateIndex(idx, '');
            }
          }
        }
      }
    }

    // C) Фонетический поиск для RU
    if (activeMatch.id === 'ru' && normQuery.length >= 3 && index.ruPhoneticMap.size > 0) {
      const pk = ruPhoneticKey(normQuery);
      if (pk && pk.length >= 2) {
        const pBucket = index.ruPhoneticMap.get(pk);
        if (typeof pBucket === 'number') evaluateIndex(pBucket, 'phonetic');
        else if (pBucket) for (let b = 0; b < pBucket.length; b += 1) evaluateIndex(pBucket[b], 'phonetic');
      }
    }
  }

  // Этап 1C: разделение слипшихся слов (D + D2) и опечатки в userDict / Session Vocab (E)
  function generateFuzzySplitAndUserCandidates(state) {
    const { index, normQuery, activeMatch, context, foldCfg, ignoredWordsSet } = state;
    const allowShort4Split = state.aggressiveness !== 'soft' && state.knownFreq <= T9_WEIGHTS.FUZZY_SPLIT_SHORT4_MAX_KNOWN && normQuery.length === 4;

    if ((!state.overrideMode && !state.isMidSentenceCapitalized && normQuery.length >= 5) || (!state.isMidSentenceCapitalized && allowShort4Split)) {
      const splitCtx = {
        bigramsByPrev: context.bigramsByPrev,
        starterBigramsByPrev: context.starterBigramsByPrev,
        starterBigramsByNorm: context.starterBigramsByNorm,
        corpusNgrams: context.corpusNgrams,
        corpusBigramsByPrev: context.corpusBigramsByPrev,
        corpusBigramsByNorm: context.corpusBigramsByNorm,
        ruMorph: state.aggressiveness !== 'soft' ? context.ruMorph || null : null,
        allowEnAposSplit: state.aggressiveness !== 'soft',
        ignoredWordsSet,
        hyphenSupport: state.hyphenSupport,
        yoMode: state.yoMode
      };
      const wSplitS4KnownMinPair = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_KNOWN_MIN_PAIR;
      const wSplitS4KnownRatio = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_KNOWN_RATIO;
      const wSplitS4K1F1Min = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_K1_F1_MIN;
      const wSplitS4K1F2Min = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_K1_F2_MIN;
      const wSplitS4K2Min = T9_WEIGHTS.FUZZY_SPLIT_SHORT4_K2_MIN;
      const wSplitSingleTailF1Min = T9_WEIGHTS.FUZZY_SPLIT_SINGLE_TAIL_F1_MIN;
      const wSplitHeadBonus = T9_WEIGHTS.FUZZY_SPLIT_HEAD_BONUS;
      const wSplitPrevCtxBonus = T9_WEIGHTS.FUZZY_SPLIT_PREV_CTX_BONUS;
      const wSplitBaseBonus = T9_WEIGHTS.FUZZY_SPLIT_BASE_BONUS;
      const wSplitPenStrong = T9_WEIGHTS.FUZZY_SPLIT_PENALTY_STRONG;
      const wSplitPenSingleHead = T9_WEIGHTS.FUZZY_SPLIT_PENALTY_SINGLE_HEAD;
      const wSplitPenPlain = T9_WEIGHTS.FUZZY_SPLIT_PENALTY_PLAIN;
      const wSplitCompeteE1Cost = T9_WEIGHTS.FUZZY_SPLIT_COMPETE_E1_MAX_COST;
      const wSplitCompeteE1Freq = T9_WEIGHTS.FUZZY_SPLIT_COMPETE_E1_MIN_FREQ;
      const wSplitCtxMultBg = T9_WEIGHTS.FUZZY_SPLIT_CTX_MULT_BG;
      const wSplitCtxMultPlain = T9_WEIGHTS.FUZZY_SPLIT_CTX_MULT_PLAIN;

      let bestSplit = null;
      for (let k = 1; k <= normQuery.length - 1; k += 1) {
        const rawLeft = normQuery.slice(0, k);
        if (k === 1 && !SINGLE_CHAR_SPLIT_HEADS.has(rawLeft)) continue;
        const rawRight = normQuery.slice(k);
        const isSingleCharTail = rawRight.length === 1;
        if (isSingleCharTail && !SINGLE_CHAR_SPLIT_TAILS.has(rawRight)) continue;
        const pair = resolveSplitPairWords(index, rawLeft, rawRight, activeMatch.id, state.strictYoEnabled, splitCtx, foldCfg);
        if (!pair) continue;
        if (allowShort4Split) {
          if (!pair.bgType && !(k === 1 && pair.morphConfirmed)) continue;
          if (state.knownFreq > 0 && (!pair.bgType || Math.min(pair.f1, pair.f2) < Math.max(wSplitS4KnownMinPair, state.knownFreq * wSplitS4KnownRatio))) continue;
          if (k === 1 ? (pair.f1 < wSplitS4K1F1Min || pair.f2 < wSplitS4K1F2Min) : Math.min(pair.f1, pair.f2) < wSplitS4K2Min) continue;
        }
        if (isSingleCharTail) {
          if (!pair.bgType || pair.f1 < wSplitSingleTailF1Min || (pair.bgType !== 'user' && pair.bgType !== 'starter' && !COMMON_TRAILING_PREP_HEADS.has(pair.w1))) continue;
        }
        const hasStrongSignal = Boolean(pair.bgType || pair.morphConfirmed);
        const isUnbigrammedSingleCharHead = k === 1 && !hasStrongSignal;
        const headBonus = !isUnbigrammedSingleCharHead && COMMON_SPLIT_HEADS.has(pair.w1) ? wSplitHeadBonus : 0;
        const prevCtxBonus = state.prevLower && getBigramMatchType(state.prevLower, pair.w1, normalizeWithFold(pair.w1, foldCfg), context, foldCfg) ? wSplitPrevCtxBonus : 0;
        const splitPenalty = hasStrongSignal ? wSplitPenStrong : isUnbigrammedSingleCharHead ? wSplitPenSingleHead : wSplitPenPlain;
        const splitScore = pair.rankVal + wSplitBaseBonus + headBonus + prevCtxBonus - splitPenalty * FUZZY_W_SCORE_COST_SLOPE;
        if (!bestSplit || splitScore > bestSplit.score) {
          bestSplit = { word: `${pair.w1} ${pair.w2}`, freq: Math.min(pair.f1, pair.f2), hasBigram: hasStrongSignal, score: splitScore, canAutocorrect: true };
        }
      }

      let hasStrongSingleEdit = false;
      if (bestSplit && !bestSplit.hasBigram) {
        for (let f = 0; f < state.fuzzyCandidates.length; f += 1) {
          const fc = state.fuzzyCandidates[f];
          if (fc.canAutocorrect && fc.edits === 1 && fc.adjCost <= wSplitCompeteE1Cost && fc.freq >= wSplitCompeteE1Freq) {
            hasStrongSingleEdit = true;
            break;
          }
        }
      }
      if (bestSplit && !hasStrongSingleEdit) {
        state.fuzzyCandidates.push({
          word: bestSplit.word,
          freq: bestSplit.freq,
          contextFreq: bestSplit.freq * (bestSplit.hasBigram ? wSplitCtxMultBg : wSplitCtxMultPlain),
          hasBigram: bestSplit.hasBigram,
          score: bestSplit.score,
          canAutocorrect: bestSplit.canAutocorrect
        });
      }

      const hasAutocorrectableCandidate = state.fuzzyCandidates.some((fc) => fc.canAutocorrect);
      if (
        !bestSplit &&
        !hasAutocorrectableCandidate &&
        state.knownFreq === 0 &&
        state.aggressiveness !== 'soft' &&
        !state.overrideMode &&
        !state.isMidSentenceCapitalized &&
        !state.isTitleCaseWord &&
        !state.isTechnicalToken &&
        normQuery.length >= 7 &&
        normQuery.length <= 24 &&
        (activeMatch.id === 'ru' || activeMatch.id === 'en')
      ) {
        const triple = findFusedTripleSplit(index, normQuery, activeMatch.id, ignoredWordsSet);
        if (triple) {
          state.fuzzyCandidates.push({
            word: triple.word,
            freq: triple.freq,
            contextFreq: triple.freq * T9_WEIGHTS.FUSED_TRIPLE_CTX_MULT,
            hasBigram: true,
            score: triple.score,
            canAutocorrect: true
          });
        }
      }

      // D2) Spacebar-miss split
      if (
        !bestSplit &&
        state.aggressiveness !== 'soft' &&
        !state.overrideMode &&
        !state.isMidSentenceCapitalized &&
        state.knownFreq === 0 &&
        normQuery.length >= 6 &&
        normQuery.length <= 24 &&
        (activeMatch.id === 'ru' || activeMatch.id === 'en')
      ) {
        const wSmCompeteE1Cost = T9_WEIGHTS.FUZZY_SPACEMISS_COMPETE_E1_COST;
        let hasOneEditWord = false;
        for (let f = 0; f < state.fuzzyCandidates.length; f += 1) {
          const fc = state.fuzzyCandidates[f];
          if (fc.canAutocorrect && fc.edits === 1 && fc.adjCost <= wSmCompeteE1Cost && !Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, fc.word.toLowerCase())) {
            hasOneEditWord = true;
            break;
          }
        }
        if (!hasOneEditWord) {
          const wSmMorphK1F1 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K1_F1_MIN;
          const wSmMorphK1F2 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K1_F2_MIN;
          const wSmMorphK2F1 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K2_F1_MIN;
          const wSmMorphK2F2 = T9_WEIGHTS.FUZZY_SPACEMISS_MORPH_K2_F2_MIN;
          const wSmK1F1 = T9_WEIGHTS.FUZZY_SPACEMISS_K1_F1_MIN;
          const wSmK1F2Strong = T9_WEIGHTS.FUZZY_SPACEMISS_K1_F2_STRONG;
          const wSmK1F2Plain = T9_WEIGHTS.FUZZY_SPACEMISS_K1_F2_PLAIN;
          const wSmK2MinStrong = T9_WEIGHTS.FUZZY_SPACEMISS_K2_MIN_STRONG;
          const wSmK2MinMorph = T9_WEIGHTS.FUZZY_SPACEMISS_K2_MIN_MORPH;
          const wSmK2MinPlain = T9_WEIGHTS.FUZZY_SPACEMISS_K2_MIN_PLAIN;
          const wSmCuratedBonus = T9_WEIGHTS.FUZZY_SPACEMISS_CURATED_BONUS;
          const wSmBaseBonus = T9_WEIGHTS.FUZZY_SPACEMISS_BASE_BONUS;
          const wSmPenalty = T9_WEIGHTS.FUZZY_SPACEMISS_PENALTY;
          const wSmCtxMult = T9_WEIGHTS.FUZZY_SPACEMISS_CTX_MULT;
          const missSet = activeMatch.id === 'ru' ? RU_SPACEBAR_MISS_CHARS : EN_SPACEBAR_MISS_CHARS;
          let bestSpaceMiss = null;
          for (let k = 1; k <= normQuery.length - 3; k += 1) {
            if (!missSet.has(normQuery[k])) continue;
            const rawLeft = normQuery.slice(0, k);
            if (k === 1 && !SINGLE_CHAR_SPLIT_HEADS.has(rawLeft)) continue;
            const rawRight = normQuery.slice(k + 1);
            if (rawRight.length < 2) continue;
            const fusedWithoutMiss = rawLeft + rawRight;
            const isCuratedFused = Object.prototype.hasOwnProperty.call(CURATED_FUSED_SMART_SPLITS, fusedWithoutMiss);
            const pair = resolveSplitPairWords(index, rawLeft, rawRight, activeMatch.id, state.strictYoEnabled, splitCtx, foldCfg);
            const isMorphSpaceMiss = Boolean(
              pair && !pair.bgType && pair.morphConfirmed && activeMatch.id === 'ru' &&
                (k === 1 ? pair.f1 >= wSmMorphK1F1 && pair.f2 >= wSmMorphK1F2 : pair.f1 >= wSmMorphK2F1 && pair.f2 >= wSmMorphK2F2)
            );
            if (!pair || (!pair.bgType && !isCuratedFused && !isMorphSpaceMiss)) continue;
            const minF = Math.min(pair.f1, pair.f2);
            const isStrongBg = pair.bgType === 'user' || pair.bgType === 'starter' || isCuratedFused;
            if (k === 1) {
              if (pair.f1 < wSmK1F1 || pair.f2 < (isStrongBg || isMorphSpaceMiss ? wSmK1F2Strong : wSmK1F2Plain)) continue;
            } else if (minF < (isStrongBg ? wSmK2MinStrong : isMorphSpaceMiss ? wSmK2MinMorph : wSmK2MinPlain)) {
              continue;
            }
            const headBonus = COMMON_SPLIT_HEADS.has(pair.w1) ? wSplitHeadBonus : 0;
            const prevCtxBonus = state.prevLower && getBigramMatchType(state.prevLower, pair.w1, normalizeWithFold(pair.w1, foldCfg), context, foldCfg) ? wSplitPrevCtxBonus : 0;
            const curatedBonus = isCuratedFused ? wSmCuratedBonus : 0;
            const splitScore = pair.rankVal + wSmBaseBonus + headBonus + prevCtxBonus + curatedBonus - wSmPenalty * FUZZY_W_SCORE_COST_SLOPE;
            if (!bestSpaceMiss || splitScore > bestSpaceMiss.score) {
              bestSpaceMiss = {
                word: isCuratedFused ? CURATED_FUSED_SMART_SPLITS[fusedWithoutMiss] : `${pair.w1} ${pair.w2}`,
                freq: minF,
                hasBigram: true,
                score: splitScore,
                canAutocorrect: true
              };
            }
          }
          if (bestSpaceMiss) {
            state.fuzzyCandidates.push({
              word: bestSpaceMiss.word,
              freq: bestSpaceMiss.freq,
              contextFreq: bestSpaceMiss.freq * wSmCtxMult,
              hasBigram: true,
              score: bestSpaceMiss.score,
              canAutocorrect: true
            });
          }
        }
      }
    }

    // E) Опечатки в userDict и Session Vocabulary
    if (!state.overrideMode && state.userDictEntries.length > 0 && state.userDictEntries.length <= 2000) {
      for (let i = 0; i < state.userDictEntries.length; i += 1) {
        const entry = state.userDictEntries[i];
        if (Math.abs(entry.norm.length - normQuery.length) > 1) continue;
        if (activeMatch.singleLangLowerRe.test(entry.norm)) {
          scoreFuzzyTargetWord(state, entry.word, entry.norm, USER_DICT_BASE_WEIGHT, activeMatch.id, '');
        }
      }
    }
    if (!state.overrideMode && state.sessionWordsList.length > 0 && normQuery.length >= 5) {
      const wSessTypoMaxCost = T9_WEIGHTS.FUZZY_SESSION_TYPO_MAX_COST;
      const wSessTypoFreq = T9_WEIGHTS.FUZZY_SESSION_TYPO_FREQ;
      const wSessTypoCtxFreq = T9_WEIGHTS.FUZZY_SESSION_TYPO_CTX_FREQ;
      const wSessTypoBonus = T9_WEIGHTS.FUZZY_SESSION_TYPO_BONUS;
      for (let i = 0; i < state.sessionWordsList.length && i < 24; i += 1) {
        const it = state.sessionWordsList[i];
        const sw = typeof it === 'string' ? it.trim() : (it && it.word ? String(it.word).trim() : '');
        if (!sw || sw.length < 5) continue;
        const swLower = sw.toLowerCase();
        const swNorm = state.foldEquivalence ? normalizeWithFold(swLower, foldCfg) : swLower;
        if (Math.abs(swNorm.length - normQuery.length) > 1 || !activeMatch.singleLangLowerRe.test(swNorm)) continue;
        const dl = computeWeightedDamerauLevenshtein(normQuery, swNorm, activeMatch, state.keyboardProximity, 1, state.personalKeyDiscounts);
        if (dl.edits === 1 && dl.cost <= wSessTypoMaxCost && !isIgnored(swLower, ignoredWordsSet)) {
          state.fuzzyCandidates.push({
            word: sw,
            freq: wSessTypoFreq,
            contextFreq: wSessTypoCtxFreq,
            hasBigram: false,
            edits: 1,
            adjCost: dl.cost,
            score: Math.log10(wSessTypoFreq + 1) + wSessTypoBonus - dl.cost * FUZZY_W_SCORE_COST_SLOPE,
            canAutocorrect: state.aggressiveness !== 'soft'
          });
        }
      }
    }
  }

  // Unknown commands and package names often lose a leading consonant
  // or get rewritten to a much more frequent, unrelated short word.
  function uncertainEnRewrite(state, best) {
    const source = state.normQuery;
    const target = best.candNorm;
    if (!/^[a-z]+$/.test(source) || source.length > 7) return false;
    if (source.length <= 4 && !/[aeiouy]/.test(source)) {
      // A single interior neighbour restoring a vowel in a very common
      // four-letter word is stronger evidence than an edge edit in a CLI.
      const restoresVowel = source.length === 4 && best.edits === 1 && best.adjCost <= 0.35 &&
        best.freq >= T9_WEIGHTS.FUZZY_HIGH_FREQ_COST_THRESHOLD && target.length === source.length &&
        target[0] === source[0] && target.at(-1) === source.at(-1) && /[aeiou]/.test(target);
      return !restoresVowel;
    }
    if (best.edits >= 2 && best.adjCost > 0.80 && !/(.)\1/.test(source)) return true;
    if (source.slice(1) === target && source[0] !== source[1] && /^[^aeiouy]{2}/.test(source)) return true;
    // A plausible stem with an internal consonant between vowels. Be
    // conservative for uncommon targets, particularly with competing edits.
    if (target.length !== source.length || best.edits !== 1 ||
        best.freq >= T9_WEIGHTS.FUZZY_EN_RARE_SUB_FREQ) return false;
    let i = 0;
    while (i < source.length && source[i] === target[i]) i++;
    if (i === 0 || i >= source.length - 1 || source.slice(i + 1) !== target.slice(i + 1) ||
        !/[aeiouy]/.test(source[i - 1]) || !/[aeiouy]/.test(source[i + 1]) ||
        /[aeiouy]/.test(source[i] + target[i])) return false;
    return best.adjCost >= 0.75 || state.fuzzyCandidates.some(other => other.edits === 1 &&
      other.candNorm !== target && best.score - other.score < T9_WEIGHTS.FUZZY_EN_RARE_SUB_GAP);
  }

  function plausibleRuDerivative(state, best) {
    const source = state.normQuery;
    const target = best.candNorm;
    // Productive agent noun in -ер derived from a known stem. A dropped
    // final consonant would turn it into the prepositional form of the base.
    if (source.length >= 6 && source.endsWith('ер') && target.endsWith('е')) {
      const base = target.slice(0, -1);
      if (source.slice(0, -2).replace(/(.)\1/g, '$1') === base.replace(/(.)\1/g, '$1') &&
          getBestKnownFrequency(state.index, base, base, state.yoMode)) return true;
    }
    // A corpus collocation after a preposition can overrule an equally
    // plausible local case reading. Keep personal context authoritative.
    const prep = RU_MORPH_PREPS[state.prevLower];
    if (prep?.primaryCase !== RU_CASE_PRE || source.length < 5 || source.length > 8 ||
        !/[бвгджзйклмнпрстфхцчшщ]е$/.test(source) || !/[аеиоуыэюя]/.test(source.slice(0, -2)) ||
        /(.)\1/.test(source)) return false;
    if (best.edits > 1) {
      // Informal -ка formations often compete with an inflection of the base.
      const base = source.slice(0, -2);
      if (source.endsWith('ке') && target.startsWith(base) &&
          getBestKnownFrequency(state.index, base, base, state.yoMode)) return true;
      return !target.endsWith('е') && !isKnownValidRuWordForm(state, best.word, target, prep.caseMask);
    }
    // Preserve consonant clusters in short stems, but still fix swapped,
    // missing or repeated letters.
    if (!target.endsWith('е') || !/[бвгджзйклмнпрстфхцчшщ]{2}е$/.test(source)) return false;
    const stem = source.slice(0, -2);
    return target === stem + 'е' || (target.length === source.length && target.startsWith(stem));
  }

  // Recover two isolated interior substitutions only when the winner also
  // repairs an unusual consonant cluster. A distant key needs more evidence.
  function confidentRuKeyPair(state, best) {
    const source = state.normQuery;
    const target = best.candNorm;
    if (!state.keyboardProximity || state.isTitleCaseWord || best.edits !== 2 ||
        source.length < 6 || source.length !== target.length || source[0] !== target[0] ||
        source.at(-1) !== target.at(-1) || best.score < T9_WEIGHTS.FUZZY_RU_PAIR_MIN_SCORE ||
        best.freq < T9_WEIGHTS.FUZZY_RU_PAIR_MIN_FREQ || state.bestPrefixFreq ||
        !/[^аеёиоуыэюя]{4}/.test(source) || /[^аеёиоуыэюя]{4}/.test(target)) return false;
    let first = -1, second = -1;
    for (let i = 1; i < source.length - 1; i++) {
      if (source[i] === target[i]) continue;
      if (first < 0) first = i;
      else if (second < 0) second = i;
      else return false;
    }
    if (first < 0 || second <= first + 1) return false;
    const d1 = getKeyDistance(source[first], target[first], state.activeMatch);
    const d2 = getKeyDistance(source[second], target[second], state.activeMatch);
    if (Math.min(d1, d2) > 1.45 ||
        (Math.max(d1, d2) > 2.35 && best.freq < T9_WEIGHTS.FUZZY_RU_PAIR_FAR_MIN_FREQ)) return false;
    for (const other of state.fuzzyCandidates) {
      if (other.candNorm === target) continue;
      if (other.edits === 1 || best.score - other.score < T9_WEIGHTS.FUZZY_RU_PAIR_SCORE_GAP) return false;
    }
    return !isKnownValidRuWordForm(state, state.lowerQuery, source);
  }

  // Check only the winner, after split and prefix competition. Rejecting a
  // weak rewrite must not promote a weaker candidate. 0.80 covers two swaps.
  function uncertainFuzzyRewrite(state, best) {
    if (best.checkEnShape) return uncertainEnRewrite(state, best);
    if (best.checkRuSuffix && plausibleRuDerivative(state, best)) return true;
    if (!best.needsRuEvidence) return false;
    const source = state.normQuery;
    const target = best.candNorm;
    // Unknown short committed words with ambiguous trailing changes may be
    // names, acronyms or technical terms. Do not silently add/drop their last
    // letter without context, known-word evidence or the existing high
    // frequency threshold for missing-last corrections.
    if (state.opts.isCommittedWord && source.length <= 6 && best.edits === 1 &&
        best.freq < T9_WEIGHTS.FUZZY_MISSING_LAST_MIN_FREQ &&
        ((target.length === source.length + 1 && target.startsWith(source)) ||
         (source.length === target.length + 1 && source.startsWith(target)))) return true;
    // A regular oblique form may be absent from the frequency index.
    // Require both a known lemma and a compatible prepositional reading.
    const prep = RU_MORPH_PREPS[state.prevLower];
    if (prep?.caseMask && isKnownValidRuWordForm(state, state.lowerQuery, source, prep.caseMask)) return true;
    if (best.edits < 2 || best.adjCost <= 0.80) return false;
    // Large relative changes and loss of a productive diminutive suffix
    // are risky for names, abbreviations and informal speech.
    if (source.length - target.length >= 2 &&
        source.replace(/(?:чик|ик|шк)(?=(?:а|у|е|и|ом|ой|ам|ах|ами)?$)/, '') === target) return true;
    if (best.edits * 4 < source.length) return false;
    if (/(.)\1\1/u.test(source) || ruPhoneticKey(target) === state.queryPhonKey) return false;
    if (confidentRuKeyPair(state, best)) return false;
    // An intact stem with only the ending mistyped is stronger evidence.
    const stemLength = Math.max(4, Math.ceil(source.length * 2 / 3));
    return target.length <= stemLength || !target.startsWith(source.slice(0, stemLength));
  }

  // Этап 5: выбор победителя автокоррекции (layout vs fuzzy, prefix dominance) и extras
  function finalizeFuzzyAutocorrect(state, layoutWord, layoutPrefixWords) {
    let autocorrect = null;
    const allCandidates = state.fuzzyCandidates;
    let bestFuzzy = allCandidates[0] || null;
    if (bestFuzzy && bestFuzzy.canAutocorrect) {
      const bestPrefixWord = state.opts.bestPrefixWord || '';
      const bestPrefixNorm = bestPrefixWord ? normalizeWithFold(bestPrefixWord, state.foldCfg) : '';
      const isBestPrefixMissingLast = Boolean(
        bestPrefixNorm &&
        bestPrefixNorm.length === state.normQuery.length + 1 &&
        bestPrefixNorm.startsWith(state.normQuery)
      );
      if (isBestPrefixMissingLast) {
        for (let i = 0; i < allCandidates.length; i += 1) {
          const c = allCandidates[i];
          if (c.canAutocorrect && c.edits === 1 && c.candNorm === bestPrefixNorm) {
            bestFuzzy = c;
            break;
          }
        }
      }
    }

    if (layoutWord) {
      const layoutCompareFuzzy = bestFuzzy || allCandidates[0] || null;
      const exactLayoutOverOovTypo = Boolean(
        layoutWord.exact &&
        state.knownFreq === 0 &&
        layoutWord.freq >= T9_WEIGHTS.FUZZY_LAYOUT_EXACT_MIN_FREQ &&
        (!layoutCompareFuzzy || layoutWord.freq >= layoutCompareFuzzy.freq * T9_WEIGHTS.FUZZY_LAYOUT_EXACT_VS_FUZZY_RATIO)
      );
      if (
        layoutWord.missingSoftSign ||
        exactLayoutOverOovTypo ||
        !layoutCompareFuzzy ||
        layoutWord.freq >= layoutCompareFuzzy.freq * T9_WEIGHTS.FUZZY_LAYOUT_VS_FUZZY_RATIO
      ) {
        autocorrect = { word: layoutWord.word, reason: 'layout', freq: layoutWord.freq };
      }
    }

    if (!autocorrect && bestFuzzy && bestFuzzy.canAutocorrect && !uncertainFuzzyRewrite(state, bestFuzzy)) {
      const bfNorm = bestFuzzy.candNorm || normalizeWithFold(bestFuzzy.word, state.foldCfg);
      const bestPrefixNorm =
        state.opts.bestPrefixWord ? normalizeWithFold(state.opts.bestPrefixWord, state.foldCfg) : '';
      const selfIsBestPrefix = Boolean(bestPrefixNorm && bestPrefixNorm === bfNorm);
      const competingPrefixFreq = selfIsBestPrefix ? (Number(state.opts.secondPrefixFreq) || 0) : state.bestPrefixFreq;
      const isMissingSingleLastChar =
        Boolean(state.opts.isCommittedWord) &&
        state.normQuery.length >= 4 &&
        bfNorm.length === state.normQuery.length + 1 &&
        bfNorm.startsWith(state.normQuery) &&
        bestFuzzy.freq >= T9_WEIGHTS.FUZZY_MISSING_LAST_MIN_FREQ;
      let effectiveDomFactor = isMissingSingleLastChar
        ? (bestFuzzy.freq >= T9_WEIGHTS.FUZZY_MISSING_LAST_HIGH_FREQ ? T9_WEIGHTS.FUZZY_MISSING_LAST_DOM_HIGH : T9_WEIGHTS.FUZZY_MISSING_LAST_DOM_MID)
        : state.thresholds.prefixDominanceFactor;
      const isConfidentOovSingleEdit =
        state.knownFreq === 0 && bestFuzzy.edits === 1 && !bestFuzzy.hasBigram;
      if (isConfidentOovSingleEdit) {
        effectiveDomFactor = Math.min(effectiveDomFactor, T9_WEIGHTS.FUZZY_OOV_PREFIX_DOM_FACTOR);
      }
      if (competingPrefixFreq === 0 || state.overrideMode || bestFuzzy.contextFreq >= competingPrefixFreq * effectiveDomFactor) {
        autocorrect = { word: bestFuzzy.word, reason: 'typo', freq: bestFuzzy.freq };
      }
    }

    const extras = [];
    for (let i = 0; i < state.fuzzyCandidates.length && extras.length < DEFAULT_LIMIT; i += 1) {
      if (!extras.includes(state.fuzzyCandidates[i].word)) extras.push(state.fuzzyCandidates[i].word);
    }
    for (let i = 0; i < layoutPrefixWords.length && extras.length < DEFAULT_LIMIT; i += 1) {
      if (!extras.includes(layoutPrefixWords[i])) extras.push(layoutPrefixWords[i]);
    }
    return { autocorrect, extras };
  }

  function findFuzzyAndLayoutCandidates(index, lowerQuery, normQuery, bestPrefixFreq, options, ctx) {
    const state = buildFuzzyContext(index, lowerQuery, normQuery, bestPrefixFreq, options, ctx);
    const earlyRes = runFuzzyEarlyGuardsAndRules(state);
    if (earlyRes) return earlyRes;

    const rwRes = tryFuzzyRealWordContextFix(state);
    if (rwRes) return rwRes;

    if (state.deferredStrictYoWord) {
      return { autocorrect: { word: state.deferredStrictYoWord, reason: 'yo', freq: USER_DICT_BASE_WEIGHT }, extras: [] };
    }

    const overrideEarly = resolveFuzzyOverrideOrEarlyReturn(state);
    if (overrideEarly) return overrideEarly;

    state.activeMatch = state.activeMatchEarly;
    state.anyMatch =
      state.activeMatch ||
      detectQueryLanguage(normQuery, state.reg.languages) ||
      (state.allowLayout ? detectLayoutSourceLanguage(state.rawToken, lowerQuery, state.reg.languages) : null);
    if (!state.anyMatch) return { autocorrect: null, extras: [] };

    const { layoutWord, layoutPrefixWords } = findFuzzyLayoutCandidate(state);
    // Имена собственные/бренды в TitleCase и технические идентификаторы не
    // переписываем эвристической опечаткой; точная смена раскладки остаётся.
    // Кириллические заглавные неизвестные слова (например «Првиет») по-прежнему
    // исправляются, если это не известное имя/бренд.
    const protectTitleCase = state.isTitleCaseWord && (state.knownFreq > 0 || /^[A-Z]/.test(state.rawToken));
    if (state.isTechnicalToken || protectTitleCase) {
      return finalizeFuzzyAutocorrect(state, layoutWord, layoutPrefixWords);
    }

    if (state.allowTypos && Boolean(state.activeMatch) && normQuery.length <= MAX_DP_LEN) {
      state.queryPhonKey = state.activeMatch.id === 'ru' && normQuery.length >= 3 ? ruPhoneticKey(normQuery) : '';
      state.ctxLookup = state.prevLower
        ? buildQueryContextLookup(state.prev2Lower, state.prevLower, state.context, state.foldCfg, state.activeLangSet)
        : null;
      state.fw = {
        ovEnMinEffFreq: T9_WEIGHTS.FUZZY_OVERRIDE_EN_MIN_EFF_FREQ,
        ovEnKnownSplit: T9_WEIGHTS.FUZZY_OVERRIDE_EN_KNOWN_SPLIT,
        ovEnCostHighKnown: T9_WEIGHTS.FUZZY_OVERRIDE_EN_COST_HIGH_KNOWN,
        ovEnCostLowKnown: T9_WEIGHTS.FUZZY_OVERRIDE_EN_COST_LOW_KNOWN,
        ovMaxCost: T9_WEIGHTS.FUZZY_OVERRIDE_MAX_COST,
        ovLongMaxCost: T9_WEIGHTS.FUZZY_OVERRIDE_LONG_MAX_COST,
        len3E2MaxCost: T9_WEIGHTS.FUZZY_LEN3_EDITS2_MAX_COST,
        len3E2MinFreq: T9_WEIGHTS.FUZZY_LEN3_EDITS2_MIN_FREQ,
        len4E2MaxCost: T9_WEIGHTS.FUZZY_LEN4_EDITS2_MAX_COST,
        len4E2MinFreq: T9_WEIGHTS.FUZZY_LEN4_EDITS2_MIN_FREQ,
        shrink2MinFreq: T9_WEIGHTS.FUZZY_SHRINK2_MIN_FREQ,
        properMaxCost: T9_WEIGHTS.FUZZY_PROPER_MAX_COST,
        properMinFreq: T9_WEIGHTS.FUZZY_PROPER_MIN_FREQ,
        highFreqCostThresh: T9_WEIGHTS.FUZZY_HIGH_FREQ_COST_THRESHOLD,
        guardDistSameCost: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SAME_COST,
        guardDistSameMaxFreq: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SAME_MAX_FREQ,
        guardDistShortCost: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SHORT_COST,
        guardDistShortMaxFreq: T9_WEIGHTS.FUZZY_GUARD_DISTANT_SHORT_MAX_FREQ,
        guardShrinkTinyMaxFreq: T9_WEIGHTS.FUZZY_GUARD_SHRINK_TINY_MAX_FREQ,
        guardShortRewriteCost: T9_WEIGHTS.FUZZY_GUARD_SHORT_REWRITE_COST,
        guardShortRewriteMaxFreq: T9_WEIGHTS.FUZZY_GUARD_SHORT_REWRITE_MAX_FREQ,
        long12E1MaxCost: T9_WEIGHTS.FUZZY_LONG12_E1_MAX_COST,
        long12E1MinFreq: T9_WEIGHTS.FUZZY_LONG12_E1_MIN_FREQ,
        long12E1MinScore: T9_WEIGHTS.FUZZY_LONG12_E1_MIN_SCORE,
        long10E1MaxCost: T9_WEIGHTS.FUZZY_LONG10_E1_MAX_COST,
        long10E1MinFreq: T9_WEIGHTS.FUZZY_LONG10_E1_MIN_FREQ,
        long10E1MinScore: T9_WEIGHTS.FUZZY_LONG10_E1_MIN_SCORE,
        long12E2MaxCost: T9_WEIGHTS.FUZZY_LONG12_E2_MAX_COST,
        long12E2MinScore: T9_WEIGHTS.FUZZY_LONG12_E2_MIN_SCORE,
        ctxAutoMaxCost: T9_WEIGHTS.FUZZY_CTX_AUTO_MAX_COST,
        ctxAutoMinFreq: T9_WEIGHTS.FUZZY_CTX_AUTO_MIN_FREQ,
        firstPenShort: T9_WEIGHTS.FUZZY_FIRST_PENALTY_SHORT,
        firstPenLong: T9_WEIGHTS.FUZZY_FIRST_PENALTY_LONG,
        rolloverBaseCost: T9_WEIGHTS.FUZZY_ROLLOVER_BASE_COST
      };

      generateFuzzySymSpellAndPhoneticCandidates(state);
      generateFuzzySplitAndUserCandidates(state);
      state.fuzzyCandidates.sort((a, b) => b.score - a.score || b.freq - a.freq);
    }

    return finalizeFuzzyAutocorrect(state, layoutWord, layoutPrefixWords);
  }
  function isAutocorrectSuppressed(lowerQuery, candidateWord, context) {
    if (!lowerQuery || !context) return false;
    const settings = context.settings || {};
    if (settings.adaptiveAutocorrect === false) return false;
    const suppressedWords = context.suppressedAutocorrectWords;
    if (suppressedWords && suppressedWords.size > 0 && suppressedWords.has(lowerQuery)) {
      return true;
    }
    if (candidateWord) {
      const suppressedPairs = context.suppressedAutocorrectPairs;
      if (
        suppressedPairs &&
        suppressedPairs.size > 0 &&
        suppressedPairs.has(`${lowerQuery}\t${String(candidateWord).toLowerCase()}`)
      ) {
        return true;
      }
    }
    return false;
  }

  const EXACT_BROKEN_SPACE_JOINS = Object.freeze({
    'в\tпоследствии': 'впоследствии',
    'в\tкратце': 'вкратце',
    'в\tпопыхах': 'впопыхах',
    'в\tпритык': 'впритык',
    'в\tдребезги': 'вдребезги',
    'в\tпросак': 'впросак',
    'на\tбекрень': 'набекрень',
    'на\tвскидку': 'навскидку',
    'на\tотмашь': 'наотмашь',
    'по\tнапрасну': 'понапрасну',
    'с\tпозаранку': 'спозаранку',
    'в\tтихаря': 'втихаря'
  });

  function tryJoinBrokenSpaceWords(index, prev2Word, prevWord, lowerQuery, normQuery, opts, context, foldCfg) {
    if (!prevWord || !lowerQuery) {
      return null;
    }
    const settings = context.settings || {};
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const aggressiveness = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const ignoredWordsSet = context.ignoredWordsSet;

    const exactJoinKey = `${prevWord}\t${lowerQuery}`;
    if (
      aggressiveness !== 'soft' &&
      Object.prototype.hasOwnProperty.call(EXACT_BROKEN_SPACE_JOINS, exactJoinKey)
    ) {
      const targetJoin = EXACT_BROKEN_SPACE_JOINS[exactJoinKey];
      if (
        !isIgnored(prevWord, ignoredWordsSet) &&
        !isIgnored(lowerQuery, ignoredWordsSet) &&
        !isIgnored(targetJoin, ignoredWordsSet) &&
        !isAutocorrectSuppressed(lowerQuery, null, context) &&
        !isAutocorrectSuppressed(`${prevWord} ${lowerQuery}`, targetJoin, context) &&
        !isInUserDict(lowerQuery, normQuery, yoMode, context)
      ) {
        return targetJoin;
      }
      return null;
    }

    if (prevWord.length < 2 || lowerQuery.length < 2 || prevWord.length + lowerQuery.length < 5) {
      return null;
    }
    if (isIgnored(prevWord, ignoredWordsSet) || isIgnored(lowerQuery, ignoredWordsSet)) {
      return null;
    }
    if (
      !((/^[а-яё]+$/.test(prevWord) && /^[а-яё]+$/.test(lowerQuery)) ||
        (/^[a-z]+$/.test(prevWord) && /^[a-z]+$/.test(lowerQuery)))
    ) {
      return null;
    }
    if (
      isAutocorrectSuppressed(lowerQuery, null, context) ||
      isAutocorrectSuppressed(`${prevWord} ${lowerQuery}`, null, context)
    ) {
      return null;
    }

    const userDictObj = context.userDict || {};
    const joinedLower = prevWord + lowerQuery;
    const joinedNorm = normalizeWithFold(joinedLower, foldCfg);
    const joinedIndices = lookupNormIndices(index, joinedNorm);
    if (!joinedIndices || joinedIndices.length === 0) return null;

    const joinedIdx = joinedIndices[0];
    let joinedWord = index.words[joinedIdx];
    const fJoined = index.freqs[joinedIdx];
    if (
      yoMode === 'force' &&
      opts.autoYo !== false &&
      normalizeWithFold(joinedWord, foldCfg) === joinedWord &&
      !Object.prototype.hasOwnProperty.call(userDictObj, joinedWord) &&
      index.strictYoMap.has(joinedNorm)
    ) {
      joinedWord = index.strictYoMap.get(joinedNorm);
    }
    if (
      isIgnored(joinedWord, ignoredWordsSet) ||
      isAutocorrectSuppressed(`${prevWord} ${lowerQuery}`, joinedWord, context)
    ) {
      return null;
    }

    const prevNorm = normalizeWithFold(prevWord, foldCfg);
    const prevHalfSlang = isProtectedSlangWord(prevWord, prevNorm, opts, context);
    const currHalfSlang = isProtectedSlangWord(lowerQuery, normQuery, opts, context);
    if (currHalfSlang) {
      return null;
    }
    const fPrev = getBestKnownFrequency(index, prevWord, prevNorm, yoMode);
    const fCurr = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
    const minHalfFreq = Math.min(fPrev, fCurr);
    const inUserPrev = isInUserDict(prevWord, prevNorm, yoMode, context);
    const inUserCurr = isInUserDict(lowerQuery, normQuery, yoMode, context);
    if (inUserPrev || inUserCurr) return null;

    const existingPairCtx = getContextMatchInfo(
      prev2Word,
      prevWord,
      lowerQuery,
      normQuery,
      context,
      foldCfg,
      index.activeLangSet
    );
    if (existingPairCtx) return null;

    // Уровень 1a: одна из половин вообще не является словарным словом ("ком пьютер" -> "компьютер", "com puter" -> "computer")
    if (minHalfFreq === 0 && fJoined >= T9_WEIGHTS.JOIN_OOV_HALF_MIN_FREQ) {
      return joinedWord;
    }

    // Уровень 1b: одна из половин крайне редкая, а склеенное слово очень частотное
    if (
      minHalfFreq <= T9_WEIGHTS.JOIN_RARE_HALF_MAX_FREQ &&
      fJoined >= T9_WEIGHTS.JOIN_RARE_HALF_MIN_JOINED &&
      fJoined >= minHalfFreq * T9_WEIGHTS.JOIN_RARE_HALF_RATIO
    ) {
      return joinedWord;
    }

    // Уровень 2 (RU, normal/strict): обе половины есть в словаре, но морфологически несовместимы
    // ("про грамма" -> "программа", "про верить" -> "проверить", "до говор" -> "договор", "при вет" -> "привет")
    if (
      aggressiveness !== 'soft' &&
      joinedLower.length >= 6 &&
      prevWord.length >= 2 &&
      lowerQuery.length >= 3 &&
      /^[а-яё]+$/.test(prevWord) &&
      /^[а-яё]+$/.test(lowerQuery) &&
      context.ruMorph &&
      typeof inferRuTargetSlot === 'function' &&
      typeof scoreRuSlotAgreement === 'function'
    ) {
      const isFuncOrPronCurr =
        Boolean(RU_MORPH_DETERMINERS[lowerQuery] || RU_MORPH_DETERMINERS[normQuery]) ||
        RU_NON_NOMINAL_FUNC_WORDS.has(lowerQuery) ||
        RU_NON_NOMINAL_FUNC_WORDS.has(normQuery) ||
        RU_PERSONAL_OBLIQUE_PRONOUNS.has(lowerQuery) ||
        RU_PERSONAL_OBLIQUE_PRONOUNS.has(normQuery);
      if (!isFuncOrPronCurr) {
        const prevSlot = inferRuTargetSlot(prev2Word, prevWord, context.ruMorph);
        if (prevSlot && prevSlot.strength === 'strong' && (prevSlot.source === 'prep' || prevSlot.prevIsAdj)) {
          const agree = scoreRuSlotAgreement(lowerQuery, prevSlot, context.ruMorph);
          if (agree < T9_WEIGHTS.JOIN_MORPH_INCOMPAT_MAX_AGREE) {
            const isVerbBlockedByPrep =
              prevSlot.blocksVerb &&
              (Boolean(lookupRuVerb(normQuery, context.ruMorph)) ||
                (normQuery.length >= 5 && RU_UNAMBIGUOUS_VERB_TAIL_RE.test(normQuery)));
            const wJoinMorphMin = T9_WEIGHTS.JOIN_MORPH_MIN_JOINED_FREQ;
            const okMerge = isVerbBlockedByPrep
              ? fJoined >= wJoinMorphMin && fJoined >= minHalfFreq * T9_WEIGHTS.JOIN_MORPH_VERB_RATIO
              : fJoined >= wJoinMorphMin &&
                minHalfFreq <= T9_WEIGHTS.JOIN_MORPH_NOUN_MAX_HALF_FREQ &&
                fJoined >= minHalfFreq * T9_WEIGHTS.JOIN_MORPH_NOUN_RATIO;
            if (okMerge) {
              return joinedWord;
            }
          }
        }
      }
    }
    return null;
  }

  const LOOKBACK_EN_AN_ACRONYM_SKIP = new Set([
    'html', 'http', 'https', 'sql', 'faq', 'mba', 'fbi', 'sms', 'mp3', 'mp4', 'url', 'ssh',
    'sso', 'llm', 'nlp', 'rpg', 'rfc', 'sdk', 'svg', 'xml', 'x-ray', 'xray', 'hr', 'pr', 'ml', 'ai', 'os', 'ip', 'id'
  ]);
  const LOOKBACK_EN_I_FOLLOW = new Set([
    'am', 'have', 'had', 'was', 'will', 'would', 'can', 'could', 'should', 'must', 'do', 'did',
    "don't", "didn't", "won't", "can't", "couldn't", "wouldn't", "shouldn't",
    'think', 'know', 'want', 'need', 'like', 'love', 'hope', 'guess', 'believe', 'agree',
    'see', 'feel', 'mean', 'got', 'went', 'sent', 'wrote', 'made', 'took', 'saw', 'tried',
    'just', 'also', 'really', 'still', 'never', 'always', 'actually', 'usually'
  ]);
  const LOOKBACK_EN_I_CODE_PREV2 = new Set([
    'for', 'let', 'var', 'const', 'int', 'index', 'item', 'part', 'section', 'chapter',
    'type', 'phase', 'stage', 'level', 'tier', 'model', 'class', 'version', 'roman', 'step', 'case'
  ]);
  const LOOKBACK_EN_IM_FOLLOW = new Set([
    'not', 'going', 'sorry', 'sure', 'fine', 'good', 'ok', 'okay', 'ready', 'here', 'back',
    'trying', 'working', 'looking', 'waiting', 'thinking', 'glad', 'happy', 'afraid', 'pretty',
    'very', 'so', 'really', 'just', 'still', 'already', 'on', 'in', 'at', 'a', 'the', 'about', 'done', 'free'
  ]);
  const LOOKBACK_EN_IVE_FOLLOW = new Set([
    'been', 'had', 'got', 'gotten', 'seen', 'done', 'made', 'sent', 'tried', 'heard', 'found',
    'never', 'always', 'already', 'just', 'also', 'worked', 'checked', 'updated', 'fixed'
  ]);
  const LOOKBACK_EN_ILL_FOLLOW = new Set([
    'be', 'go', 'do', 'get', 'see', 'send', 'check', 'try', 'take', 'make', 'let', 'give',
    'call', 'write', 'come', 'have', 'keep', 'put', 'ask', 'tell', 'show', 'look', 'work',
    'wait', 'find', 'bring', 'start', 'finish', 'update', 'fix', 'buy', 'pay', 'book', 'reply', 'join'
  ]);
  const LOOKBACK_EN_ILL_BLOCK_PREV2 = new Set([
    'feel', 'felt', 'feeling', 'look', 'looked', 'looking', 'get', 'got', 'getting', 'fall', 'fell',
    'become', 'became', 'very', 'quite', 'seriously', 'mentally', 'terminally', 'critically',
    'really', 'still', 'too', 'so', 'was', 'were', 'is', 'are', 'am', 'been', 'being', 'chronically'
  ]);
  // Adjectives and adverbs can start a possessive phrase ("its very best").
  const LOOKBACK_EN_ITS_FOLLOW = new Set(['a', 'an', 'been']);
  const LOOKBACK_EN_ITS_BLOCK_PREV2 = new Set([
    'in', 'on', 'at', 'by', 'for', 'with', 'of', 'to', 'from', 'into', 'about', 'under', 'over',
    'through', 'beyond', 'despite', 'without', 'within', 'around', 'among', 'between'
  ]);
  const LOOKBACK_EN_WERE_FOLLOW = new Set([
    'going', 'trying', 'working', 'looking', 'waiting', 'planning', 'getting', 'having', 'doing',
    'making', 'running', 'using', 'ready', 'here', 'back', 'done', 'fine', 'good', 'sorry',
    'glad', 'happy', 'not', 'still', 'already', 'just', 'almost'
  ]);
  const LOOKBACK_EN_WERE_OK_PREV2 = new Set([
    '', 'and', 'but', 'so', 'because', 'if', 'while', 'when', 'since', 'that', 'though',
    'although', 'now', 'today', 'tomorrow', 'actually', 'honestly', 'basically', 'luckily', 'fortunately'
  ]);
  const LOOKBACK_EN_WELL_FOLLOW = new Set([
    'be', 'see', 'go', 'do', 'get', 'have', 'make', 'take', 'send', 'check', 'try', 'talk',
    'meet', 'let', 'know', 'find', 'give', 'keep', 'work', 'start', 'finish', 'fix', 'figure', 'handle', 'need'
  ]);
  const LOOKBACK_EN_WELL_OK_PREV2 = new Set([
    '', 'and', 'but', 'so', 'then', 'now', 'tomorrow', 'soon', 'later', 'maybe', 'hopefully', 'otherwise'
  ]);
  const LOOKBACK_EN_A_LABEL_PREV2 = new Set([
    'plan', 'option', 'part', 'step', 'grade', 'type', 'class', 'group', 'section', 'version',
    'level', 'tier', 'letter', 'point', 'side', 'team', 'column', 'row', 'appendix', 'table',
    'figure', 'list', 'set', 'item', 'block', 'case', 'vitamin', 'model', 'series', 'phase', 'stage'
  ]);
  const LOOKBACK_RU_VSE_TO_VSYO_FOLLOW = new Set([
    'равно', 'ещё', 'еще', 'время', 'больше', 'меньше', 'отлично', 'понятно', 'готово',
    'верно', 'нормально', 'супер', 'ок', 'окей', 'просто', 'сложно', 'ясно',
    'получилось', 'работает', 'прошло', 'прекрасно', 'успешно', 'норм', 'остальное'
  ]);
  const LOOKBACK_RU_EXACT_JOINS = Object.freeze({
    'ни\tкто': 'никто',
    'ни\tчто': 'ничто',
    'ни\tгде': 'нигде',
    'ни\tкуда': 'никуда',
    'ни\tкогда': 'никогда',
    'ни\tсколько': 'нисколько',
    'ни\tчей': 'ничей',
    'все\tтаки': 'всё-таки',
    'всё\tтаки': 'всё-таки',
    'кто\tто': 'кто-то',
    'где\tто': 'где-то',
    'куда\tто': 'куда-то',
    'когда\tто': 'когда-то',
    'почему\tто': 'почему-то',
    'зачем\tто': 'зачем-то',
    'какой\tто': 'какой-то',
    'какая\tто': 'какая-то',
    'какое\tто': 'какое-то',
    'какие\tто': 'какие-то',
    'как\tто': 'как-то'
  });
  const LOOKBACK_RU_CHTO_TO_SAFE_PREV2 = new Set([
    'там', 'тут', 'здесь', 'есть', 'было', 'случилось', 'произошло', 'нужно', 'надо',
    'сказал', 'сказала', 'говорит', 'написал', 'написала', 'сделать', 'купить', 'найти', 'увидел', 'вижу'
  ]);
  const LOOKBACK_RU_NICHEGO_FOLLOW = new Set([
    'страшного', 'нового', 'особенного', 'хорошего', 'плохого', 'личного', 'лишнего', 'подобного'
  ]);
  const LOOKBACK_RU_NECHEGO_FOLLOW = new Set([
    'делать', 'сказать', 'бояться', 'терять', 'ждать', 'скрывать', 'стыдиться', 'переживать', 'волноваться'
  ]);
  const LOOKBACK_EN_TO_RU_SHORT_LAYOUT = Object.freeze({
    b: 'и',
    d: 'в',
    c: 'с',
    r: 'к',
    e: 'у',
    j: 'о',
    z: 'я',
    yf: 'на',
    yt: 'не',
    gj: 'по',
    pf: 'за',
    yj: 'но',
    jn: 'от',
    lj: 'до',
    bp: 'из',
    bv: 'им',
    jy: 'он',
    ns: 'ты',
    ds: 'вы',
    nj: 'то',
    lf: 'да',
    ye: 'ну'
  });
  const LOOKBACK_RU_LABEL_PREV2 = new Set([
    'пункт', 'вариант', 'витамин', 'план', 'класс', 'группа', 'тип', 'раздел', 'уровень',
    'диск', 'разъём', 'разъем', 'порт', 'размер', 'буква', 'буквы', 'серия', 'модель',
    'блок', 'зона', 'этаж', 'корпус', 'подъезд', 'ряд', 'линия', 'формат', 'режим',
    'категория', 'категории', 'зоны', 'класса', 'типа', 'пункта', 'витамина', 'диска'
  ]);

  function tryRetroactivePrevWordFix(index, prev2Word, prevWord, lowerQuery, normQuery, rawQuery, opts, context, foldCfg) {
    if (!prevWord || !lowerQuery || !index) return null;
    const settings = (context && context.settings) || {};
    const aggressiveness = (opts && opts.aggressiveness) || settings.autocorrectAggressiveness || 'normal';
    if (aggressiveness === 'soft') return null;

    const yoMode = (opts && opts.yoMode) || settings.yoMode || 'force';
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    const ignoredWordsSet = context && context.ignoredWordsSet;
    const prevLower = String(prevWord).trim().toLowerCase();
    const prev2Lower = prev2Word ? String(prev2Word).trim().toLowerCase() : '';
    if (!prevLower || isIgnored(prevLower, ignoredWordsSet) || isIgnored(lowerQuery, ignoredWordsSet)) {
      return null;
    }

    const prevNorm = normalizeWithFold(prevLower, foldCfg);
    if (isInUserDict(prevLower, prevNorm, yoMode, context)) return null;
    if (isAutocorrectSuppressed(prevLower, null, context)) return null;
    if (isAutocorrectSuppressed(`${prevLower} ${lowerQuery}`, null, context)) return null;

    const sessionWords = opts && Array.isArray(opts.sessionWords) ? opts.sessionWords : [];
    if (sessionWords.length > 0) {
      for (let i = 0; i < sessionWords.length && i < 24; i += 1) {
        const it = sessionWords[i];
        const sw = typeof it === 'string' ? it.trim().toLowerCase() : (it && it.word ? String(it.word).trim().toLowerCase() : '');
        if (sw && (sw === prevLower || normalizeWithFold(sw, foldCfg) === prevNorm)) return null;
      }
    }

    const activeLangSet = index.activeLangSet;
    const allowEn = !activeLangSet || activeLangSet.has('en');
    const allowRu = !activeLangSet || activeLangSet.has('ru');
    const pairKey = `${prevLower}\t${lowerQuery}`;

    function mkPrevOnly(prevRepl) {
      if (!prevRepl || prevRepl === prevLower) return null;
      if (isIgnored(prevRepl.toLowerCase(), ignoredWordsSet)) return null;
      const combined = `${prevRepl} ${lowerQuery}`;
      if (isAutocorrectSuppressed(`${prevLower} ${lowerQuery}`, combined, context)) return null;
      return {
        autocorrect: combined,
        prevReplacement: prevRepl,
        replacePrevWord: true,
        reason: 'lookback'
      };
    }

    function mkJoined(targetWord) {
      if (!targetWord) return null;
      let clean = yoMode === 'off' ? normalizeWithFold(targetWord, foldCfg) : targetWord;
      if (!hyphenSupport && clean.indexOf('-') !== -1) return null;
      if (isIgnored(clean.toLowerCase(), ignoredWordsSet)) return null;
      if (isAutocorrectSuppressed(`${prevLower} ${lowerQuery}`, clean, context)) return null;
      return {
        autocorrect: clean,
        prevReplacement: null,
        replacePrevWord: true,
        reason: 'lookback'
      };
    }

    const allowTyposOpt = !opts || opts.allowTypos !== false;
    const allowLayoutOpt = !opts || opts.allowLayout !== false;
    const layoutDirOpt = (opts && opts.layoutDirection) || settings.layoutDirection || 'both';
    const rawPrevTok = opts && opts.rawPrevWord ? String(opts.rawPrevWord).trim() : prevLower;
    const rawPrev2Tok = opts && opts.rawPrev2Word ? String(opts.rawPrev2Word).trim() : prev2Lower;
    const rawCurrTok = rawQuery ? String(rawQuery).trim() : lowerQuery;

    // 1. EN retroactive rules (a/an, i -> I, contextual contractions)
    if (allowTyposOpt && allowEn && /^[a-z']+$/.test(prevLower) && /^[a-z']+$/.test(lowerQuery)) {
      if (prevLower === 'a' || prevLower === 'an') {
        const rawCurr = rawQuery ? String(rawQuery).trim() : '';
        const isCurrUpperAcronym =
          Boolean(rawCurr) &&
          (isProtectedUppercaseToken(rawCurr) || LOOKBACK_EN_AN_ACRONYM_SKIP.has(lowerQuery));
        const isLetterLabel = prevLower === 'a' && LOOKBACK_EN_A_LABEL_PREV2.has(prev2Lower);
        const isNonNominalCurr =
          EN_NON_NOUN_AFTER_DET.has(lowerQuery) || EN_DETERMINERS.has(lowerQuery);
        if (!isCurrUpperAcronym && !isLetterLabel && !isNonNominalCurr && lowerQuery.length >= 2) {
          const currFreq = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
          if (currFreq >= T9_WEIGHTS.LOOKBACK_EN_ART_MIN_FREQ) {
            const vowelSound = startsWithEnVowelSound(lowerQuery);
            if (prevLower === 'a' && vowelSound) {
              return mkPrevOnly('an');
            }
            if (prevLower === 'an' && !vowelSound) {
              return mkPrevOnly('a');
            }
          }
        }
      }

      if (
        prevLower === 'i' &&
        rawPrevTok === 'i' &&
        LOOKBACK_EN_I_FOLLOW.has(lowerQuery) &&
        !LOOKBACK_EN_I_CODE_PREV2.has(prev2Lower)
      ) {
        return mkPrevOnly('I');
      }
      if (prevLower === 'im' && LOOKBACK_EN_IM_FOLLOW.has(lowerQuery)) {
        return mkPrevOnly("I'm");
      }
      if (prevLower === 'ive' && LOOKBACK_EN_IVE_FOLLOW.has(lowerQuery)) {
        return mkPrevOnly("I've");
      }
      if (prevLower === 'ill' && LOOKBACK_EN_ILL_FOLLOW.has(lowerQuery) && !LOOKBACK_EN_ILL_BLOCK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("I'll");
      }
      if (prevLower === 'its' && LOOKBACK_EN_ITS_FOLLOW.has(lowerQuery) && !LOOKBACK_EN_ITS_BLOCK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("it's");
      }
      if (prevLower === 'were' && LOOKBACK_EN_WERE_FOLLOW.has(lowerQuery) && LOOKBACK_EN_WERE_OK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("we're");
      }
      if (prevLower === 'well' && LOOKBACK_EN_WELL_FOLLOW.has(lowerQuery) && LOOKBACK_EN_WELL_OK_PREV2.has(prev2Lower)) {
        return mkPrevOnly("we'll");
      }
    }

    // 2. RU retroactive rules (все -> всё, раздельные ни кто / где то / не чего)
    if (allowTyposOpt && allowRu && /^[а-яё-]+$/.test(prevLower) && /^[а-яё-]+$/.test(lowerQuery)) {
      const userDictObj = (context && context.userDict) || {};
      if (
        prevLower === 'все' &&
        yoMode === 'force' &&
        (!opts || opts.autoYo !== false) &&
        !Object.prototype.hasOwnProperty.call(userDictObj, 'все') &&
        LOOKBACK_RU_VSE_TO_VSYO_FOLLOW.has(lowerQuery)
      ) {
        return mkPrevOnly('всё');
      }

      if (Object.prototype.hasOwnProperty.call(LOOKBACK_RU_EXACT_JOINS, pairKey)) {
        return mkJoined(LOOKBACK_RU_EXACT_JOINS[pairKey]);
      }

      if (prevLower === 'что' && lowerQuery === 'то' && LOOKBACK_RU_CHTO_TO_SAFE_PREV2.has(prev2Lower)) {
        return mkJoined('что-то');
      }

      if (prev2Lower === 'не' && prevLower === 'чего') {
        if (LOOKBACK_RU_NICHEGO_FOLLOW.has(lowerQuery)) {
          // Сливаем prev2 + prev — оставим для безопасной пары "не чего" напрямую:
          return null;
        }
      }
      if (prevLower === 'нечего' && LOOKBACK_RU_NICHEGO_FOLLOW.has(lowerQuery)) {
        return mkPrevOnly('ничего');
      }
      if (prevLower === 'ничего' && LOOKBACK_RU_NECHEGO_FOLLOW.has(lowerQuery) && !prev2Lower) {
        return mkPrevOnly('нечего');
      }
    }

    // 2b. Lookback-автосмена раскладки на коротких 1–2-буквенных словах (0 FP)
    // Примеры: "отчёт yf завтра" -> "на", "я yt знаю" -> "не", "d доме" -> "в", "PostgreSQL b ClickHouse" -> "и"
    if (
      allowLayoutOpt &&
      allowRu &&
      layoutDirOpt !== 'ru_to_en' &&
      rawPrevTok === prevLower &&
      Object.prototype.hasOwnProperty.call(LOOKBACK_EN_TO_RU_SHORT_LAYOUT, prevLower)
    ) {
      const ruMapped = LOOKBACK_EN_TO_RU_SHORT_LAYOUT[prevLower];
      const isSingleChar = prevLower.length === 1;
      const isRuLabelPrev2 = isSingleChar && Boolean(prev2Lower) && LOOKBACK_RU_LABEL_PREV2.has(prev2Lower);
      const isEnLabelPrev2 = isSingleChar && Boolean(prev2Lower) && LOOKBACK_EN_A_LABEL_PREV2.has(prev2Lower);
      const currIsRu =
        /^[а-яё-]+$/.test(lowerQuery) &&
        getBestKnownFrequency(index, lowerQuery, normQuery, yoMode) >=
          (isSingleChar && !prev2Lower ? T9_WEIGHTS.LOOKBACK_RU_LAYOUT_MIN_FREQ_BOS : T9_WEIGHTS.LOOKBACK_RU_LAYOUT_MIN_FREQ);
      const prev2IsRu = Boolean(prev2Lower) && /^[а-яё-]+$/.test(prev2Lower);

      if (currIsRu && !isRuLabelPrev2 && !isEnLabelPrev2) {
        return mkPrevOnly(ruMapped);
      }

      // Смешанное RU+EN тех.-окружение: "PostgreSQL b ClickHouse" -> "PostgreSQL и ClickHouse"
      if (
        prevLower === 'b' &&
        prev2Lower &&
        !isRuLabelPrev2 &&
        !isEnLabelPrev2 &&
        /^[a-z][a-z0-9._-]{2,}$/i.test(prev2Lower) &&
        /^[a-z][a-z0-9._-]{2,}$/i.test(lowerQuery)
      ) {
        const wTechProperMaxFreq = T9_WEIGHTS.LOOKBACK_TECH_PROPER_MAX_FREQ;
        const isProperTech = (rawT, lowT) =>
          Boolean(rawT) &&
          rawT !== lowT &&
          lowT.length >= 3 &&
          (/[a-z][A-Z]/.test(rawT) || getBestKnownFrequency(index, lowT, lowT, yoMode) < wTechProperMaxFreq);
        const topicArr = opts && Array.isArray(opts.topicWords) ? opts.topicWords : [];
        let hasCyrContext = false;
        for (let t = 0; t < topicArr.length && t < 16; t += 1) {
          if (/[а-яё]/i.test(String(topicArr[t] || ''))) {
            hasCyrContext = true;
            break;
          }
        }
        if (
          (isProperTech(rawPrev2Tok, prev2Lower) && isProperTech(rawCurrTok, lowerQuery)) ||
          (hasCyrContext && rawPrev2Tok !== prev2Lower && rawCurrTok !== lowerQuery)
        ) {
          return mkPrevOnly(ruMapped);
        }
      }
    }

    // 3. Безопасная 1-edit real-word коррекция редкого prevWord по сильному правому starter/user биграмму ("кок дела" -> "как дела", "сит пор" -> "сих пор")
    if (allowTyposOpt && prevNorm.length >= 3 && prevNorm.length <= 10) {
      const prevLang = detectQueryLanguage(prevNorm, index.activeLangs);
      const currLang = detectQueryLanguage(normQuery, index.activeLangs);
      if (prevLang && currLang && prevLang.id === currLang.id) {
        const prevFreq = getBestKnownFrequency(index, prevLower, prevNorm, yoMode);
        if (prevFreq > 0 && prevFreq <= T9_WEIGHTS.LOOKBACK_REALWORD_MAX_PREV_FREQ) {
          const alreadyAttestedRight = Boolean(
            getContextMatchInfo(prev2Lower, prevLower, lowerQuery, normQuery, context, foldCfg, activeLangSet)
          );
          const alreadyAttestedLeft = Boolean(
            prev2Lower && getContextMatchInfo('', prev2Lower, prevLower, prevNorm, context, foldCfg, activeLangSet)
          );
          if (!alreadyAttestedRight && !alreadyAttestedLeft) {
            const wLbRwMaxCost = T9_WEIGHTS.LOOKBACK_REALWORD_MAX_COST;
            const wLbRwMinCandFreq = Math.max(
              prevFreq * T9_WEIGHTS.LOOKBACK_REALWORD_MIN_RATIO,
              T9_WEIGHTS.LOOKBACK_REALWORD_MIN_CAND_FREQ
            );
            const cands = [];
            const seen = new Set();
            const checkBucket = (mapObj, isUser) => {
              if (!mapObj || mapObj.size === 0) return;
              for (const [k, list] of mapObj.entries()) {
                if (!k || k === prevLower || Math.abs(k.length - prevNorm.length) > 1 || seen.has(k)) continue;
                const kNorm = normalizeWithFold(k, foldCfg);
                if (kNorm === prevNorm) continue;
                let hasCurr = false;
                for (let j = 0; j < list.length; j += 1) {
                  const it = list[j];
                  const w = typeof it === 'string' ? it : it && (it.next || it.word);
                  if (!w) continue;
                  if (w === lowerQuery || normalizeWithFold(w, foldCfg) === normQuery) {
                    if (!isUser || (Number(it.count) || 1) >= 2) {
                      hasCurr = true;
                      break;
                    }
                  }
                }
                if (!hasCurr) continue;
                seen.add(k);
                const dl = computeWeightedDamerauLevenshtein(
                  prevNorm,
                  kNorm,
                  prevLang,
                  opts && opts.keyboardProximity !== false,
                  1,
                  null
                );
                if (dl.edits !== 1 || dl.cost > wLbRwMaxCost) continue;
                const candFreq = getBestKnownFrequency(index, k, kNorm, yoMode);
                if (candFreq >= wLbRwMinCandFreq) {
                  cands.push({ word: k, freq: candFreq, cost: dl.cost });
                }
              }
            };
            checkBucket(context && context.starterBigramsByPrev, false);
            checkBucket(context && context.bigramsByPrev, true);
            if (cands.length === 1) {
              return mkPrevOnly(cands[0].word);
            }
          }
        }
      }
    }

    return null;
  }

  function resolveMidWordFix(index, lowerQuery, opts, context) {
    if (!opts || typeof opts.fullWord !== 'string') return null;
    const rawFull = opts.fullWord.trim();
    if (!rawFull) return null;
    const fullLower = rawFull.toLowerCase();
    if (!fullLower || fullLower === lowerQuery) return null;

    const settings = (context && context.settings) || {};
    const allowTypos = opts.allowTypos !== false;
    const allowLayout = opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    if (!allowTypos && !allowLayout && yoMode !== 'force') return null;

    const fullRes = queryAutocorrectOnly(
      index,
      rawFull,
      {
        ...opts,
        fullWord: '',
        allowTypos,
        allowLayout,
        yoMode
      },
      context
    );
    if (
      fullRes &&
      fullRes.autocorrect &&
      !fullRes.replacePrevWord &&
      fullRes.autocorrect.toLowerCase() !== fullLower
    ) {
      return {
        fullWordFix: fullRes.autocorrect,
        fullWordFixReason: fullRes.autocorrectReason || 'typo'
      };
    }
    return null;
  }

  function shouldSkipFuzzyQueryFastPath(index, lowerQuery, normQuery, trimmedRaw, prevWord, prev2Word, opts, context, cfg) {
    if (cfg.skipUppercase) return true;
    const userDictObj = context.userDict || {};
    const inUserFast = isInUserDict(lowerQuery, normQuery, cfg.yoMode, context);
    const knownFreqFast = getBestKnownFrequency(index, lowerQuery, normQuery, cfg.yoMode);
    const needsStrictYoFast =
      cfg.yoMode === 'force' &&
      cfg.allowAutocorrect &&
      opts.autoYo !== false &&
      normQuery === lowerQuery &&
      !Object.prototype.hasOwnProperty.call(userDictObj, lowerQuery) &&
      index.strictYoMap.has(normQuery);
    const needsDoubleCapsFast = cfg.allowTypos && isAccidentalDoubleCaps(trimmedRaw);
    const needsContextualTsyaFast =
      cfg.allowTypos && Boolean(prevWord) && (lowerQuery.endsWith('ться') || lowerQuery.endsWith('тся'));
    const needsContextualPrepFast =
      cfg.allowTypos &&
      cfg.aggressiveness !== 'soft' &&
      Boolean(prevWord) &&
      !inUserFast &&
      (Boolean(getRuPrepositionalCaseCandidate(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery)) ||
        (typeof canTriggerRuMorphCaseAutocorrectFast === 'function' &&
          canTriggerRuMorphCaseAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery, context.ruMorph)));
    return (
      (inUserFast || knownFreqFast > T9_WEIGHTS.QUERY_FAST_SKIP_KNOWN_FREQ) &&
      !needsStrictYoFast &&
      !needsDoubleCapsFast &&
      !needsContextualTsyaFast &&
      !needsContextualPrepFast &&
      !cfg.needsEnContextualFastQuery
    );
  }

  function mergeQueryCandidateLists(index, lowerQuery, normQuery, prevWord, prev2Word, topicWords, limit, prefixRes, fuzzyPrefixRes, autocorrectIn, extrasIn, shorthandWords, cfg, context, foldCfg) {
    const ignoredWordsSet = context.ignoredWordsSet;
    const merged = [];
    const added = new Set();
    let autocorrect = autocorrectIn;
    let extras = extrasIn;

    if (shorthandWords.length > 0) {
      const dismissalBucket =
        context.dismissalsByPrefix && context.dismissalsByPrefix.size > 0
          ? context.dismissalsByPrefix.get(normQuery) || null
          : null;
      const primaryShorthand = [];
      const demotedShorthand = [];
      const wShorthandDemoteMultMax = T9_WEIGHTS.QUERY_SHORTHAND_DEMOTE_MULT_MAX;
      for (let i = 0; i < shorthandWords.length; i += 1) {
        const sw = shorthandWords[i];
        const dRec = dismissalBucket ? dismissalBucket.get(sw) : null;
        if (dRec && (Number(dRec.count) || 0) >= 2 && computeDismissalMultiplier(dRec, cfg.effectiveNowMs) < wShorthandDemoteMultMax) {
          demotedShorthand.push(sw);
        } else {
          primaryShorthand.push(sw);
        }
      }
      for (let i = 0; i < primaryShorthand.length && merged.length < limit; i += 1) {
        const sw = primaryShorthand[i];
        if (!added.has(sw) && !isIgnored(sw, ignoredWordsSet)) { merged.push(sw); added.add(sw); }
      }
      for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
        const w = prefixRes.words[i];
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) { merged.push(w); added.add(w); }
      }
      for (let i = 0; i < demotedShorthand.length && merged.length < limit; i += 1) {
        const sw = demotedShorthand[i];
        if (!added.has(sw) && !isIgnored(sw, ignoredWordsSet)) { merged.push(sw); added.add(sw); }
      }
      return { merged, added, autocorrect };
    }

    const isPrefixOnlyAutocorrect =
      Boolean(autocorrect) &&
      autocorrect.reason !== 'layout' &&
      normalizeWithFold(autocorrect.word, foldCfg).startsWith(normQuery);

    const deferredDynamicPhrases = [];
    if (prevWord && (!autocorrect || autocorrect.reason !== 'layout')) {
      const phraseCuratedFlags = [];
      const phraseHits = collectPhraseCompletions(
        prev2Word, prevWord, lowerQuery, normQuery, prefixRes.words,
        {
          yoMode: cfg.yoMode,
          hyphenSupport: cfg.hyphenSupport,
          semanticCtxVec: prefixRes.semanticCtxVec,
          semanticLangId: prefixRes.semanticLangId,
          topicWords,
          _outCuratedFlags: phraseCuratedFlags
        },
        context, foldCfg, index.activeLangSet
      );
      if (autocorrect && !isPrefixOnlyAutocorrect && !added.has(autocorrect.word) && !isIgnored(autocorrect.word, ignoredWordsSet)) {
        merged.push(autocorrect.word);
        added.add(autocorrect.word);
      }
      let hasCuratedPhrase = false;
      if (phraseHits.length > 0) {
        for (let i = 0; i < phraseHits.length; i += 1) {
          if (phraseCuratedFlags[i] !== false) {
            hasCuratedPhrase = true;
            if (merged.length < limit && !added.has(phraseHits[i]) && !isIgnored(phraseHits[i], ignoredWordsSet)) {
              merged.push(phraseHits[i]);
              added.add(phraseHits[i]);
            }
          } else {
            deferredDynamicPhrases.push(phraseHits[i]);
          }
        }
        if (hasCuratedPhrase && isPrefixOnlyAutocorrect) {
          extras = [autocorrect.word, ...extras];
          autocorrect = null;
        }
      }
      if (!hasCuratedPhrase && isPrefixOnlyAutocorrect && prefixRes.words.length > 0 && prefixRes.words[0] !== autocorrect.word) {
        extras = [autocorrect.word, ...extras];
        autocorrect = null;
      }
    } else if (isPrefixOnlyAutocorrect && prefixRes.words.length > 0 && prefixRes.words[0] !== autocorrect.word) {
      extras = [autocorrect.word, ...extras];
      autocorrect = null;
    }

    if (autocorrect && !added.has(autocorrect.word) && !isIgnored(autocorrect.word, ignoredWordsSet)) {
      merged.push(autocorrect.word);
      added.add(autocorrect.word);
    }

    const pushDeferred = () => {
      for (let d = 0; d < deferredDynamicPhrases.length && merged.length < limit; d += 1) {
        const dp = deferredDynamicPhrases[d];
        if (!added.has(dp) && !isIgnored(dp, ignoredWordsSet)) { merged.push(dp); added.add(dp); }
      }
    };

    if (fuzzyPrefixRes && fuzzyPrefixRes.entries.length > 0) {
      const combinedEntries = [];
      for (let i = 0; i < prefixRes.words.length; i += 1) {
        combinedEntries.push({ word: prefixRes.words[i], score: Array.isArray(prefixRes.scores) ? prefixRes.scores[i] : 0 });
      }
      for (let i = 0; i < fuzzyPrefixRes.entries.length; i += 1) combinedEntries.push(fuzzyPrefixRes.entries[i]);
      combinedEntries.sort((a, b) => b.score - a.score);
      for (let i = 0; i < combinedEntries.length && merged.length < limit; i += 1) {
        const w = combinedEntries[i].word;
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
          merged.push(w);
          added.add(w);
          if (i === 0 && deferredDynamicPhrases.length > 0) pushDeferred();
        }
      }
    } else {
      for (let i = 0; i < prefixRes.words.length && merged.length < limit; i += 1) {
        const w = prefixRes.words[i];
        if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) {
          merged.push(w);
          added.add(w);
          if (i === 0 && deferredDynamicPhrases.length > 0) pushDeferred();
        }
      }
    }
    pushDeferred();

    for (let i = 0; i < extras.length && merged.length < limit; i += 1) {
      const w = extras[i];
      if (!added.has(w) && !isIgnored(w, ignoredWordsSet)) { merged.push(w); added.add(w); }
    }
    return { merged, added, autocorrect };
  }

  function maybeAppendQueryTranslit(index, lowerQuery, normQuery, trimmedRaw, merged, added, limit, prefixRes, autocorrect, opts, settings, context, cfg) {
    const allowTranslit =
      opts.translitSuggestions !== undefined ? opts.translitSuggestions !== false : settings.translitSuggestions !== false;
    const ignoreUppercaseOptForTranslit =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;

    if (
      !allowTranslit ||
      (autocorrect && autocorrect.reason === 'layout') ||
      !index.activeLangSet ||
      !index.activeLangSet.has('ru') ||
      lowerQuery.length < 3 ||
      lowerQuery.length > 28 ||
      !/^[a-z]+(?:-[a-z]+)?$/.test(lowerQuery) ||
      (ignoreUppercaseOptForTranslit && isProtectedUppercaseToken(trimmedRaw))
    ) {
      return null;
    }

    let enExactFreq = 0;
    const enIndices = lookupNormIndices(index, normQuery);
    if (enIndices) {
      for (let i = 0; i < enIndices.length; i += 1) {
        const idx = enIndices[i];
        if (getWordLangId(index, idx) === 'en' && index.freqs[idx] > enExactFreq) enExactFreq = index.freqs[idx];
      }
    }
    const skipForCommonEn =
      enExactFreq >= T9_WEIGHTS.QUERY_TRANSLIT_SKIP_EN_FREQ ||
      (lowerQuery.length === 3 && enExactFreq >= T9_WEIGHTS.QUERY_TRANSLIT_SKIP_EN3_FREQ) ||
      (lowerQuery.length <= 4 && prefixRes.bestFreq >= T9_WEIGHTS.QUERY_TRANSLIT_SKIP_PREFIX_FREQ);
    if (skipForCommonEn) return null;

    const tr = transliterateWordToRu(
      index, lowerQuery, { yoMode: cfg.yoMode, hyphenSupport: cfg.hyphenSupport, protectSlang: opts.protectSlang, fallbackToRules: false }, context
    );
    if (!tr || !tr.word || isIgnored(tr.word, context.ignoredWordsSet) || added.has(tr.word)) return null;

    const minRuFreq =
      lowerQuery.length === 3
        ? T9_WEIGHTS.QUERY_TRANSLIT_MIN_RU_LEN3
        : lowerQuery.length === 4
          ? T9_WEIGHTS.QUERY_TRANSLIT_MIN_RU_LEN4
          : T9_WEIGHTS.QUERY_TRANSLIT_MIN_RU_LONG;
    if (!(tr.freq >= minRuFreq && tr.freq >= enExactFreq * T9_WEIGHTS.QUERY_TRANSLIT_RU_EN_RATIO)) return null;

    const translitWord = tr.word;
    const putEarly =
      prefixRes.words.length === 0 ||
      (enExactFreq < T9_WEIGHTS.QUERY_TRANSLIT_EARLY_EN_MAX && prefixRes.bestFreq < T9_WEIGHTS.QUERY_TRANSLIT_EARLY_PREFIX_MAX);
    if (putEarly) {
      const insertAt = autocorrect && merged.length > 0 ? 1 : 0;
      merged.splice(insertAt, 0, translitWord);
      added.add(translitWord);
      if (merged.length > limit) merged.length = limit;
    } else if (merged.length < limit) {
      merged.push(translitWord);
      added.add(translitWord);
    } else if (enExactFreq === 0 && merged.length > 0) {
      added.delete(merged[merged.length - 1]);
      merged[merged.length - 1] = translitWord;
      added.add(translitWord);
    }
    return translitWord;
  }

  function querySuggestions(index, rawPrefix, requestedLimit, options, ctx) {
    const startedAt = performance.now();
    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const ignoredWordsSet = context.ignoredWordsSet;
    const queryCache = context.queryCache;

    const limit = Math.min(Math.max(Number(requestedLimit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const trimmedRaw = String(rawPrefix || '').trim();
    const lowerQuery = trimmedRaw.toLowerCase();

    if (!lowerQuery || isIgnored(lowerQuery, ignoredWordsSet)) {
      return {
        ok: true,
        suggestions: [],
        autocorrect: null,
        autocorrectReason: null,
        tookMs: performance.now() - startedAt,
        totalWords: index.totalWords
      };
    }

    const prevWord = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const prev2Word = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const cacheKeyWord = getCacheKeyWord(trimmedRaw, lowerQuery);
    const effectiveNowMs = Number.isFinite(context.nowMs)
      ? context.nowMs
      : (Number.isFinite(opts.nowMs) ? opts.nowMs : undefined);
    const hasDisabledScorers = Boolean(normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers));
    const canCache = Boolean(queryCache && index.symSpellReady && !hasDisabledScorers);
    const cacheKey = canCache
      ? buildCacheKey('q', cacheKeyWord, prevWord, limit, opts, settings, index, context.personalKeyVersion, effectiveNowMs)
      : '';

    if (canCache) {
      const hit = queryCache.get(cacheKey);
      if (hit) {
        const midFix = resolveMidWordFix(index, lowerQuery, opts, context);
        return {
          ok: true,
          suggestions: hit.suggestions.slice(),
          suggestionSources: Array.isArray(hit.suggestionSources) ? hit.suggestionSources.slice() : [],
          autocorrect: hit.autocorrect,
          autocorrectReason: hit.autocorrectReason,
          translitWord: hit.translitWord || null,
          ...(hit.composePhrase ? { composePhrase: hit.composePhrase, composeWord2: hit.composeWord2 } : {}),
          ...(midFix || {}),
          cached: true,
          tookMs: performance.now() - startedAt,
          totalWords: index.totalWords
        };
      }
    }

    const allowAutocorrect = opts.allowAutocorrect !== false;
    const allowTypos = allowAutocorrect && opts.allowTypos !== false;
    const allowLayout = allowAutocorrect && opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const minAutoLen = Math.min(Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2), 5);
    const hyphenSupport = opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLanguage = opts.priorityLanguage || settings.priorityLanguage || 'auto';
    const layoutDirection = opts.layoutDirection || settings.layoutDirection || 'both';
    const aggressiveness = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const keyboardProximity = opts.keyboardProximity !== undefined ? opts.keyboardProximity !== false : settings.keyboardProximity !== false;
    const normQuery = normalizeWithFold(lowerQuery, foldCfg);
    const ignoreUppercaseOpt = opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;
    const skipUppercase = isMixedCaseToken(trimmedRaw) || (ignoreUppercaseOpt && isProtectedUppercaseToken(trimmedRaw));
    const shorthandWords =
      !skipUppercase && lowerQuery.length >= 2 && lowerQuery.length <= 12
        ? getShorthandSuggestions(lowerQuery, { yoMode, hyphenSupport }, context, index.activeLangSet)
        : [];
    const isShorthandKey = shorthandWords.length > 0;

    const prefixRes = collectPrefixMatches(
      index, normQuery, lowerQuery, limit,
      {
        yoMode, hyphenSupport, priorityLanguage, prevWord, prev2Word,
        prev3Word: opts.prev3Word, prev4Word: opts.prev4Word, leftContext: opts.leftContext,
        prevPunct: opts.prevPunct, prevClauseWord: opts.prevClauseWord, isBOS: Boolean(opts.isBOS),
        sessionWords: opts.sessionWords, topicWords, semanticRerank: opts.semanticRerank,
        neuralRerank: opts.neuralRerank, siteHost: opts.siteHost, siteStyleAdaptation: opts.siteStyleAdaptation,
        ghostCompose: opts.ghostCompose, nowMs: opts.nowMs, disabledScorers: opts.disabledScorers
      },
      context
    );

    let autocorrect = null;
    let extras = [];
    const needsEnContextualFastQuery =
      allowTypos &&
      aggressiveness !== 'soft' &&
      typeof canTriggerEnContextualAutocorrectFast === 'function' &&
      canTriggerEnContextualAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery);
    const cfg = {
      allowAutocorrect, allowTypos, yoMode, hyphenSupport, aggressiveness,
      skipUppercase, needsEnContextualFastQuery, effectiveNowMs
    };

    if (!isShorthandKey && (allowTypos || allowLayout || yoMode === 'force') && (normQuery.length >= minAutoLen || needsEnContextualFastQuery)) {
      if (!shouldSkipFuzzyQueryFastPath(index, lowerQuery, normQuery, trimmedRaw, prevWord, prev2Word, opts, context, cfg)) {
        const fuzzyRes = findFuzzyAndLayoutCandidates(
          index, lowerQuery, normQuery, prefixRes.bestFreq,
          {
            rawWord: trimmedRaw, allowTypos, allowLayout,
            autoYo: allowAutocorrect && opts.autoYo !== false, yoMode,
            minAutocorrectLength: needsEnContextualFastQuery ? Math.min(minAutoLen, normQuery.length) : minAutoLen,
            aggressiveness, keyboardProximity, adaptiveAutocorrect: opts.adaptiveAutocorrect,
            hyphenSupport, ignoreUppercase: opts.ignoreUppercase, priorityLanguage, layoutDirection,
            prevWord, prev2Word, prev3Word: opts.prev3Word, prevPunct: opts.prevPunct, isBOS: Boolean(opts.isBOS),
            sessionWords: opts.sessionWords, topicWords, bestPrefixWord: prefixRes.bestWord,
            secondPrefixFreq: prefixRes.secondFreq, nowMs: opts.nowMs, disabledScorers: opts.disabledScorers
          },
          context
        );
        autocorrect = fuzzyRes.autocorrect;
        if (autocorrect && isAutocorrectSuppressed(lowerQuery, autocorrect.word, context)) autocorrect = null;
        if (autocorrect && autocorrect.reason === 'typo' && prevWord && tryJoinBrokenSpaceWords(index, prev2Word, prevWord, lowerQuery, normQuery, opts, context, foldCfg)) {
          autocorrect = null;
        }
        extras = fuzzyRes.extras;
      }
    }

    let fuzzyPrefixRes = null;
    if (
      !isShorthandKey && !skipUppercase && opts.allowTypos !== false &&
      (!autocorrect || autocorrect.reason !== 'layout') &&
      normQuery.length >= T9_WEIGHTS.FUZZY_PREFIX_MIN_LEN &&
      normQuery.length <= T9_WEIGHTS.FUZZY_PREFIX_MAX_LEN &&
      (prefixRes.words.length < 2 || prefixRes.bestFreq < T9_WEIGHTS.QUERY_FUZZY_PREFIX_BEST_FREQ_MAX) &&
      !isProtectedSlangWord(lowerQuery, normQuery, opts, context) &&
      !isInUserDict(lowerQuery, normQuery, yoMode, context) &&
      getBestKnownFrequency(index, lowerQuery, normQuery, yoMode) < T9_WEIGHTS.QUERY_FUZZY_PREFIX_KNOWN_FREQ_MAX
    ) {
      fuzzyPrefixRes = collectFuzzyPrefixMatches(
        index, normQuery, lowerQuery, limit,
        { yoMode, hyphenSupport, priorityLanguage, prevWord, prev2Word, topicWords, semanticRerank: opts.semanticRerank, nowMs: opts.nowMs },
        context
      );
    }

    const mergedOut = mergeQueryCandidateLists(
      index, lowerQuery, normQuery, prevWord, prev2Word, topicWords, limit,
      prefixRes, fuzzyPrefixRes, autocorrect, extras, shorthandWords, cfg, context, foldCfg
    );
    const merged = mergedOut.merged;
    const added = mergedOut.added;
    autocorrect = mergedOut.autocorrect;

    const autocorrectWord = autocorrect ? autocorrect.word : null;
    const autocorrectReason = autocorrect ? autocorrect.reason : null;
    const translitWord = maybeAppendQueryTranslit(
      index, lowerQuery, normQuery, trimmedRaw, merged, added, limit, prefixRes, autocorrect, opts, settings, context, cfg
    );

    const prefixSourceByWord = new Map();
    if (Array.isArray(prefixRes.sources)) {
      for (let i = 0; i < prefixRes.words.length; i += 1) {
        if (prefixRes.sources[i]) prefixSourceByWord.set(prefixRes.words[i], prefixRes.sources[i]);
      }
    }
    const suggestionSources = merged.map((w) => {
      if (prefixSourceByWord.has(w)) return prefixSourceByWord.get(w);
      if (autocorrect && w === autocorrect.word && autocorrect.reason === 'context') return 'morph';
      return '';
    });

    let composePhrase = '';
    let composeWord2 = '';
    if (
      opts.ghostCompose &&
      !autocorrect &&
      !isShorthandKey &&
      merged.length > 0 &&
      merged[0].indexOf(' ') === -1 &&
      lowerQuery.length >= 2 &&
      prefixRes.neuralMeta &&
      context.neuralLm &&
      typeof computeNeuralGhostCompose === 'function'
    ) {
      const compose = computeNeuralGhostCompose(
        context.neuralLm,
        prefixRes.neuralMeta.ctxIds,
        merged[0],
        { isPrefixMatch: true, prefixLen: lowerQuery.length, margin: prefixRes.neuralMeta.margin },
        prefixRes.neuralMeta.topicWords,
        prefixRes.neuralMeta.langId,
        prefixRes.neuralMeta.langId === 'ru' ? context.ruMorph : null,
        { prevWord, hyphenSupport },
        context
      );
      if (compose && compose.phrase) {
        composePhrase = compose.phrase;
        composeWord2 = compose.word2;
      }
    }

    if (canCache) {
      queryCache.set(cacheKey, {
        suggestions: merged.slice(),
        suggestionSources: suggestionSources.slice(),
        autocorrect: autocorrectWord,
        autocorrectReason,
        translitWord,
        ...(composePhrase ? { composePhrase, composeWord2 } : {})
      });
    }

    const midFix = resolveMidWordFix(index, lowerQuery, opts, context);
    return {
      ok: true,
      suggestions: merged,
      suggestionSources,
      autocorrect: autocorrectWord,
      autocorrectReason,
      translitWord,
      ...(composePhrase ? { composePhrase, composeWord2 } : {}),
      ...(midFix || {}),
      cached: false,
      tookMs: performance.now() - startedAt,
      totalWords: index.totalWords
    };
  }

  function queryAutocorrectOnly(index, rawWord, options, ctx) {
    const startedAt = performance.now();
    const opts = options || {};
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const settings = context.settings || {};
    const ignoredWordsSet = context.ignoredWordsSet;
    const queryCache = context.queryCache;

    const trimmedRaw = String(rawWord || '').trim();
    const lowerQuery = trimmedRaw.toLowerCase();
    const allowTypos = opts.allowTypos !== false;
    const allowLayout = opts.allowLayout !== false;
    const yoMode = opts.yoMode || settings.yoMode || 'force';
    const minAutoLen = Math.min(
      Math.max(Number(opts.minAutocorrectLength) || settings.minAutocorrectLength || 3, 2),
      5
    );
    const prevWord = opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const rawPrevWord = opts.prevWord ? String(opts.prevWord).trim() : '';
    const prev2Word = opts.prev2Word ? String(opts.prev2Word).trim().toLowerCase() : '';
    const topicWords = Array.isArray(opts.topicWords) ? opts.topicWords : [];
    const cacheKeyWord = getCacheKeyWord(trimmedRaw, lowerQuery);
    const effectiveNowMs = Number.isFinite(context.nowMs)
      ? context.nowMs
      : (Number.isFinite(opts.nowMs) ? opts.nowMs : undefined);
    const hasDisabledScorers = Boolean(normalizeDisabledScorers(opts.disabledScorers || context.disabledScorers));
    const canCache = Boolean(queryCache && index.symSpellReady && !hasDisabledScorers);
    const cacheKey = canCache
      ? buildCacheKey('a', cacheKeyWord, prevWord, 1, opts, settings, index, context.personalKeyVersion, effectiveNowMs)
      : '';

    if (canCache) {
      const hit = queryCache.get(cacheKey);
      if (hit) {
        return {
          ok: true,
          autocorrect: hit.autocorrect,
          prevReplacement: hit.prevReplacement || null,
          autocorrectReason: hit.autocorrectReason,
          replacePrevWord: Boolean(hit.replacePrevWord),
          cached: true,
          tookMs: performance.now() - startedAt
        };
      }
    }

    const normQuery = normalizeWithFold(lowerQuery, foldCfg);
    const ignoreUppercaseOpt =
      opts.ignoreUppercase !== undefined ? Boolean(opts.ignoreUppercase) : settings.ignoreUppercase !== false;

    const mixedCase = isMixedCaseToken(trimmedRaw);
    if (ignoreUppercaseOpt && isProtectedUppercaseToken(trimmedRaw)) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    // Проверка 1: склейка случайного дубля слова подряд ("я я" -> "я", "the the" -> "the").
    if (
      !mixedCase &&
      allowTypos &&
      prevWord &&
      prevWord === lowerQuery &&
      !isIgnored(lowerQuery, ignoredWordsSet) &&
      !INTENTIONAL_REPEAT_WORDS.has(lowerQuery) &&
      (/^[а-яё]+$/i.test(lowerQuery) || /^[a-z]+$/i.test(lowerQuery)) &&
      !isAutocorrectSuppressed(lowerQuery, null, context) &&
      !isAutocorrectSuppressed(`${lowerQuery} ${lowerQuery}`, lowerQuery, context)
    ) {
      if (canCache) {
        queryCache.set(cacheKey, {
          autocorrect: lowerQuery,
          autocorrectReason: 'duplicate',
          replacePrevWord: true
        });
      }
      return {
        ok: true,
        autocorrect: lowerQuery,
        autocorrectReason: 'duplicate',
        replacePrevWord: true,
        cached: false,
        tookMs: performance.now() - startedAt
      };
    }

    // Проверка 2: склейка разорванного пробелом слова ("при вет" -> "привет", "по жалуйста" -> "пожалуйста").
    const userDictObj = context.userDict || {};
    if (!mixedCase && allowTypos && prevWord) {
      const joinedWord = tryJoinBrokenSpaceWords(
        index,
        prev2Word,
        prevWord,
        lowerQuery,
        normQuery,
        opts,
        context,
        foldCfg
      );
      if (joinedWord) {
        if (canCache) {
          queryCache.set(cacheKey, {
            autocorrect: joinedWord,
            autocorrectReason: 'join',
            replacePrevWord: true
          });
        }
        return {
          ok: true,
          autocorrect: joinedWord,
          autocorrectReason: 'join',
          replacePrevWord: true,
          cached: false,
          tookMs: performance.now() - startedAt
        };
      }
    }

    // Проверка 2b: ретроактивная коррекция предыдущего слова по правому контексту (iOS-style lookback).
    if ((allowTypos || allowLayout) && prevWord) {
      const rawPrev2Word = opts.prev2Word ? String(opts.prev2Word).trim() : '';
      const lookback = tryRetroactivePrevWordFix(
        index,
        prev2Word,
        prevWord,
        lowerQuery,
        normQuery,
        trimmedRaw,
        { ...opts, rawPrevWord, rawPrev2Word, allowTypos, allowLayout },
        context,
        foldCfg
      );
      if (lookback && (!mixedCase || lookback.prevReplacement)) {
        if (canCache) {
          queryCache.set(cacheKey, {
            autocorrect: lookback.autocorrect,
            prevReplacement: lookback.prevReplacement || null,
            autocorrectReason: lookback.reason,
            replacePrevWord: true
          });
        }
        return {
          ok: true,
          autocorrect: lookback.autocorrect,
          prevReplacement: lookback.prevReplacement || null,
          autocorrectReason: lookback.reason,
          replacePrevWord: true,
          cached: false,
          tookMs: performance.now() - startedAt
        };
      }
    }

    if (mixedCase) {
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    // Если prev+word образует словарное слово, но склейка отклонена (например,
    // обе половины валидны), не даём fuzzy-правке портить правый фрагмент.
    if (
      allowTypos &&
      prevWord.length >= 2 &&
      lowerQuery.length >= 2 &&
      prevWord.length + lowerQuery.length >= 5 &&
      !isIgnored(prevWord, ignoredWordsSet) &&
      !isIgnored(lowerQuery, ignoredWordsSet) &&
      ((/^[а-яё]+$/.test(prevWord) && /^[а-яё]+$/.test(lowerQuery)) ||
        (/^[a-z]+$/.test(prevWord) && /^[a-z]+$/.test(lowerQuery)))
    ) {
      const rawJoinedNorm = normalizeWithFold(prevWord + lowerQuery, foldCfg);
      const rawJoinedIndices = lookupNormIndices(index, rawJoinedNorm);
      if (rawJoinedIndices && rawJoinedIndices.length > 0) {
        const rawJoinedWord = index.words[rawJoinedIndices[0]];
        if (!isIgnored(rawJoinedWord, ignoredWordsSet)) {
          if (canCache) {
            queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
          }
          return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
        }
      }
    }

    const aggressivenessFast = opts.aggressiveness || settings.autocorrectAggressiveness || 'normal';
    const needsEnContextualFast =
      allowTypos &&
      aggressivenessFast !== 'soft' &&
      typeof canTriggerEnContextualAutocorrectFast === 'function' &&
      canTriggerEnContextualAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery);

    if (
      (!allowTypos && !allowLayout && yoMode !== 'force') ||
      (lowerQuery.length < minAutoLen && !needsEnContextualFast) ||
      isIgnored(lowerQuery, ignoredWordsSet)
    ) {
      return { ok: true, autocorrect: null, autocorrectReason: null, tookMs: performance.now() - startedAt };
    }

    if (isAutocorrectSuppressed(lowerQuery, null, context)) {
      return { ok: true, autocorrect: null, autocorrectReason: null, tookMs: performance.now() - startedAt };
    }

    if (isProtectedSlangWord(lowerQuery, normQuery, opts, context)) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    if (hasActiveShorthand(lowerQuery, index.activeLangSet)) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    const inUserFast = isInUserDict(lowerQuery, normQuery, yoMode, context);
    const knownFreqFast = getBestKnownFrequency(index, lowerQuery, normQuery, yoMode);
    const needsStrictYoFast =
      yoMode === 'force' &&
      opts.autoYo !== false &&
      normQuery === lowerQuery &&
      !Object.prototype.hasOwnProperty.call(userDictObj, lowerQuery) &&
      index.strictYoMap.has(normQuery);
    const needsDoubleCapsFast = allowTypos && isAccidentalDoubleCaps(trimmedRaw);
    const needsContextualTsyaFast =
      allowTypos && Boolean(prevWord) && (lowerQuery.endsWith('ться') || lowerQuery.endsWith('тся'));
    const needsContextualPrepFast =
      allowTypos &&
      aggressivenessFast !== 'soft' &&
      Boolean(prevWord) &&
      !inUserFast &&
      (Boolean(getRuPrepositionalCaseCandidate(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery)) ||
        (typeof canTriggerRuMorphCaseAutocorrectFast === 'function' &&
          canTriggerRuMorphCaseAutocorrectFast(prev2Word ? prev2Word.toLowerCase() : '', prevWord.toLowerCase(), normQuery, context.ruMorph)));

    if (
      (inUserFast || knownFreqFast > T9_WEIGHTS.QUERY_FAST_SKIP_KNOWN_FREQ) &&
      !needsStrictYoFast &&
      !needsDoubleCapsFast &&
      !needsContextualTsyaFast &&
      !needsContextualPrepFast &&
      !needsEnContextualFast
    ) {
      if (canCache) {
        queryCache.set(cacheKey, { autocorrect: null, autocorrectReason: null });
      }
      return { ok: true, autocorrect: null, autocorrectReason: null, cached: false, tookMs: performance.now() - startedAt };
    }

    const hyphenSupport =
      opts.hyphenSupport !== undefined ? opts.hyphenSupport !== false : settings.hyphenSupport !== false;
    const priorityLanguage = opts.priorityLanguage || settings.priorityLanguage || 'auto';

    let bestPrefixFreq = 0;
    let bestPrefixWord = '';
    let secondPrefixFreq = 0;
    if (knownFreqFast === 0 && !inUserFast) {
      const prefixRes = collectPrefixMatches(
        index,
        normQuery,
        lowerQuery,
        2,
        { yoMode, hyphenSupport, priorityLanguage, prevWord, prev2Word, topicWords, disableSemanticBoost: true },
        context
      );
      bestPrefixFreq = prefixRes.bestFreq;
      bestPrefixWord = prefixRes.bestWord || '';
      secondPrefixFreq = prefixRes.secondFreq || 0;
    }
    const fuzzyRes = findFuzzyAndLayoutCandidates(
      index,
      lowerQuery,
      normQuery,
      bestPrefixFreq,
      {
        rawWord: trimmedRaw,
        allowTypos,
        allowLayout,
        autoYo: opts.autoYo !== false,
        yoMode,
        minAutocorrectLength: needsEnContextualFast ? Math.min(minAutoLen, normQuery.length) : minAutoLen,
        aggressiveness: opts.aggressiveness || settings.autocorrectAggressiveness,
        keyboardProximity:
          opts.keyboardProximity !== undefined
            ? opts.keyboardProximity !== false
            : settings.keyboardProximity,
        adaptiveAutocorrect: opts.adaptiveAutocorrect,
        hyphenSupport,
        ignoreUppercase: opts.ignoreUppercase,
        priorityLanguage,
        layoutDirection: opts.layoutDirection || settings.layoutDirection,
        prevWord,
        prev2Word,
        prev3Word: opts.prev3Word,
        prevPunct: opts.prevPunct,
        isBOS: Boolean(opts.isBOS),
        sessionWords: opts.sessionWords,
        topicWords,
        isCommittedWord: true,
        bestPrefixWord,
        secondPrefixFreq,
        nowMs: opts.nowMs,
        disabledScorers: opts.disabledScorers
      },
      context
    );

    let autocorrectWord = fuzzyRes.autocorrect ? fuzzyRes.autocorrect.word : null;
    let autocorrectReason = fuzzyRes.autocorrect ? fuzzyRes.autocorrect.reason : null;
    if (autocorrectWord && isAutocorrectSuppressed(lowerQuery, autocorrectWord, context)) {
      autocorrectWord = null;
      autocorrectReason = null;
    }

    if (canCache) {
      queryCache.set(cacheKey, {
        autocorrect: autocorrectWord,
        autocorrectReason
      });
    }

    return {
      ok: true,
      autocorrect: autocorrectWord,
      autocorrectReason,
      cached: false,
      tookMs: performance.now() - startedAt
    };
  }

  function findLayoutSwitchStart(index, lineText, direction, ctx) {
    const context = ctx || {};
    const reg = getRegistry(context.registry);
    const foldCfg = context.foldCfg || buildFoldConfig(reg);
    const settings = context.settings || {};

    const trimmedEnd = String(lineText || '').replace(/[ \t]+$/, '');
    if (!trimmedEnd) return -1;

    const tokens = [];
    const re = /[^\s]+/g;
    let m;
    while ((m = re.exec(trimmedEnd)) !== null) {
      tokens.push({ text: m[0], index: m.index });
    }
    if (tokens.length === 0) return -1;

    const dir = direction || settings.layoutDirection || 'both';
    const lastToken = tokens[tokens.length - 1];
    const switchLangs = reg.languages.filter(
      (lang) =>
        lang.layoutSwitchTarget &&
        index.activeLangSet &&
        index.activeLangSet.has(lang.layoutSwitchTarget) &&
        isLayoutDirectionAllowed(lang.id, lang.layoutSwitchTarget, dir)
    );
    if (switchLangs.length === 0) return -1;

    let dominantLang = switchLangs[0];
    let bestCount = -1;
    for (let l = 0; l < switchLangs.length; l += 1) {
      const matches = lastToken.text.match(switchLangs[l].singleLangLayoutTokensRe);
      const cnt = matches ? matches.length : 0;
      if (cnt > bestCount) {
        bestCount = cnt;
        dominantLang = switchLangs[l];
      }
    }

    let startIdx = lastToken.index;
    for (let i = tokens.length - 2; i >= 0; i -= 1) {
      const tok = tokens[i];
      const cleanTok = tok.text.replace(/^[(["'«]+|[.,!?;:)"'»]+$/g, '');
      if (!cleanTok) break;
      if (/[.!?]$/.test(tok.text)) break;

      let hasDifferentLangLetters = false;
      for (let l = 0; l < reg.languages.length; l += 1) {
        const lang = reg.languages[l];
        if (lang.id !== dominantLang.id && lang.singleLangAnyRe.test(cleanTok)) {
          hasDifferentLangLetters = true;
          break;
        }
      }
      if (hasDifferentLangLetters) break;

      const lowerTok = cleanTok.toLowerCase();
      const normTok = normalizeWithFold(lowerTok, foldCfg);
      if (isKnownWord(index, lowerTok, normTok, settings.yoMode, context)) {
        break;
      }

      startIdx = tok.index;
    }

    return startIdx;
  }
  const TRANSLIT_RU_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);
  const TRANSLIT_SOFT_CONSONANTS = new Set(['л', 'н', 'т', 'с', 'д', 'з', 'р', 'в', 'м', 'п', 'б', 'ш', 'ч', 'щ', 'к', 'ж']);
  const TRANSLIT_HARD_PREFIXES = ['под', 'об', 'от', 'в', 'с', 'раз', 'рас', 'из', 'ис', 'без', 'бес', 'пред', 'сверх', 'меж', 'двух', 'трех', 'трёх'];

  function decodeLatinTranslitBeam(rawLatin) {
    const lower = String(rawLatin || '').toLowerCase();
    if (!lower || lower.length > 32) return [];
    const len = lower.length;
    const BEAM_WIDTH = 24;
    const buckets = new Array(len + 1);
    for (let i = 0; i <= len; i += 1) buckets[i] = [];
    buckets[0].push({ text: '', penalty: 0, lastRu: '' });

    function addCandidate(targetIdx, st, outRu, stepPenalty) {
      if (targetIdx > len || stepPenalty >= 90) return;
      buckets[targetIdx].push({
        text: st.text + outRu,
        penalty: st.penalty + stepPenalty,
        lastRu: outRu.length > 0 ? outRu[outRu.length - 1] : st.lastRu
      });
    }

    for (let pos = 0; pos < len; pos += 1) {
      const rawStates = buckets[pos];
      if (rawStates.length === 0) continue;

      rawStates.sort((a, b) => a.penalty - b.penalty);
      const states = [];
      const seenText = new Set();
      for (let i = 0; i < rawStates.length && states.length < BEAM_WIDTH; i += 1) {
        if (!seenText.has(rawStates[i].text)) {
          seenText.add(rawStates[i].text);
          states.push(rawStates[i]);
        }
      }

      const ch = lower[pos];
      const next1 = pos + 1 < len ? lower[pos + 1] : '';
      const s2 = pos + 2 <= len ? lower.slice(pos, pos + 2) : '';
      const s3 = pos + 3 <= len ? lower.slice(pos, pos + 3) : '';
      const s4 = pos + 4 <= len ? lower.slice(pos, pos + 4) : '';

      for (let i = 0; i < states.length; i += 1) {
        const st = states[i];
        const prevRu = st.lastRu;
        const prevIsCons = Boolean(prevRu && !TRANSLIT_RU_VOWELS.has(prevRu) && prevRu !== 'ь' && prevRu !== 'ъ' && prevRu !== '-');
        const prevIsVowelOrStart = !prevRu || prevRu === '-' || TRANSLIT_RU_VOWELS.has(prevRu);

        if (s4 === 'shch') {
          addCandidate(pos + 4, st, 'щ', 0);
        }
        if (s3 === 'sch') {
          addCandidate(pos + 3, st, 'щ', 0);
          addCandidate(pos + 3, st, 'сч', 0.2);
        } else if (s3 === 'tch') {
          addCandidate(pos + 3, st, 'тч', 0);
          addCandidate(pos + 3, st, 'ч', 0.3);
        } else if (s3 === 'dzh') {
          addCandidate(pos + 3, st, 'дж', 0.05);
        }

        if (s2 === 'zh') addCandidate(pos + 2, st, 'ж', 0);
        else if (s2 === 'ch') addCandidate(pos + 2, st, 'ч', 0);
        else if (s2 === 'sh') addCandidate(pos + 2, st, 'ш', 0);
        else if (s2 === 'kh') addCandidate(pos + 2, st, 'х', 0);
        else if (s2 === 'ts') {
          addCandidate(pos + 2, st, 'ц', 0);
          addCandidate(pos + 2, st, 'тс', 0.35);
        } else if (s2 === 'tz') addCandidate(pos + 2, st, 'ц', 0.15);
        else if (s2 === 'cz') addCandidate(pos + 2, st, 'ц', 0.12);
        else if (s2 === 'ya') {
          addCandidate(pos + 2, st, 'я', 0);
          if (prevIsCons) addCandidate(pos + 2, st, 'ья', 0.18);
        } else if (s2 === 'ja') {
          addCandidate(pos + 2, st, 'я', 0.1);
          addCandidate(pos + 2, st, 'жа', 0.5);
          if (prevIsCons) addCandidate(pos + 2, st, 'ья', 0.22);
        } else if (s2 === 'yu') {
          addCandidate(pos + 2, st, 'ю', 0);
          if (prevIsCons) addCandidate(pos + 2, st, 'ью', 0.18);
        } else if (s2 === 'ju') {
          addCandidate(pos + 2, st, 'ю', 0.1);
          addCandidate(pos + 2, st, 'жу', 0.5);
          if (prevIsCons) addCandidate(pos + 2, st, 'ью', 0.22);
        } else if (s2 === 'yo') {
          addCandidate(pos + 2, st, 'ё', 0);
          if (prevIsCons) addCandidate(pos + 2, st, 'ьё', 0.18);
        } else if (s2 === 'jo') {
          addCandidate(pos + 2, st, 'ё', 0.1);
          addCandidate(pos + 2, st, 'жо', 0.5);
        } else if (s2 === 'ye') {
          addCandidate(pos + 2, st, 'е', 0);
          addCandidate(pos + 2, st, 'ье', 0.18);
        } else if (s2 === 'je') {
          addCandidate(pos + 2, st, 'е', 0.15);
          addCandidate(pos + 2, st, 'же', 0.4);
        } else if (s2 === 'ey') {
          addCandidate(pos + 2, st, 'ей', 0);
          addCandidate(pos + 2, st, 'эй', 0.4);
        } else if (s2 === 'iy') {
          addCandidate(pos + 2, st, 'ий', 0);
          addCandidate(pos + 2, st, 'ый', 0.25);
        } else if (s2 === 'yi') {
          addCandidate(pos + 2, st, 'ый', 0);
          addCandidate(pos + 2, st, 'ий', 0.2);
        } else if (s2 === 'yy') {
          addCandidate(pos + 2, st, 'ый', 0);
          addCandidate(pos + 2, st, 'ий', 0.3);
        } else if (s2 === 'ii') {
          addCandidate(pos + 2, st, 'ий', 0.1);
          addCandidate(pos + 2, st, 'ии', 0.1);
        } else if (s2 === 'ij') addCandidate(pos + 2, st, 'ий', 0.1);
        else if (s2 === 'yj') addCandidate(pos + 2, st, 'ый', 0.1);
        else if (s2 === 'ay') addCandidate(pos + 2, st, 'ай', 0);
        else if (s2 === 'oy') addCandidate(pos + 2, st, 'ой', 0);
        else if (s2 === 'uy') addCandidate(pos + 2, st, 'уй', 0);
        else if (s2 === 'ph') addCandidate(pos + 2, st, 'ф', 0.2);

        if (ch === 'a') addCandidate(pos + 1, st, 'а', 0);
        else if (ch === 'b') addCandidate(pos + 1, st, 'б', 0);
        else if (ch === 'v') addCandidate(pos + 1, st, 'в', 0);
        else if (ch === 'w') addCandidate(pos + 1, st, 'в', 0.15);
        else if (ch === 'g') addCandidate(pos + 1, st, 'г', 0);
        else if (ch === 'd') addCandidate(pos + 1, st, 'д', 0);
        else if (ch === 'e') {
          addCandidate(pos + 1, st, 'е', 0);
          addCandidate(pos + 1, st, 'э', prevIsVowelOrStart ? 0.22 : 0.5);
          addCandidate(pos + 1, st, 'ё', 0.35);
        } else if (ch === 'z') addCandidate(pos + 1, st, 'з', 0);
        else if (ch === 'i') {
          addCandidate(pos + 1, st, 'и', 0);
          if (TRANSLIT_RU_VOWELS.has(prevRu)) addCandidate(pos + 1, st, 'й', 0.3);
          addCandidate(pos + 1, st, 'ы', 0.45);
        } else if (ch === 'j') {
          addCandidate(pos + 1, st, 'й', 0.1);
          addCandidate(pos + 1, st, 'ж', 0.35);
          addCandidate(pos + 1, st, 'дж', 0.5);
          if (prevIsCons && next1 && 'aeiouy'.indexOf(next1) !== -1) {
            addCandidate(pos + 1, st, 'ь', 0.35);
          }
        } else if (ch === 'k') addCandidate(pos + 1, st, 'к', 0);
        else if (ch === 'l') addCandidate(pos + 1, st, 'л', 0);
        else if (ch === 'm') addCandidate(pos + 1, st, 'м', 0);
        else if (ch === 'n') addCandidate(pos + 1, st, 'н', 0);
        else if (ch === 'o') addCandidate(pos + 1, st, 'о', 0);
        else if (ch === 'p') addCandidate(pos + 1, st, 'п', 0);
        else if (ch === 'r') addCandidate(pos + 1, st, 'р', 0);
        else if (ch === 's') addCandidate(pos + 1, st, 'с', 0);
        else if (ch === 't') addCandidate(pos + 1, st, 'т', 0);
        else if (ch === 'u') {
          addCandidate(pos + 1, st, 'у', 0);
          if (prevRu === 'л' || prevRu === 'н' || prevRu === 'д' || prevRu === 'т') {
            addCandidate(pos + 1, st, 'ю', 0.42);
          }
        } else if (ch === 'f') addCandidate(pos + 1, st, 'ф', 0);
        else if (ch === 'h') addCandidate(pos + 1, st, 'х', 0);
        else if (ch === 'c') {
          addCandidate(pos + 1, st, 'ц', 0.05);
          addCandidate(pos + 1, st, 'к', 0.15);
          addCandidate(pos + 1, st, 'с', 0.25);
        } else if (ch === 'q') addCandidate(pos + 1, st, 'к', 0.3);
        else if (ch === 'x') {
          addCandidate(pos + 1, st, 'кс', 0.1);
          addCandidate(pos + 1, st, 'х', 0.2);
        } else if (ch === 'y') {
          addCandidate(pos + 1, st, 'ы', 0);
          if (TRANSLIT_RU_VOWELS.has(prevRu)) addCandidate(pos + 1, st, 'й', 0.15);
          if (!next1 || 'aeiouy'.indexOf(next1) !== -1) addCandidate(pos + 1, st, 'ь', 0.22);
          addCandidate(pos + 1, st, 'и', 0.35);
        } else if (ch === "'") {
          addCandidate(pos + 1, st, 'ь', 0);
          addCandidate(pos + 1, st, 'ъ', 0.15);
        } else if (ch === '"') {
          addCandidate(pos + 1, st, 'ъ', 0.1);
          addCandidate(pos + 1, st, 'ь', 0.2);
        } else if (ch === '-') {
          addCandidate(pos + 1, st, '-', 0);
        }
      }
    }

    const finalStates = buckets[len];
    finalStates.sort((a, b) => a.penalty - b.penalty);
    const out = [];
    const seen = new Set();
    for (let i = 0; i < finalStates.length && out.length < BEAM_WIDTH; i += 1) {
      if (!seen.has(finalStates[i].text)) {
        seen.add(finalStates[i].text);
        out.push({ text: finalStates[i].text, penalty: finalStates[i].penalty });
      }
    }
    return out;
  }

  function lookupRuTranslitCandidate(index, rawRuWord, penalty, opts, context, foldCfg) {
    if (!rawRuWord) return null;
    const yoMode = (opts && opts.yoMode) || 'force';
    const strictYoEnabled = yoMode === 'force' && (!opts || opts.autoYo !== false);
    const hyphenSupport = !opts || opts.hyphenSupport !== false;
    const ignoredWordsSet = context && context.ignoredWordsSet;
    const userDict = (context && context.userDict) || {};
    const norm = normalizeWithFold(rawRuWord, foldCfg);

    let bestWord = null;
    let bestFreq = 0;

    if (yoMode === 'off') {
      const exactIdx = findExactWordIndexByNorm(index, rawRuWord, norm);
      if (exactIdx !== -1 && getWordLangId(index, exactIdx) === 'ru') {
        const w = index.words[exactIdx];
        if ((hyphenSupport || w.indexOf('-') === -1) && !isIgnored(w, ignoredWordsSet)) {
          bestWord = w;
          bestFreq = index.freqs[exactIdx];
        }
      }
    } else {
      const idxs = lookupNormIndices(index, norm);
      if (idxs) {
        for (let i = 0; i < idxs.length; i += 1) {
          const idx = idxs[i];
          if (getWordLangId(index, idx) !== 'ru') continue;
          const w = index.words[idx];
          if (!hyphenSupport && w.indexOf('-') !== -1) continue;
          if (isIgnored(w, ignoredWordsSet)) continue;
          if (index.freqs[idx] > bestFreq) {
            bestFreq = index.freqs[idx];
            bestWord = w;
          }
        }
      }
      if (
        bestWord &&
        strictYoEnabled &&
        normalizeWithFold(bestWord, foldCfg) === bestWord &&
        !Object.prototype.hasOwnProperty.call(userDict, bestWord)
      ) {
        const yoVariant = index.strictYoMap.get(norm);
        if (yoVariant && !isIgnored(yoVariant, ignoredWordsSet)) {
          bestWord = yoVariant;
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(userDict, rawRuWord) && !isIgnored(rawRuWord, ignoredWordsSet)) {
      if (USER_DICT_BASE_WEIGHT > bestFreq) {
        bestFreq = USER_DICT_BASE_WEIGHT;
        bestWord = rawRuWord;
      }
    }

    if (
      (!opts || opts.protectSlang !== false) &&
      context &&
      ((context.slangWordsSet && context.slangWordsSet.has(rawRuWord)) ||
        (yoMode !== 'off' && context.slangWordsNormSet && context.slangWordsNormSet.has(norm)))
    ) {
      if (4000 > bestFreq && !isIgnored(rawRuWord, ignoredWordsSet)) {
        bestFreq = 4000;
        bestWord = rawRuWord;
      }
    }

    if (!bestWord || bestFreq <= 0) return null;
    return {
      word: bestWord,
      freq: bestFreq,
      score: Math.log10(bestFreq + 1) - penalty * 1.6,
      matchedDict: true
    };
  }

  function transliterateWordToRu(index, rawLatinWord, opts, ctx) {
    const context = ctx || {};
    const foldCfg = context.foldCfg || buildFoldConfig(context.registry);
    const trimmed = String(rawLatinWord || '').trim().toLowerCase();
    if (!trimmed || trimmed.length > 32 || !/^[a-z]+(?:[-'][a-z]+)*$/.test(trimmed)) {
      return null;
    }

    const fallbackToRules = Boolean(opts && opts.fallbackToRules);
    const beam = decodeLatinTranslitBeam(trimmed);
    if (beam.length === 0) return null;

    let bestMatch = null;
    const consider = (cand) => {
      if (!cand) return;
      if (!bestMatch || cand.score > bestMatch.score || (cand.score === bestMatch.score && cand.freq > bestMatch.freq)) {
        bestMatch = cand;
      }
    };

    for (let i = 0; i < beam.length; i += 1) {
      consider(lookupRuTranslitCandidate(index, beam[i].text, beam[i].penalty, opts, context, foldCfg));
    }

    // Восстановление опущенного мягкого/твёрдого знака ("bolshoe" -> "большое", "ochen" -> "очень", "semya" -> "семья")
    const probeCap = Math.min(beam.length, 6);
    for (let b = 0; b < probeCap; b += 1) {
      const txt = beam[b].text;
      const basePen = beam[b].penalty + 0.35;
      for (let p = 1; p <= txt.length; p += 1) {
        const prevCh = txt[p - 1];
        if (!TRANSLIT_SOFT_CONSONANTS.has(prevCh)) continue;
        const withSoft = txt.slice(0, p) + 'ь' + txt.slice(p);
        consider(lookupRuTranslitCandidate(index, withSoft, basePen, opts, context, foldCfg));
      }
      for (let h = 0; h < TRANSLIT_HARD_PREFIXES.length; h += 1) {
        const pref = TRANSLIT_HARD_PREFIXES[h];
        if (txt.length > pref.length && txt.startsWith(pref)) {
          const nextCh = txt[pref.length];
          if (nextCh === 'е' || nextCh === 'ё' || nextCh === 'ю' || nextCh === 'я') {
            const withHard = pref + 'ъ' + txt.slice(pref.length);
            consider(lookupRuTranslitCandidate(index, withHard, basePen, opts, context, foldCfg));
          }
        }
      }
    }

    if (bestMatch) {
      return { word: bestMatch.word, freq: bestMatch.freq, matchedDict: true };
    }

    // Для дефисных слов пробуем перевести части раздельно ("kak-nibud" -> "как-нибудь").
    if (trimmed.indexOf('-') !== -1 && (!opts || opts.hyphenSupport !== false)) {
      const segs = trimmed.split('-');
      if (segs.length >= 2 && segs.every((s) => s.length >= 1)) {
        const outSegs = [];
        let minFreq = Infinity;
        let allMatched = true;
        for (let s = 0; s < segs.length; s += 1) {
          const sub = transliterateWordToRu(index, segs[s], opts, context);
          if (!sub) {
            allMatched = false;
            break;
          }
          if (!sub.matchedDict) allMatched = false;
          if (sub.freq < minFreq) minFreq = sub.freq;
          outSegs.push(sub.word);
        }
        if (outSegs.length === segs.length && (allMatched || fallbackToRules)) {
          return {
            word: outSegs.join('-'),
            freq: Number.isFinite(minFreq) ? minFreq : 0,
            matchedDict: allMatched
          };
        }
      }
    }

    if (!fallbackToRules) {
      return null;
    }

    const topRu = beam[0].text;
    if (topRu.length >= 4 && index && index.activeLangSet && index.activeLangSet.has('ru')) {
      const topNorm = normalizeWithFold(topRu, foldCfg);
      const fuzzy = findFuzzyAndLayoutCandidates(
        index,
        topRu,
        topNorm,
        0,
        {
          rawWord: topRu,
          allowTypos: true,
          allowLayout: false,
          autoYo: !opts || opts.autoYo !== false,
          yoMode: (opts && opts.yoMode) || 'force',
          aggressiveness: 'soft',
          hyphenSupport: !opts || opts.hyphenSupport !== false,
          isCommittedWord: true
        },
        context
      );
      if (fuzzy && fuzzy.autocorrect && fuzzy.autocorrect.word && (fuzzy.autocorrect.freq || 0) >= 500) {
        return { word: fuzzy.autocorrect.word, freq: fuzzy.autocorrect.freq, matchedDict: true };
      }
    }

    return { word: topRu, freq: 0, matchedDict: false };
  }

  function applyTranslitCase(word, source) {
    if (!word || !source) return word || '';
    const letters = source.replace(/[^a-zA-Z]/g, '');
    if (letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
      return word.toUpperCase();
    }
    const first = letters.charAt(0);
    if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
      return word.charAt(0).toUpperCase() + word.slice(1);
    }
    return word;
  }

  function transliterateTextToRu(index, rawText, opts, ctx) {
    if (typeof rawText !== 'string' || !rawText || rawText.length > 4000) {
      return { transliteratedText: typeof rawText === 'string' ? rawText : '', changedCount: 0 };
    }
    const parts = rawText.split(/(\s+)/);
    let changedCount = 0;

    for (let i = 0; i < parts.length; i += 2) {
      const chunk = parts[i];
      if (!chunk) continue;
      const trimmedChunk = chunk.trim();
      const isIgnoredToken =
        /^https?:\/\//i.test(trimmedChunk) ||
        /^www\./i.test(trimmedChunk) ||
        /\S+@\S+\.\S+/.test(trimmedChunk) ||
        /^[@#]/.test(trimmedChunk) ||
        /^\/[a-zA-Zа-яА-ЯёЁ0-9_-]+$/.test(trimmedChunk) ||
        /^:[a-zA-Z0-9_+-]+:?$/.test(trimmedChunk);
      if (isIgnoredToken) continue;

      const mWord = chunk.match(/^([^a-zA-Zа-яА-ЯёЁ0-9]*)([a-zA-Zа-яА-ЯёЁ0-9'-]+)([^a-zA-Zа-яА-ЯёЁ0-9]*)$/);
      if (!mWord) continue;
      const lead = mWord[1];
      const core = mWord[2];
      const trail = mWord[3];
      if (!/^[a-zA-Z]+(?:[-'][a-zA-Z]+)*$/.test(core)) continue;

      const res = transliterateWordToRu(index, core, { ...(opts || {}), fallbackToRules: true }, ctx);
      if (res && res.word) {
        const cased = applyTranslitCase(res.word, core);
        if (cased !== core) {
          parts[i] = lead + cased + trail;
          changedCount += 1;
        }
      }
    }

    return { transliteratedText: parts.join(''), changedCount };
  }

  const exported = {
    T9_WEIGHTS,
    DEFAULT_LIMIT,
    MAX_LIMIT,
    SHORT_BUCKET_CAP,
    BOOST_FREQ_WEIGHT,
    USER_DICT_BASE_WEIGHT,
    USER_DICT_COUNT_WEIGHT,
    SYMSPELL_PREFIX_LEN,
    SYMSPELL_CHUNK_SIZE,
    DEFAULT_LRU_CAPACITY,
    buildFoldConfig,
    normalizeWithFold,
    isAllUppercaseToken,
    getKeyDistance,
    hashSliceSkip,
    ruPhoneticKey,
    lookupNormIndices,
    findPrefixRange,
    createDictionaryCollector,
    parseDictionaryText,
    buildSearchIndex,
    createQueryCache,
    clearQueryScratch,
    detectWordLangIdForUserEntry,
    computeWeightedDamerauLevenshtein,
    computePersonalAdjacentTieBonus,
    isKnownWord,
    getBaseFrequency,
    collectPrefixMatches,
    collectFuzzyPrefixMatches,
    findFuzzyAndLayoutCandidates,
    querySuggestions,
    queryAutocorrectOnly,
    getNextPhraseSuggestions,
    getShorthandSuggestions,
    findLayoutSwitchStart,
    transliterateWordToRu,
    transliterateTextToRu,
    getRuGrammarCaseMultiplier,
    getEnGrammarMultiplier,
    getEnContextualAutocorrectCandidate,
    tryRetroactivePrevWordFix,
    RU_POST_COMMA_NEXT,
    EN_POST_COMMA_NEXT,
    getPostCommaNextSuggestions,
    RU_CASE_NOM,
    RU_CASE_GEN,
    RU_CASE_DAT,
    RU_CASE_ACC,
    RU_CASE_INS,
    RU_CASE_PRE,
    RU_GENDER_M,
    RU_GENDER_F,
    RU_GENDER_N,
    RU_GENDER_ALL,
    RU_NUM_SG,
    RU_NUM_PL,
    RU_NUM_ALL,
    parseRuMorphBuffer,
    analyzeRuNominalWord,
    lookupRuVerb,
    inferRuTargetSlot,
    inflectRuToSlot,
    inflectRuAdjToSlot,
    scoreRuSlotAgreement,
    getRuMorphCaseAutocorrectCandidate,
    buildSemanticContextVector,
    computeSemanticCosSim,
    computeWordPairCosSimByRow,
    computeSemanticBoost,
    computePhraseSemanticBoost,
    findSemanticPrefixCandidates,
    findSemanticNextWordCandidates,
    NEURAL_TOKEN_PAD,
    NEURAL_TOKEN_UNK,
    NEURAL_TOKEN_BOS,
    NEURAL_TOKEN_COMMA,
    NEURAL_TOKEN_NUM,
    parseNeuralLmBuffer,
    clearNeuralContextCache,
    lookupNeuralWordId,
    buildNeuralContextIds,
    computeNeuralContextQuery,
    scoreNeuralWordWithQuery,
    scoreNeuralCandidates,
    findNeuralPrefixCandidates,
    findNeuralNextWordCandidates,
    computeNeuralRerankMultipliers,
    createSemanticViewFromNeuralLm,
    classifySiteDomain,
    getDomainStyleProfile,
    computeDomainStyleLogitBias,
    applyDomainStyleBiasToLogits,
    computeNeuralGhostCompose,
    parseCorpusNgramsBuffer,
    lookupNgramWordId,
    forEachCorpusBigram,
    forEachCorpusTrigram,
    forEachCorpusVerbObject,
    lookupCorpusBigramMatch,
    lookupCorpusTrigramMatch,
    computeRecencyDecay,
    computeDismissalMultiplier,
    normalizeDisabledScorers,
    isScorerDisabled,
    runScorerPipeline,
    registerPipelineScorers,
    listRegisteredScorers,
    PREFIX_SCORERS,
    FUZZY_SCORERS
  };

  root.T9_ENGINE = exported;
  root.T9_WEIGHTS = T9_WEIGHTS;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
