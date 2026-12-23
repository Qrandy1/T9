#!/usr/bin/env node
'use strict';

/**
 * Генерирует компактный словарь разговорного сленга data/slang_dict.json (RU + EN)
 * с морфологическими словоформами (падежи, числа, времена/лица глаголов, прилагательные).
 * Автоматически исключает все тестовые опечатки из scripts/benchmark.js и CURATED_FUSED_CORRECTIONS.
 *
 * Запуск: node scripts/build_slang_dict.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BENCHMARK_PATH = path.join(ROOT, 'scripts', 'benchmark.js');
const ENGINE_PATH = path.join(ROOT, 'engine.js');
const OUT_PATH = path.join(ROOT, 'data', 'slang_dict.json');

function collectForbiddenWords() {
  const forbidden = new Set();

  // 1. Нельзя добавлять ни одну опечатку из бенчмарка
  const bmText = fs.readFileSync(BENCHMARK_PATH, 'utf8');
  const bmMatches = bmText.matchAll(/\{\s*word:\s*'([^']+)'/g);
  for (const m of bmMatches) {
    forbidden.add(m[1].toLowerCase());
  }

  // 2. Нельзя добавлять известные ошибочные/слитные слова из CURATED_FUSED_CORRECTIONS
  const engText = fs.readFileSync(ENGINE_PATH, 'utf8');
  const start = engText.indexOf('const CURATED_FUSED_CORRECTIONS = Object.freeze({');
  if (start !== -1) {
    const end = engText.indexOf('});', start);
    if (end !== -1) {
      const block = engText.slice(start, end);
      for (const m of block.matchAll(/\b([a-zа-яё]{2,})\s*:/gi)) {
        forbidden.add(m[1].toLowerCase());
      }
    }
  }

  // 3. Дополнительные защитные исключения (известные опечатки / служебные)
  for (const w of [
    'приввет', 'даааа', 'нееет', 'очееень', 'сначало', 'вообщем', 'вопщем', 'вобщем', 'вощем',
    'полюбому', 'причом', 'врятли', 'врядли', 'всеравно', 'всеже', 'омжем', 'пукнт',
    'поработаь', 'крч', 'чтр', 'кск', 'иак', 'врт', 'глк',
    'пожалуйст', 'очнь', 'наверн', 'кстате', 'завт', 'послезавт'
  ]) {
    forbidden.add(w);
  }

  return forbidden;
}

const FORBIDDEN = collectForbiddenWords();
const ruSet = new Set();
const enSet = new Set();

function addRu(w) {
  if (!w || typeof w !== 'string') return;
  const clean = w.trim().toLowerCase();
  if (clean.length < 2) return;
  if (!/^[а-яё]+(?:-[а-яё]+)*$/.test(clean)) return;
  if (FORBIDDEN.has(clean) || FORBIDDEN.has(clean.replace(/ё/g, 'е'))) return;
  ruSet.add(clean);
}

function addEn(w) {
  if (!w || typeof w !== 'string') return;
  const clean = w.trim().toLowerCase();
  if (clean.length < 2) return;
  if (!/^[a-z0-9]+(?:[-'][a-z0-9]+)*$/.test(clean)) return;
  if (FORBIDDEN.has(clean)) return;
  enSet.add(clean);
}

function addRuList(list) {
  for (const w of list) addRu(w);
}

function addEnList(list) {
  for (const w of list) addEn(w);
}

const SOFT_VOWEL_BEFORE_GKH_SH = /[гкхжшщч]$/;
const SIBILANT_END = /[жшщч]$/;

// Мужской род на согласную (кринж, рофл, вайб, скуф, баг, созвон, дедлайн...)
function masc(stem, opts = {}) {
  const pl = SOFT_VOWEL_BEFORE_GKH_SH.test(stem) ? `${stem}и` : `${stem}ы`;
  const inst = SIBILANT_END.test(stem) ? `${stem}ем` : `${stem}ом`;
  const list = [
    stem,
    `${stem}а`,
    `${stem}у`,
    inst,
    `${stem}е`,
    pl,
    `${stem}ов`,
    `${stem}ам`,
    `${stem}ами`,
    `${stem}ах`
  ];
  if (opts.altAcc) list.push(`${stem}а`);
  if (SIBILANT_END.test(stem)) list.push(`${stem}ом`);
  addRuList(list);
}

// Мужской род на -й (деплой, диджей, стрим -> деплой, фрилансер-нет, деплой/апгрейд...)
function mascJ(baseNoJ) {
  addRuList([
    `${baseNoJ}й`,
    `${baseNoJ}я`,
    `${baseNoJ}ю`,
    `${baseNoJ}ем`,
    `${baseNoJ}е`,
    `${baseNoJ}и`,
    `${baseNoJ}ев`,
    `${baseNoJ}ям`,
    `${baseNoJ}ями`,
    `${baseNoJ}ях`
  ]);
}

// Женский род на -а (имба, таска, катка, прога, телега...)
function femA(stem, genPl) {
  const genSg = SOFT_VOWEL_BEFORE_GKH_SH.test(stem) ? `${stem}и` : `${stem}ы`;
  const inst = SIBILANT_END.test(stem) ? `${stem}ей` : `${stem}ой`;
  const list = [
    `${stem}а`,
    genSg,
    `${stem}е`,
    `${stem}у`,
    inst,
    `${stem}ам`,
    `${stem}ами`,
    `${stem}ах`
  ];
  if (genPl) list.push(genPl);
  else list.push(stem);
  addRuList(list);
}

// Женский род на -ка (альтушка, тянка, личка, нейронка, фотка, шмотка...)
function femKa(stemNoKa) {
  femA(`${stemNoKa}к`, `${stemNoKa}ок`);
}

// Имена/сущ. на -ик / -ер / -ач / -як
function mascAnimate(stem) {
  masc(stem);
}

// Прилагательные на твёрдую основу (вайбов-, имбов-, кринжов-, душн-, токсичн-, годн-...)
function adj(stem, withAdverb = true) {
  const nomMasc = SIBILANT_END.test(stem) || /[гкх]$/.test(stem) ? `${stem}ий` : `${stem}ый`;
  const nomPl = SOFT_VOWEL_BEFORE_GKH_SH.test(stem) ? `${stem}ие` : `${stem}ые`;
  const instrMasc = SOFT_VOWEL_BEFORE_GKH_SH.test(stem) ? `${stem}им` : `${stem}ым`;
  const plGen = SOFT_VOWEL_BEFORE_GKH_SH.test(stem) ? `${stem}их` : `${stem}ых`;
  const plInst = SOFT_VOWEL_BEFORE_GKH_SH.test(stem) ? `${stem}ими` : `${stem}ыми`;
  addRuList([
    nomMasc,
    `${stem}ая`,
    `${stem}ое`,
    nomPl,
    `${stem}ого`,
    `${stem}ой`,
    `${stem}ому`,
    instrMasc,
    `${stem}ом`,
    `${stem}ую`,
    plGen,
    plInst,
    `${stem}ей`,
    `${stem}ее`
  ]);
  if (withAdverb) addRu(`${stem}о`);
}

// Глаголы на -ить (рофлить, чиллить, душнить, фиксить, деплоить, скамить...)
function verbIt(stem, prefs = []) {
  const sibilantOrLabial = /[жшщч]$/.test(stem);
  const firstPres =
    stem.endsWith('б') || stem.endsWith('п') || stem.endsWith('в') || stem.endsWith('ф') || stem.endsWith('м')
      ? `${stem}лю`
      : sibilantOrLabial
        ? `${stem}у`
        : `${stem}ю`;
  const thirdPl = sibilantOrLabial ? `${stem}ат` : `${stem}ят`;
  const forms = (pfx) => [
    `${pfx}${stem}ить`,
    `${pfx}${firstPres}`,
    `${pfx}${stem}ишь`,
    `${pfx}${stem}ит`,
    `${pfx}${stem}им`,
    `${pfx}${stem}ите`,
    `${pfx}${thirdPl}`,
    `${pfx}${stem}ил`,
    `${pfx}${stem}ила`,
    `${pfx}${stem}ило`,
    `${pfx}${stem}или`,
    `${pfx}${stem}и`
  ];
  addRuList(forms(''));
  addRu(`${stem}иться`);
  addRu(`${stem}ится`);
  addRu(`${stem}ился`);
  addRu(`${stem}илась`);
  addRu(`${stem}ились`);
  for (const pfx of prefs) {
    addRuList(forms(pfx));
  }
}

// Глаголы на -ать (чекать, лутать, юзать, лагать, банить? не, крашать...)
function verbAt(stem, prefs = []) {
  const forms = (pfx) => [
    `${pfx}${stem}ать`,
    `${pfx}${stem}аю`,
    `${pfx}${stem}аешь`,
    `${pfx}${stem}ает`,
    `${pfx}${stem}аем`,
    `${pfx}${stem}аете`,
    `${pfx}${stem}ают`,
    `${pfx}${stem}ал`,
    `${pfx}${stem}ала`,
    `${pfx}${stem}ало`,
    `${pfx}${stem}али`,
    `${pfx}${stem}ай`,
    `${pfx}${stem}айте`
  ];
  addRuList(forms(''));
  for (const pfx of prefs) {
    addRuList(forms(pfx));
  }
}

// Глаголы на -нуть (кринжануть, орнуть, хайпануть, флексить/флекснуть, баффнуть, кикнуть...)
function verbNut(stem, prefs = []) {
  const forms = (pfx) => [
    `${pfx}${stem}нуть`,
    `${pfx}${stem}ну`,
    `${pfx}${stem}нёшь`,
    `${pfx}${stem}нешь`,
    `${pfx}${stem}нёт`,
    `${pfx}${stem}нет`,
    `${pfx}${stem}нём`,
    `${pfx}${stem}нем`,
    `${pfx}${stem}нут`,
    `${pfx}${stem}нул`,
    `${pfx}${stem}нула`,
    `${pfx}${stem}нуло`,
    `${pfx}${stem}нули`,
    `${pfx}${stem}ни`,
    `${pfx}${stem}ните`
  ];
  addRuList(forms(''));
  for (const pfx of prefs) {
    addRuList(forms(pfx));
  }
}

// Глаголы на -овать / -евать (тильтовать, тестить-ит, репостить-ит, хайповать, флексовать...)
function verbOvat(stem, prefs = []) {
  const forms = (pfx) => [
    `${pfx}${stem}овать`,
    `${pfx}${stem}ую`,
    `${pfx}${stem}уешь`,
    `${pfx}${stem}ует`,
    `${pfx}${stem}уем`,
    `${pfx}${stem}уете`,
    `${pfx}${stem}уют`,
    `${pfx}${stem}овал`,
    `${pfx}${stem}овала`,
    `${pfx}${stem}овали`,
    `${pfx}${stem}уй`
  ];
  addRuList(forms(''));
  for (const pfx of prefs) {
    addRuList(forms(pfx));
  }
}

// === 1. НЕИЗМЕНЯЕМЫЙ РАЗГОВОРНЫЙ СЛЕНГ, СОКРАЩЕНИЯ, МЕЖДОМЕТИЯ (RU) ===
addRuList([
  // Приветствия и прощания
  'прив', 'приветик', 'приветики', 'приветы', 'здаров', 'здарова', 'здорово', 'даров', 'дарова',
  'дратути', 'хаюшки', 'хай', 'хэллоу', 'чао', 'бай', 'покасики', 'покеда', 'споки', 'спокойки',
  // Бытовые сокращения и реакции
  'спс', 'спасибки', 'спасиб', 'благодарчик', 'мерси', 'пжлст', 'пжл', 'плиз', 'плизз',
  'сорян', 'сорянчик', 'сорри', 'виноват', 'лан', 'ладн', 'ок', 'оки', 'окей', 'окейси', 'океюшки',
  'пон', 'поняла', 'понято', 'принял', 'ясно', 'ясненько', 'норм', 'нормик', 'нормас', 'нормасик',
  'нормуль', 'нормально', 'ваще', 'ващето', 'кст', 'кста', 'чот', 'чёт', 'чото', 'чёто',
  'чо', 'чё', 'че', 'ща', 'щас', 'щаз', 'сёдня', 'седня', 'сидня',
  'хз', 'хзш', 'мб', 'збс', 'пздц', 'капец', 'пипец', 'пипецки', 'жесть', 'жестяк', 'треш',
  'трэш', 'трешак', 'угар', 'угарно', 'ржач', 'ржака', 'ржачно', 'орно', 'ору', 'орнул', 'орнула',
  'лол', 'кек', 'рофл', 'имхо', 'изи', 'изич', 'жиза', 'жизненно', 'рил', 'рилли', 'реал',
  'прям', 'вау', 'огонь', 'топчик', 'топ', 'топово', 'краш', 'крутяк', 'круть', 'офигенно',
  'офигеть', 'офигел', 'офигела', 'офигели', 'афигеть', 'афигенно', 'балдеж', 'балдёж', 'кайф',
  'кайфово', 'ништяк', 'ништяки', 'годнота', 'годно', 'зачёт', 'зачет', 'незачёт', 'отстой',
  'шляпа', 'днище', 'кринж', 'кринжово', 'стрём', 'стрем', 'стрёмно', 'стремно', 'палево',
  'беспалевно', 'пофиг', 'пофигу', 'пох', 'нафиг', 'нафига', 'зафиг', 'офигительно', 'обалдеть',
  'прикольно', 'прикольчик', 'приколюха', 'лампово', 'уютненько', 'душевно', 'душнилово', 'крипово',
  'крипота', 'стремач', 'фаново', 'чилово', 'чиллово', 'лайтово', 'хардово', 'изично', 'агрится',
  'угу', 'ага', 'неа', 'нинаю', 'хмм', 'пфф', 'мда', 'эм', 'эмм', 'эээ', 'нуу', 'даа', 'нее',
  // Сетевые словечки и обращения
  'бро', 'братик', 'братишка', 'братуха', 'сестрёнка', 'кореш', 'кент', 'кентик', 'чел', 'челик',
  'челикс', 'чувак', 'чувачок', 'чувиха', 'тян', 'тянка', 'кун', 'альтушка', 'скуф', 'тюбик',
  'масик', 'штрих', 'чечик', 'нормис', 'сигма', 'гигачад', 'душнила', 'душный', 'токсик', 'краш',
  'крашиха', 'бести', 'вайб', 'имба', 'имбово', 'нейронка', 'телега', 'инста', 'вацап', 'ватсап',
  'дискорд', 'дисик', 'стимчик', 'ютубчик', 'тикток', 'тиктоки', 'рилс', 'рилсы', 'шортсы', 'сторис',
  'голосовуха', 'кружочек', 'войс', 'войсик', 'постиронично', 'постирония', 'метаирония', 'база',
  'базированно', 'кринжатина', 'делулу', 'редфлаг', 'гринфлаг', 'абьюз', 'газлайт', 'гостинг',
  'френдзона', 'шиппер', 'фанфик', 'фандом', 'лор', 'канон', 'хэдканон', 'спойлер', 'пруф',
  'хайп', 'форс', 'скам', 'фейк', 'пранк', 'мемас', 'мемасик', 'демка', 'скример', 'байт',
  'кликбейт', 'респект', 'респектик', 'оффтоп', 'офтоп', 'оффтопик', 'флуд', 'спам', 'холивар',
  'срач', 'бугурт', 'бомбёжка', 'бомбалейло', 'пригорает', 'подгорело', 'пригорело', 'ауф',
  // Повседневная сокращённая лексика и разговорные формы
  'мож', 'можт', 'грит', 'грят', 'щас', 'ток', 'тока', 'канеш', 'конеш', 'походу',
  'кароч', 'короч', 'кароче', 'ващет', 'типо', 'типа', 'какбэ', 'оч', 'пж',
  'лю', 'чмоки', 'обнял', 'обняла', 'целую', 'скучаю', 'ждун', 'хотелка', 'хочуха', 'печалька',
  'грустнявка', 'бесячий', 'бесячая', 'бесит', 'подбешивает', 'напряг', 'расслабон', 'движуха',
  'тусовка', 'туса', 'пати', 'вписка', 'вписон', 'афтерпати', 'препати', 'флэт', 'чиллзона',
  'милота', 'няша', 'няшка', 'няшно', 'красота', 'суперский', 'бомбический', 'пушка', 'бомба',
  'сотка', 'пятюня', 'респектос', 'лайкос', 'дизлайк', 'подписота', 'подписон', 'коммент',
  'комменты', 'репост', 'репосты', 'тегнуть', 'тегнул', 'пингануть', 'пинганул', 'маякнуть',
  'маякнул', 'набрать', 'спишемся', 'созвонимся', 'свидимся', 'увидимся', 'пересечёмся', 'залетаю'
]);

// === 2. СУЩЕСТВИТЕЛЬНЫЕ РАЗГОВОРНЫЕ И ИНТЕРНЕТ (RU, С ПАДЕЖАМИ) ===
for (const stem of [
  'кринж', 'рофл', 'вайб', 'чилл', 'флекс', 'хайп', 'форс', 'скам', 'фейк', 'пранк',
  'мем', 'мемас', 'пруф', 'респект', 'треш', 'трэш', 'кайф', 'краш', 'симп', 'скуф', 'нормис',
  'токсик', 'абьюз', 'газлайт', 'триггер', 'тильт', 'буллинг', 'хейт', 'дисс', 'спойлер',
  'фандом', 'байт', 'кликбейт', 'оффтоп', 'флуд', 'холивар', 'движ', 'чел', 'челик', 'чувак',
  'кент', 'кореш', 'братан', 'видос', 'войс', 'подкаст', 'контент', 'донат', 'лайк', 'дизлайк',
  'чатбот', 'маркетплейс', 'аутлет',
  'коммент', 'репост', 'пост', 'тред', 'чатик', 'скрин', 'скриншот', 'аватар', 'никнейм',
  'акк', 'аккаунт', 'сервак', 'компик', 'ноут', 'моник', 'проц', 'инет', 'вайфай', 'пинг',
  'лаг', 'фриз', 'баг', 'глюк', 'фикс', 'хотфикс', 'патч', 'апдейт', 'ребут', 'конфиг',
  'бэк', 'бэкенд', 'фронт', 'фронтенд', 'фуллстек', 'девопс', 'тимлид', 'техлид', 'джун',
  'мидл', 'сеньор', 'созвон', 'митинг', 'дейлик', 'стендап', 'синк', 'спринт', 'тикет',
  'релиз', 'коммит', 'пуш', 'пулл', 'мерж', 'мёрдж', 'ребейз', 'бранч', 'апрув', 'дедлайн',
  'овертайм', 'кранч', 'ремоут', 'оффер', 'онбординг', 'собес', 'фриланс', 'аутсорс', 'аутстафф',
  'прод', 'стейдж', 'докер', 'кубер', 'гитхаб', 'гитлаб', 'линтер', 'питонист', 'постгрес',
  'редис', 'эндпоинт', 'хук', 'стейт', 'кэш', 'токен', 'вебхук', 'парсер', 'бэкап',
  'роллбэк', 'алерт', 'дашборд', 'пайплайн', 'билд', 'плагин', 'промпт', 'вайбкодинг',
  'стрим', 'стример', 'модер', 'админ', 'фолловер', 'скил', 'скилл', 'дамаг', 'кулдаун',
  'бафф', 'дебафф', 'нерф', 'лут', 'дроп', 'фарм', 'гринд', 'крафт', 'апгрейд', 'рейд',
  'данж', 'моб', 'квест', 'респавн', 'ваншот', 'хэдшот', 'хедшот', 'фраг', 'ассист', 'камбэк',
  'клатч', 'читер', 'бан', 'пермач', 'мут', 'кик', 'репорт', 'скин', 'кейс', 'кооп',
  'сквад', 'ранкед', 'смурф', 'буст', 'твинк', 'мейн', 'нуб', 'нубас', 'задрот', 'пиксель',
  'шрифт', 'макет', 'рендер', 'шейдер', 'фрейм', 'скрипт', 'сниппет', 'инпут', 'селектор',
  'дизайн', 'концепт', 'инсайт', 'фидбэк', 'референс', 'бриф', 'оффер', 'кейс', 'чек',
  'чеклист', 'воркфлоу', 'юзер', 'хэш', 'тег', 'файл', 'папка', 'сервер', 'клиент', 'хост'
]) {
  masc(stem);
}

mascJ('депло');
mascJ('геймпле');
masc('фейл');
masc('сейв');

// Ж.р. -а и -ка
for (const [stem, gp] of [
  ['имб', 'имб'], ['прог', 'прог'], ['телег', 'телег'], ['жиз', 'жиз'], ['тус', 'тус'],
  ['винд', 'винд'], ['видюх', 'видюх'], ['клав', 'клав'], ['таск', 'таск'], ['фич', 'фич'],
  ['мет', 'мет'], ['ульт', 'ульт'], ['либ', 'либ'], ['кук', 'кук'], ['инст', 'инст'],
  ['баз', 'баз'], ['апишк', 'апишек'], ['душнил', 'душнил'], ['чувих', 'чувих'],
  ['ржак', 'ржак'], ['голосовух', 'голосовух'], ['подписот', 'подписот'], ['крипот', 'крипот'],
  ['годнот', 'годнот'], ['милот', 'милот'], ['движух', 'движух']
]) {
  femA(stem, gp);
}

for (const stemNoKa of [
  'альтуш', 'нейрон', 'удалён', 'удален', 'локал', 'фот', 'шмот', 'тян', 'кат',
  'саб', 'ачив', 'ав', 'лич', 'публич', 'впис', 'пикч', 'дем'
]) {
  femKa(stemNoKa);
}
addRuList(['прокся', 'прокси', 'проксю', 'проксей', 'проксях', 'проксям', 'впн', 'впнка', 'впнку', 'впнке']);
addRuList(['ревью', 'ишью', 'лобби', 'пати', 'соло', 'дуо', 'легаси', 'комьюнити', 'сториз', 'сторис', 'рилс', 'рилсы']);

// === 3. ПРИЛАГАТЕЛЬНЫЕ И НАРЕЧИЯ СЛЕНГОВЫЕ (RU) ===
for (const stem of [
  'кринжов', 'вайбов', 'имбов', 'токсичн', 'душн', 'чиллов', 'чилов', 'хайпов', 'топов',
  'годн', 'стремн', 'стрёмн', 'крипов', 'кайфов', 'угарн', 'ржачн', 'фанов', 'лайтов',
  'хардов', 'базированн', 'мемн', 'рофлн', 'рофлящ', 'скамн', 'фейков', 'пруфов',
  'дефолтн', 'рандомн', 'адекватн', 'неадекватн', 'легасн', 'багов', 'глючн', 'лагов',
  'продов', 'тестов', 'локалн', 'ремоутн', 'удаленн', 'удалённ', 'офтопн', 'оффтопн',
  'прикольн', 'крутяков', 'крашев', 'сигмов', 'скуфов', 'нормисн', 'олдскульн', 'ньюскульн',
  'трешов', 'трэшов', 'лампов', 'зачетн', 'зачётн', 'бесяч', 'офигенн', 'афигенн'
]) {
  adj(stem, true);
}

// === 4. ГЛАГОЛЫ СЛЕНГОВЫЕ С ПРИСТАВКАМИ (RU) ===
verbIt('рофл', ['по', 'за', 'про']);
verbIt('чилл', ['по', 'за', 'от']);
verbIt('чиль', []); // чилить / почилил
verbIt('чил', ['по', 'за', 'от']);
verbIt('душн', ['за', 'на', 'от']);
verbIt('флекс', ['по', 'за']);
verbIt('фейл', ['за', 'с', 'на']);
verbIt('скам', ['за', 'по', 'на', 'раз']);
verbIt('хайп', ['по', 'за', 'на']);
verbIt('форс', ['за', 'по', 'про']);
verbIt('булл', ['за', 'по']);
verbIt('хейт', ['по', 'за']);
verbIt('агр', ['по', 'за', 'с', 'на']);
verbIt('краш', ['по', 'за', 'в']);
verbIt('шиппер', ['за', 'по']);
verbIt('газлайт', ['за', 'по']);
verbIt('гост', ['за', 'по']);
verbIt('спойлер', ['за', 'на', 'про']);
verbIt('пруф', ['по', 'за']);
verbIt('шар', ['про', 'по', 'за']);
verbIt('чек', ['по', 'за', 'про']); // also verbAt below
verbIt('гугл', ['по', 'за', 'на']);
verbIt('депло', []); // handle deplo- below cleanly
addRuList([
  'деплоить', 'деплою', 'деплоишь', 'деплоит', 'деплоим', 'деплоите', 'деплоят', 'деплоил', 'деплоила', 'деплоили',
  'задеплоить', 'задеплою', 'задеплоишь', 'задеплоит', 'задеплоим', 'задеплоят', 'задеплоил', 'задеплоила', 'задеплоили',
  'передеплоить', 'передеплоил', 'передеплоили', 'отдеплоить', 'отдеплоил'
]);
verbIt('релиз', ['за', 'по', 'вы']);
verbIt('коммит', ['за', 'по', 'на']);
verbIt('пуш', ['за', 'по', 'вы']);
verbIt('пулл', ['с', 'за', 'по']);
verbIt('мерж', ['за', 'с', 'по']);
verbIt('мёрдж', ['за', 'с']);
verbIt('ребейз', ['от', 'за', 'пере']);
verbIt('апрув', ['за', 'по', 'от']);
verbIt('фикс', ['по', 'за', 'ис']);
verbIt('рефактор', ['от', 'по', 'за', 'пере']);
verbIt('дебаж', ['по', 'от', 'за']);
verbIt('лог', ['за', 'по']);
verbIt('тест', ['по', 'за', 'про', 'от']);
verbIt('билд', ['с', 'за', 'по', 'пере']);
verbIt('конфиг', ['на', 'с', 'по']);
verbIt('парс', ['рас', 'с', 'на', 'по']);
verbIt('бэкап', ['за', 'с', 'по']);
verbIt('рендер', ['от', 'за', 'пере', 'по']);
verbIt('ребут', ['пере', 'за']);
verbIt('баг', ['за', 'на']);
verbIt('глюч', ['за', 'по']);
verbIt('руин', ['за', 'на', 'с']);
verbIt('фид', ['на', 'за', 'по']);
verbIt('фарм', ['на', 'за', 'по']);
verbIt('гринд', ['на', 'за', 'по']);
verbIt('крафт', ['с', 'на', 'по']);
verbIt('нерф', ['по', 'за']);
verbIt('бафф', ['по', 'за', 'на']);
verbIt('хил', ['по', 'от', 'за', 'вы']);
verbIt('танч', ['по', 'от', 'за']);
verbIt('бан', ['за', 'по', 'раз']);
verbIt('мут', ['за', 'раз', 'по']);
verbIt('стрим', ['по', 'за', 'на']);
verbIt('донат', ['за', 'на', 'по']);
verbIt('репост', ['за', 'с', 'по']);
verbIt('тренд', ['за']);
verbIt('флуд', ['на', 'по', 'за']);
verbIt('спам', ['на', 'за', 'по']);
verbIt('тролл', ['по', 'за']);

verbAt('чек', ['по', 'за', 'про']);
verbAt('лут', ['за', 'на', 'по']);
verbAt('лаг', ['за', 'по']);
verbAt('юза', ['по', 'за', 'ис']);
addRuList(['юзать', 'юзаю', 'юзаешь', 'юзает', 'юзаем', 'юзаете', 'юзают', 'юзал', 'юзала', 'юзали', 'юзай',
  'поюзать', 'поюзаю', 'поюзал', 'поюзала', 'поюзали', 'заюзать', 'заюзал', 'заюзали']);
verbAt('залип', ['по']);
addRuList(['мокать', 'мокаю', 'мокает', 'мокаем', 'мокают', 'мокал', 'мокали', 'замокать', 'замокал', 'замокали']);
verbAt('пинг', ['по']);
verbAt('лайк', ['по', 'за']);
verbAt('бафф', ['по', 'за']);
verbAt('кик', ['за', 'по']);
verbAt('дроп', ['за', 'по', 'с']);
verbAt('клатч', ['за', 'по']);
verbAt('рейд', ['по', 'за']);

verbNut('кринжа', ['с', 'по']);
verbNut('хайпа', ['по', 'за']);
verbNut('рофла', []);
verbNut('ор', []);
verbNut('лайк', ['по', 'за']);
verbNut('репост', ['по', 'за']);
verbNut('тег', ['по', 'за']);
verbNut('пинга', ['по', 'за']);
verbNut('маяк', ['по']);
verbNut('кик', ['за', 'вы']);
verbNut('мут', ['за']);
verbNut('бан', ['за']);
verbNut('лив', ['с', 'за', 'по']);
verbNut('дроп', ['с', 'за']);
verbNut('мерж', ['с', 'за']);
verbNut('пуш', ['за', 'по']);
verbNut('фикс', ['по', 'за']);
verbNut('бафф', ['по', 'за']);
verbNut('нерф', ['по', 'за']);
verbNut('залип', []);
verbNut('тильта', ['за', 'по']);

verbOvat('тильт', ['за', 'по']);
verbOvat('хайп', ['по', 'за']);
verbOvat('логир', ['за', 'про', 'на']);
verbOvat('дебаг', []);
verbOvat('ревью', []);

addRuList([
  'ливать', 'ливаю', 'ливаешь', 'ливает', 'ливаем', 'ливают', 'ливал', 'ливала', 'ливали',
  'слить', 'сливаю', 'сливает', 'слил', 'слила', 'слили',
  'ревьюить', 'ревьюю', 'ревьюит', 'ревьюил', 'ревьюили', 'отревьюить', 'отревьюил', 'отревьюили', 'поревьюить',
  'раньше', 'щас'
]);

// === 5. АНГЛИЙСКИЙ СЛЕНГ, СОКРАЩЕНИЯ, ГЕЙМИНГ И DEV (EN) ===
addEnList([
  // Акронимы и чат-сокращения
  'idk', 'imo', 'imho', 'tbh', 'ngl', 'btw', 'nvm', 'brb', 'afk', 'gtg', 'ttyl', 'wyd', 'hmu',
  'fyi', 'asap', 'tldr', 'fomo', 'yolo', 'goat', 'goated', 'lmao', 'lmfao', 'rofl', 'lol', 'kek',
  'omg', 'wtf', 'wth', 'smh', 'ikr', 'afaik', 'iirc', 'irl', 'dms', 'nsfw', 'sfw', 'rn', 'af',
  'fr', 'ong', 'nocap', 'cap', 'bruh', 'bro', 'sis', 'fam', 'bestie', 'homie', 'dawg', 'dude',
  'lowkey', 'highkey', 'deadass', 'finna', 'gonna', 'wanna', 'gotta', 'kinda', 'sorta', 'dunno',
  'lemme', 'gimme', 'yall', 'aint', 'nah', 'yep', 'yup', 'nope', 'aight', 'alr', 'thx', 'tysm',
  'pls', 'plz', 'sry', 'mb', 'np', 'yw', 'gg', 'ggwp', 'glhf', 'ez', 'wp', 'nt', 'ns', 'hf',
  'lgtm', 'wip', 'eta', 'eod', 'ooo', 'wfh', 'pto', 'rsvp', 'diy', 'faq', 'pov', 'tmi', 'icymi',
  'mcm', 'wcw', 'tbt', 'fbf', 'smol', 'chonky', 'doggo', 'pupper', 'kiddo', 'normie', 'newbie',
  'noob', 'noobs', 'pwned', 'rekt', 'poggers', 'pog', 'copium', 'hopium', 'gigachad', 'rizz',
  'rizzler', 'delulu', 'bussin', 'sheesh', 'oof', 'yikes', 'welp', 'whoa', 'woah', 'meh',
  'yeet', 'yeeted', 'simp', 'simps', 'simping', 'simped', 'cringe', 'cringey', 'cringy', 'sussy',
  'sus', 'vibey', 'vibing', 'vibed', 'vibe', 'vibes', 'based', 'unbased', 'ratioed', 'ghosted',
  'ghosting', 'gaslight', 'gaslighting', 'gaslit', 'gatekeep', 'gatekeeping', 'slay', 'slayed',
  'slaying', 'bet', 'sayless', 'valid', 'banger', 'bangers', 'mid', 'trash', 'pepega', 'monkas',
  'kap', 'kappa', 'omw', 'otw', 'jk', 'jfc', 'tfw', 'mfw', 'ftw', 'fwiw', 'iykyk', 'wdym', 'wywh',
  'atm', 'tba', 'tbd', 'bff', 'bffs', 'ily', 'ilysm', 'gn', 'gm', 'gnight', 'hiya', 'howdy', 'sup',
  // Гейминг EN
  'nerf', 'nerfs', 'nerfed', 'nerfing', 'buff', 'buffs', 'buffed', 'buffing', 'oneshot', 'twoshot',
  'headshot', 'crit', 'crits', 'critting', 'proc', 'procs', 'procced', 'proccing', 'aggro', 'aoe',
  'dps', 'hps', 'tps', 'fps', 'ping', 'lag', 'lags', 'lagged', 'lagging', 'laggy', 'desync',
  'grief', 'griefing', 'griefer', 'griefers', 'smurf', 'smurfs', 'smurfing', 'smurfed', 'tilt',
  'tilted', 'tilting', 'carry', 'carries', 'carried', 'carrying', 'feed', 'feeding', 'feeder',
  'int', 'inting', 'inted', 'kiting', 'kited', 'kite', 'gank', 'ganks', 'ganked', 'ganking',
  'respawn', 'respawns', 'respawned', 'respawning', 'loot', 'loots', 'looted', 'looting',
  'grind', 'grinds', 'grinding', 'farm', 'farms', 'farmed', 'farming', 'quest', 'quests',
  'dungeon', 'dungeons', 'raid', 'raids', 'raiding', 'raider', 'clutch', 'clutched', 'clutching',
  'pvp', 'pve', 'mmo', 'mmorpg', 'rpg', 'coop', 'ranked', 'unranked', 'elo', 'mmr', 'matchmaking',
  'hitbox', 'hitboxes', 'speedrun', 'speedruns', 'speedrunning', 'speedrunner', 'playthrough',
  // Dev / IT / AI EN
  'devops', 'gitops', 'mlops', 'finops', 'monorepo', 'monorepos', 'polyrepo', 'microservice',
  'microservices', 'vibecoding', 'agentic', 'subagent', 'subagents', 'llm', 'llms', 'vllm',
  'rag', 'rlhf', 'finetune', 'finetuning', 'finetuned', 'pretrain', 'pretrained', 'tokenization',
  'tokenizer', 'embeddings', 'kvcache', 'k8s', 'kubectl', 'helm', 'terraform', 'ansible',
  'docker', 'dockerfile', 'devcontainers', 'webpack', 'vite', 'rollup', 'esbuild', 'turbopack',
  'eslint', 'prettier', 'tsconfig', 'biome', 'pnpm', 'yarn', 'bun', 'deno', 'nodejs',
  'svelte', 'sveltekit', 'nextjs', 'nuxt', 'remix', 'astro', 'tailwind', 'tailwindcss',
  'prisma', 'drizzle', 'supabase', 'vercel', 'netlify', 'cloudflare', 'postgres', 'postgresql',
  'redis', 'memcached', 'kafka', 'rabbitmq', 'graphql', 'trpc', 'grpc', 'protobuf', 'openapi',
  'swagger', 'oauth', 'jwt', 'oidc', 'cors', 'csrf', 'xss', 'sqli', 'regex', 'stdin', 'stdout',
  'stderr', 'cli', 'tui', 'gui', 'sdk', 'api', 'apis', 'webhook', 'webhooks', 'cron', 'cronjob',
  'linter', 'linters', 'linting', 'typecheck', 'typechecking', 'hotfix', 'hotfixes', 'changelog',
  'roadmap', 'backlog', 'standup', 'standups', 'retro', 'kanban', 'sprint', 'sprints', 'async',
  'sync', 'rebase', 'rebased', 'rebasing', 'cherrypick', 'hotreload', 'localhost', 'readme',
  'dotfiles', 'systemd', 'nginx', 'caddy', 'traefik', 'ssh', 'scp', 'rsync', 'curl', 'jq', 'fzf'
]);

// Сохраняем существующие словоформы при повторной генерации словаря.
addRuList(['ноушн', 'омг', 'плз', 'телеграм']);
addEnList(['await', 'hashmap', 'kubernetes', 'mutex', 'npm']);

const out = {
  ru: Array.from(ruSet).sort(),
  en: Array.from(enSet).sort()
};

fs.writeFileSync(OUT_PATH, JSON.stringify(out), 'utf8');
const total = out.ru.length + out.en.length;
const bytes = fs.statSync(OUT_PATH).size;
console.log(
  `Generated ${OUT_PATH}: ${total} slang forms (RU: ${out.ru.length}, EN: ${out.en.length}), ${(bytes / 1024).toFixed(1)} KB`
);
