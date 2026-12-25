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
