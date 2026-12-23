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
