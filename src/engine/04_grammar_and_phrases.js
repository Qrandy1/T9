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

