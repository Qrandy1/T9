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
