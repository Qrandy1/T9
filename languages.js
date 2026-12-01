(function (root) {
  'use strict';

  function buildKeyboardPositions(rows, rowOffsets) {
    const pos = Object.create(null);
    const offsets = Array.isArray(rowOffsets) ? rowOffsets : [0, 0.25, 0.75];
    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r];
      const offset = offsets[r] || 0;
      for (let c = 0; c < row.length; c += 1) {
        pos[row[c]] = [r, c + offset];
      }
    }
    return pos;
  }

  function buildCharMap(sourceStr, targetStr) {
    const map = Object.create(null);
    const len = Math.min(sourceStr.length, targetStr.length);
    for (let i = 0; i < len; i += 1) {
      map[sourceStr[i]] = targetStr[i];
    }
    return map;
  }

  const QWERTY_LOWER = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  const QWERTY_UPPER = 'QWERTYUIOP{}ASDFGHJKL:"ZXCVBNM<>~';
  const YCUKEN_LOWER = 'йцукенгшщзхъфывапролджэячсмитьбюё';
  const YCUKEN_UPPER = 'ЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮЁ';

  /**
   * Реестр языковых пакетов.
   * Чтобы добавить новый язык:
   * 1. Поместите частотный словарь вида "<слово> <частота>" в папку data/.
   * 2. Добавьте описание языка в массив RAW_LANGUAGES ниже.
   */
  const RAW_LANGUAGES = [
    {
      id: 'ru',
      name: 'Русский',
      shortLabel: 'RU',
      dictPath: 'data/ru_dict.txt.gz',
      enabledByDefault: true,
      lowerLetters: 'а-яё',
      upperLetters: 'А-ЯЁ',
      wordPattern: /^(?:[абвжикосуя]|[а-яё]{2,}(?:-[а-яё]{2,})*|[а-яё]-(?:[а-яё]{2,}))$/,
      keyboardRows: ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю'],
      keyAliases: { 'ё': 'е' },
      foldMap: { 'ё': 'е' },
      ambiguousFoldForms: [
        'все', 'села', 'небо', 'мел', 'слез', 'падеж', 'осел', 'берет', 'ведро',
        'передохнем', 'узнаем', 'признаем', 'отдаем', 'продаем', 'достаем', 'встаем',
        'передаем', 'издаем', 'создаем', 'предаем', 'совершенный', 'совершенен',
        'вес', 'лес', 'лет', 'тем', 'чем', 'нет'
      ],
      curatedStrictFoldForms: [
        'ёжик', 'ёж', 'ёлка', 'ещё', 'лёд', 'мёд', 'слёзы', 'звёзды', 'самолёт',
        'вертолёт', 'ребёнок', 'чёрный', 'жёлтый', 'зелёный', 'тёплый', 'тяжёлый',
        'дешёвый', 'актёр', 'костёр', 'щётка', 'тётя', 'отчёт', 'счёт', 'расчёт',
        'придёт', 'идёт', 'найдёт', 'живёт', 'даёт', 'приём', 'подъём', 'объём',
        'всё-таки'
      ],
      layoutSwitchTarget: 'en',
      layoutLowerMap: buildCharMap(YCUKEN_LOWER, QWERTY_LOWER),
      layoutUpperMap: buildCharMap(YCUKEN_UPPER, QWERTY_UPPER),
      layoutExtraMatchChars: ''
    },
    {
      id: 'en',
      name: 'English',
      shortLabel: 'EN',
      dictPath: 'data/en_dict.txt.gz',
      enabledByDefault: true,
      allowApostrophe: true,
      lowerLetters: 'a-z',
      upperLetters: 'A-Z',
      wordPattern: /^(?:[ai]|[a-z]{2,}(?:-[a-z]{2,})*(?:'[a-z]+)?|[a-z]+'[a-z]+)$/,
      keyboardRows: ['qwertyuiop[]', "asdfghjkl;'", 'zxcvbnm,.'],
      keyAliases: {},
      foldMap: null,
      ambiguousFoldForms: [],
      curatedStrictFoldForms: [],
      layoutSwitchTarget: 'ru',
      layoutLowerMap: buildCharMap(QWERTY_LOWER, YCUKEN_LOWER),
      layoutUpperMap: buildCharMap(QWERTY_UPPER, YCUKEN_UPPER),
      layoutExtraMatchChars: "\\[\\];',.`~{}:\"<>",
      isDefaultFallback: false
    }
  ];

  const T9_LANGUAGES = RAW_LANGUAGES.map((spec) => {
    const keyPositions = buildKeyboardPositions(spec.keyboardRows || [], spec.rowOffsets);
    if (spec.keyAliases && typeof spec.keyAliases === 'object') {
      const aliasKeys = Object.keys(spec.keyAliases);
      for (let i = 0; i < aliasKeys.length; i += 1) {
        const alias = aliasKeys[i];
        const base = spec.keyAliases[alias];
        if (keyPositions[base]) {
          keyPositions[alias] = keyPositions[base];
        }
      }
    }

    const bothLetters = `${spec.lowerLetters || ''}${spec.upperLetters || ''}`;
    const allowApostrophe = Boolean(spec.allowApostrophe);
    const joinChars = allowApostrophe ? "[-']" : '-';
    const wordPattern =
      spec.wordPattern && typeof spec.wordPattern.test === 'function'
        ? spec.wordPattern
        : new RegExp(`^[${spec.lowerLetters}]{2,}(?:${joinChars}[${spec.lowerLetters}]{2,})*$`);

    const singleLangLowerRe = new RegExp(
      `^[${spec.lowerLetters}]+(?:${joinChars}[${spec.lowerLetters}]+)*$`
    );
    const singleLangAnyRe = new RegExp(`[${bothLetters}]`);
    const singleLangLayoutTokensRe = new RegExp(
      `[${bothLetters}${spec.layoutExtraMatchChars || ''}]`,
      'g'
    );

    const foldMap = spec.foldMap && typeof spec.foldMap === 'object' ? { ...spec.foldMap } : null;
    const foldKeys = foldMap ? Object.keys(foldMap) : [];
    const foldRe = foldKeys.length > 0 ? new RegExp(`[${foldKeys.join('')}]`, 'g') : null;

    const layoutFullMap = spec.layoutLowerMap
      ? { ...(spec.layoutLowerMap || {}), ...(spec.layoutUpperMap || {}) }
      : null;

    return {
      ...spec,
      bothLetters,
      allowApostrophe,
      wordPattern,
      singleLangLowerRe,
      singleLangAnyRe,
      singleLangLayoutTokensRe,
      keyPositions,
      foldMap,
      foldRe,
      ambiguousFoldSet: new Set(spec.ambiguousFoldForms || []),
      curatedStrictFoldForms: Array.isArray(spec.curatedStrictFoldForms)
        ? spec.curatedStrictFoldForms.slice()
        : [],
      layoutFullMap
    };
  });

  const T9_LANGUAGE_MAP = Object.create(null);
  const T9_DEFAULT_ENABLED_LANGUAGES = [];
  for (let i = 0; i < T9_LANGUAGES.length; i += 1) {
    const lang = T9_LANGUAGES[i];
    T9_LANGUAGE_MAP[lang.id] = lang;
    if (lang.enabledByDefault !== false) {
      T9_DEFAULT_ENABLED_LANGUAGES.push(lang.id);
    }
  }
  if (T9_DEFAULT_ENABLED_LANGUAGES.length === 0 && T9_LANGUAGES.length > 0) {
    T9_DEFAULT_ENABLED_LANGUAGES.push(T9_LANGUAGES[0].id);
  }

  function normalizeEnabledLanguages(rawList) {
    if (!Array.isArray(rawList)) {
      return T9_DEFAULT_ENABLED_LANGUAGES.slice();
    }
    const clean = [];
    const seen = new Set();
    for (let i = 0; i < rawList.length; i += 1) {
      const id = String(rawList[i] || '').trim().toLowerCase();
      if (id && Object.prototype.hasOwnProperty.call(T9_LANGUAGE_MAP, id) && !seen.has(id)) {
        seen.add(id);
        clean.push(id);
      }
    }
    return clean.length > 0 ? clean : T9_DEFAULT_ENABLED_LANGUAGES.slice();
  }

  function getActiveLanguages(enabledIds) {
    const ids = normalizeEnabledLanguages(enabledIds);
    const list = [];
    for (let i = 0; i < ids.length; i += 1) {
      const lang = T9_LANGUAGE_MAP[ids[i]];
      if (lang) list.push(lang);
    }
    return list;
  }

  function buildCombinedPatterns(langList) {
    const langs = Array.isArray(langList) && langList.length > 0 ? langList : T9_LANGUAGES;
    let lowerClass = '';
    let bothClass = '';
    let hasApostrophe = false;
    const learnableBranches = [];

    for (let i = 0; i < langs.length; i += 1) {
      const lang = langs[i];
      lowerClass += lang.lowerLetters || '';
      bothClass += lang.bothLetters || '';
      if (lang.allowApostrophe) {
        hasApostrophe = true;
      }
      if (lang.lowerLetters) {
        const join = lang.allowApostrophe ? "[-']" : '-';
        learnableBranches.push(`[${lang.lowerLetters}]+(?:${join}[${lang.lowerLetters}]+)*`);
      }
    }

    const joinCls = hasApostrophe ? "[-']" : '-';

    return {
      lowerClass,
      bothClass,
      hasApostrophe,
      letterStartRe: new RegExp(`^[${bothClass}]`),
      singleLowerLetterRe: new RegExp(`^[${lowerClass}]$`),
      pureWordRe: new RegExp(`^[${bothClass}]+(?:${joinCls}[${bothClass}]+)*$`),
      learnableWordRe: new RegExp(`^(?:${learnableBranches.join('|')})$`),
      wordTailRe: new RegExp(
        `^(?:[${bothClass}]+(?:${joinCls}[${bothClass}]+)*|${joinCls}[${bothClass}]+(?:${joinCls}[${bothClass}]+)*)`
      ),
      afterSpaceWordRe: new RegExp(`([${bothClass}]+(?:${joinCls}[${bothClass}]+)*)[ \\t]$`),
      prevWordRe: new RegExp(`([${bothClass}]+(?:${joinCls}[${bothClass}]+)*)[ \\t]+$`)
    };
  }

  function convertByLanguageMap(text, map) {
    if (!map) return null;
    let out = '';
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      const mapped = map[ch];
      if (!mapped) return null;
      out += mapped;
    }
    return out;
  }

  root.T9_LANGUAGE_REGISTRY = {
    languages: T9_LANGUAGES,
    languageMap: T9_LANGUAGE_MAP,
    defaultEnabledLanguages: T9_DEFAULT_ENABLED_LANGUAGES,
    normalizeEnabledLanguages,
    getActiveLanguages,
    buildCombinedPatterns,
    convertByLanguageMap
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
