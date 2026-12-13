function loadStarterBigrams() {
  if (starterBigramsPromise) {
    return starterBigramsPromise;
  }

  starterBigramsPromise = (async () => {
    if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
      return;
    }
    try {
      const fetchJson = async (relPath) => {
        try {
          const resp = await fetch(chrome.runtime.getURL(relPath));
          if (!resp.ok) return null;
          return await resp.json();
        } catch (_) {
          return null;
        }
      };

      const [rawBi, rawTri] = await Promise.all([
        fetchJson('data/bigrams.json'),
        fetchJson(STARTER_TRIGRAMS_PATH)
      ]);

      if (rawBi && typeof rawBi === 'object') {
        const byPrev = new Map();
        const byNorm = new Map();
        for (const rawPrev of Object.keys(rawBi)) {
          const list = rawBi[rawPrev];
          if (!Array.isArray(list) || list.length === 0) continue;
          const prev = rawPrev.trim().toLowerCase();
          if (!prev) continue;
          const cleanNexts = [];
          for (let i = 0; i < list.length; i += 1) {
            const w = String(list[i] || '').trim().toLowerCase();
            if (w && !cleanNexts.includes(w)) {
              cleanNexts.push(w);
            }
          }
          if (cleanNexts.length === 0) continue;
          byPrev.set(prev, cleanNexts);
          const normPrev = normalizeForSearch(prev);
          if (normPrev !== prev && !byNorm.has(normPrev)) {
            byNorm.set(normPrev, cleanNexts);
          }
        }
        starterBigramsByPrev = byPrev;
        starterBigramsByNorm = byNorm;
      }

      if (rawTri && typeof rawTri === 'object') {
        const triByPair = new Map();
        const triByNorm = new Map();
        for (const rawKey of Object.keys(rawTri)) {
          const list = rawTri[rawKey];
          if (!Array.isArray(list) || list.length === 0) continue;
          const parts = String(rawKey || '').split('\t');
          if (parts.length !== 2) continue;
          const w1 = parts[0].trim().toLowerCase();
          const w2 = parts[1].trim().toLowerCase();
          if (!w1 || !w2) continue;
          const cleanNexts = [];
          for (let i = 0; i < list.length; i += 1) {
            const w = String(list[i] || '').trim().toLowerCase();
            if (w && !cleanNexts.includes(w)) {
              cleanNexts.push(w);
            }
          }
          if (cleanNexts.length === 0) continue;
          const pairKey = `${w1}\t${w2}`;
          triByPair.set(pairKey, cleanNexts);
          const nw1 = normalizeForSearch(w1);
          const nw2 = normalizeForSearch(w2);
          if (nw1 !== w1 || nw2 !== w2) {
            const normKey = `${nw1}\t${nw2}`;
            if (!triByNorm.has(normKey)) {
              triByNorm.set(normKey, cleanNexts);
            }
          }
        }
        starterTrigramsByPair = triByPair;
        starterTrigramsByNorm = triByNorm;
      }

      debugLog(
        `[T9] Стартовые N-граммы загружены: биграмм ${starterBigramsByPrev.size}, триграмм ${starterTrigramsByPair.size}`
      );
    } catch (err) {
      debugError('Не удалось загрузить starter bigrams/trigrams:', err);
    }
  })();

  return starterBigramsPromise;
}

async function fetchModernDictOverlay() {
  if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
    return null;
  }
  try {
    const resp = await fetch(chrome.runtime.getURL(MODERN_DICT_PATH));
    if (!resp.ok) return null;
    const raw = await resp.json();
    return raw && typeof raw === 'object' ? raw : null;
  } catch (_) {
    return null;
  }
}

function loadSlangDict() {
  if (slangDictPromise) {
    return slangDictPromise;
  }

  slangDictPromise = (async () => {
    if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
      return;
    }
    try {
      const resp = await fetch(chrome.runtime.getURL(SLANG_DICT_PATH));
      if (!resp.ok) return;
      const raw = await resp.json();
      if (!raw || typeof raw !== 'object') return;
      const nextExact = new Set();
      const nextNorm = new Set();
      for (const langKey of Object.keys(raw)) {
        const list = raw[langKey];
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i += 1) {
          const w = String(list[i] || '').trim().toLowerCase();
          if (!w || w.length < 2) continue;
          nextExact.add(w);
          const norm = normalizeForSearch(w);
          if (norm) nextNorm.add(norm);
        }
      }
      slangWordsSet = nextExact;
      slangWordsNormSet = nextNorm;
      debugLog(`[T9] Словарь разговорного сленга загружен: ${slangWordsSet.size} форм`);
    } catch (err) {
      debugError('Не удалось загрузить словарь сленга:', err);
    }
  })();

  return slangDictPromise;
}

function parseNgramTargetList(targetsStr, lang) {
  const out = [];
  const strLen = targetsStr ? targetsStr.length : 0;
  let pos = 0;
  while (pos < strLen) {
    let commaIdx = targetsStr.indexOf(',', pos);
    if (commaIdx === -1) commaIdx = strLen;
    if (commaIdx > pos) {
      let segEnd = commaIdx;
      const colonIdx = targetsStr.lastIndexOf(':', commaIdx - 1);
      let freq = 1;
      if (colonIdx >= pos) {
        segEnd = colonIdx;
        let f = 0;
        let allDigits = colonIdx + 1 < commaIdx;
        for (let k = colonIdx + 1; k < commaIdx; k += 1) {
          const d = targetsStr.charCodeAt(k) - 48;
          if (d < 0 || d > 9) {
            allDigits = false;
            break;
          }
          f = f * 10 + d;
        }
        freq = (allDigits ? f : Number(targetsStr.slice(colonIdx + 1, commaIdx))) || 1;
      }
      while (pos < segEnd && targetsStr.charCodeAt(pos) <= 32) pos += 1;
      while (segEnd > pos && targetsStr.charCodeAt(segEnd - 1) <= 32) segEnd -= 1;
      if (segEnd > pos) {
        let word = targetsStr.slice(pos, segEnd);
        for (let k = 0; k < word.length; k += 1) {
          const c = word.charCodeAt(k);
          if ((c >= 65 && c <= 90) || (c >= 1040 && c <= 1071) || c === 1025) {
            word = word.toLowerCase();
            break;
          }
        }
        const norm = normalizeForSearch(word);
        const entry = norm !== word ? { word, norm, freq, lang } : { word, freq, lang };
        out.push(entry);
      }
    }
    pos = commaIdx + 1;
  }
  return out;
}

function appendNgramEntriesToMap(map, key, entries) {
  if (!key || !entries || entries.length === 0) return;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, entries);
    return;
  }
  const merged = existing.concat(entries);
  merged.sort((a, b) => b.freq - a.freq);
  map.set(key, merged);
}

function parseCorpusNgramsText(text) {
  const biByPrev = new Map();
  const biByNorm = new Map();
  const triByPair = new Map();
  const triByNorm = new Map();
  let biPairs = 0;
  let triPairs = 0;

  if (typeof text === 'string' && text.length > 0) {
    let start = 0;
    const len = text.length;
    while (start < len) {
      let end = text.indexOf('\n', start);
      if (end === -1) end = len;
      let lineEnd = end;
      if (lineEnd > start && text.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1;
      const lineStart = start;
      start = end + 1;
      if (lineStart >= lineEnd || text.charCodeAt(lineStart) === 35) continue; // '#'

      const t1 = text.indexOf('\t', lineStart);
      if (t1 === -1 || t1 >= lineEnd) continue;
      const kind = text.slice(lineStart, t1);
      const t2 = text.indexOf('\t', t1 + 1);
      if (t2 === -1 || t2 >= lineEnd) continue;
      const lang = text.slice(t1 + 1, t2);
      const t3 = text.indexOf('\t', t2 + 1);
      if (t3 === -1 || t3 >= lineEnd) continue;

      if (kind === 'B') {
        const prev = text.slice(t2 + 1, t3).trim().toLowerCase();
        const entries = parseNgramTargetList(text.slice(t3 + 1, lineEnd), lang);
        if (!prev || entries.length === 0) continue;
        biPairs += entries.length;
        appendNgramEntriesToMap(biByPrev, prev, entries);
        const normPrev = normalizeForSearch(prev);
        if (normPrev !== prev) {
          appendNgramEntriesToMap(biByNorm, normPrev, entries);
        }
      } else if (kind === 'T') {
        const t4 = text.indexOf('\t', t3 + 1);
        if (t4 === -1 || t4 >= lineEnd) continue;
        const w1 = text.slice(t2 + 1, t3).trim().toLowerCase();
        const w2 = text.slice(t3 + 1, t4).trim().toLowerCase();
        const entries = parseNgramTargetList(text.slice(t4 + 1, lineEnd), lang);
        if (!w1 || !w2 || entries.length === 0) continue;
        triPairs += entries.length;
        const pairKey = `${w1}\t${w2}`;
        appendNgramEntriesToMap(triByPair, pairKey, entries);
        const nw1 = normalizeForSearch(w1);
        const nw2 = normalizeForSearch(w2);
        if (nw1 !== w1 || nw2 !== w2) {
          appendNgramEntriesToMap(triByNorm, `${nw1}\t${nw2}`, entries);
        }
      }
    }
  }

  corpusBigramsByPrev = biByPrev;
  corpusBigramsByNorm = biByNorm;
  corpusTrigramsByPair = triByPair;
  corpusTrigramsByNorm = triByNorm;
  corpusBigramPairsCount = biPairs;
  corpusTrigramPairsCount = triPairs;
}

async function readNgramsCacheFromIDB(cacheKey) {
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (val && val.schema === NGRAMS_CACHE_SCHEMA && typeof val.text === 'string' && val.text.length > 0) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeNgramsCacheToIDB(cacheKey, text, compressedBytes) {
  const db = await openIndexCacheDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(INDEX_CACHE_STORE_NAME).put({
        cacheKey,
        schema: NGRAMS_CACHE_SCHEMA,
        text,
        compressedBytes: Number(compressedBytes) || 0,
        savedAt: Date.now()
      });
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve(true);
      };
      tx.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(false);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(false);
    }
  });
}

function loadCorpusNgrams() {
  if (corpusNgramsPromise) {
    return corpusNgramsPromise;
  }

  corpusNgramsPromise = (async () => {
    if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
      return;
    }
    try {
      const cached = await readNgramsCacheFromIDB(NGRAMS_CACHE_KEY);
      if (cached && cached.text) {
        corpusNgramsBytes = Number(cached.compressedBytes) || 0;
        parseCorpusNgramsText(cached.text);
        debugLog(
          `[T9] Корпус N-грамм из IDB: биграмм ${corpusBigramsByPrev.size} (${corpusBigramPairsCount}), триграмм ${corpusTrigramsByPair.size} (${corpusTrigramPairsCount})`
        );
        return;
      }

      const item = await fetchDictionaryText(NGRAMS_PATH);
      if (!item || !item.text) return;
      corpusNgramsBytes = Number(item.compressedBytes) || 0;
      parseCorpusNgramsText(item.text);
      writeNgramsCacheToIDB(NGRAMS_CACHE_KEY, item.text, corpusNgramsBytes).catch(() => {});
      debugLog(
        `[T9] Корпус N-грамм загружен: биграмм ${corpusBigramsByPrev.size} (${corpusBigramPairsCount}), триграмм ${corpusTrigramsByPair.size} (${corpusTrigramPairsCount})`
      );
    } catch (err) {
      debugError('Не удалось загрузить корпус N-грамм:', err);
    }
  })();

  return corpusNgramsPromise;
}

async function fetchDictionaryText(dictPath) {
  const url = chrome.runtime.getURL(dictPath);
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch dictionary (${dictPath}): ${resp.status}`);
  }
  if (dictPath.endsWith('.gz')) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('DecompressionStream("gzip") is not supported in this runtime');
    }
    if (typeof resp.arrayBuffer === 'function') {
      const buf = await resp.arrayBuffer();
      const gzStream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      const text = await new Response(gzStream).text();
      return { text, compressedBytes: buf ? buf.byteLength || 0 : 0 };
    }
    const gzStream = resp.body.pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(gzStream).text();
    return { text, compressedBytes: text.length };
  }
  const text = await resp.text();
  return {
    text,
    compressedBytes: typeof TextEncoder === 'function' ? new TextEncoder().encode(text).byteLength : text.length
  };
}

function decodeUtf8Bytes(bytes) {
  if (!bytes || bytes.length === 0) return '';
  if (typeof TextDecoder === 'function') {
    return new TextDecoder('utf-8').decode(bytes);
  }
  // Фоллбэк для VM-сред без глобального TextDecoder (без ConsString-аллокаций)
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

function parseSemanticEmbeddingsBuffer(rawBuf) {
  if (!rawBuf || typeof rawBuf.byteLength !== 'number') return null;
  const hasBacking = rawBuf.buffer && typeof rawBuf.byteOffset === 'number';
  const ab = hasBacking ? rawBuf.buffer : rawBuf;
  const baseOffset = hasBacking ? rawBuf.byteOffset : 0;
  const byteLength = rawBuf.byteLength;
  const HEADER_SIZE = 20;
  if (byteLength < HEADER_SIZE) return null;

  const dv = new DataView(ab, baseOffset, byteLength);
  // Magic: 'T9EB'
  if (
    dv.getUint8(0) !== 84 ||
    dv.getUint8(1) !== 57 ||
    dv.getUint8(2) !== 69 ||
    dv.getUint8(3) !== 66
  ) {
    return null;
  }
  const version = dv.getUint16(4, true);
  const dim = dv.getUint16(6, true);
  const ruCount = dv.getInt32(8, true);
  const enCount = dv.getInt32(12, true);
  const wordsByteLen = dv.getInt32(16, true);
  const totalCount = ruCount + enCount;
  if (
    version !== 1 ||
    dim <= 0 ||
    dim > 256 ||
    ruCount < 0 ||
    enCount < 0 ||
    wordsByteLen < 0 ||
    totalCount <= 0 ||
    HEADER_SIZE + wordsByteLen + totalCount * dim !== byteLength
  ) {
    return null;
  }

  const wordsText = decodeUtf8Bytes(new Uint8Array(ab, baseOffset + HEADER_SIZE, wordsByteLen));
  const words = new Array(totalCount);
  const ruIndexMap = new Map();
  const enIndexMap = new Map();
  const ruP1Temp = new Map();
  const ruP2Temp = new Map();
  const enP1Temp = new Map();
  const enP2Temp = new Map();
  const P1_CAP = 140;
  const P2_CAP = 160;

  function addPrefixBucket(map, key, idx, cap) {
    if (!key) return;
    let list = map.get(key);
    if (!list) {
      map.set(key, [idx]);
    } else if (list.length < cap) {
      list.push(idx);
    }
  }

  let pos = 0;
  let rowIdx = 0;
  const textLen = wordsText.length;
  while (rowIdx < totalCount && pos <= textLen) {
    let nl = wordsText.indexOf('\n', pos);
    if (nl === -1) nl = textLen;
    const word = wordsText.slice(pos, nl);
    words[rowIdx] = word;
    if (word) {
      if (rowIdx < ruCount) {
        ruIndexMap.set(word, rowIdx);
        addPrefixBucket(ruP1Temp, word[0], rowIdx, P1_CAP);
        if (word.length >= 2) {
          addPrefixBucket(ruP2Temp, word.slice(0, 2), rowIdx, P2_CAP);
        }
      } else {
        enIndexMap.set(word, rowIdx);
        addPrefixBucket(enP1Temp, word[0], rowIdx, P1_CAP);
        if (word.length >= 2) {
          addPrefixBucket(enP2Temp, word.slice(0, 2), rowIdx, P2_CAP);
        }
      }
    }
    rowIdx += 1;
    pos = nl + 1;
  }
  if (rowIdx !== totalCount) return null;

  const BucketArray = totalCount <= 65535 && typeof Uint16Array === 'function' ? Uint16Array : Int32Array;
  function compactPrefixMap(tempMap) {
    const out = new Map();
    for (const [k, list] of tempMap.entries()) {
      out.set(k, new BucketArray(list));
    }
    return out;
  }

  const vecByteCount = totalCount * dim;
  const vectors = new Int8Array(vecByteCount);
  vectors.set(new Int8Array(ab, baseOffset + HEADER_SIZE + wordsByteLen, vecByteCount));

  return {
    version,
    dim,
    ruCount,
    enCount,
    totalCount,
    words,
    ruIndexMap,
    enIndexMap,
    ruByPrefix1: compactPrefixMap(ruP1Temp),
    ruByPrefix2: compactPrefixMap(ruP2Temp),
    enByPrefix1: compactPrefixMap(enP1Temp),
    enByPrefix2: compactPrefixMap(enP2Temp),
    vectors
  };
}

async function fetchBinaryGz(relPath) {
  const url = chrome.runtime.getURL(relPath);
  const resp = await fetch(url);
  if (!resp || !resp.ok) {
    return null;
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream("gzip") is not supported in this runtime');
  }
  if (typeof resp.arrayBuffer === 'function') {
    const buf = await resp.arrayBuffer();
    const gzStream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    const buffer = await new Response(gzStream).arrayBuffer();
    return { buffer, compressedBytes: buf ? buf.byteLength || 0 : 0 };
  }
  const gzStream = resp.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(gzStream).arrayBuffer();
  return { buffer, compressedBytes: buffer ? buffer.byteLength || 0 : 0 };
}

async function readSemanticEmbeddingsFromIDB(cacheKey) {
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.schema === SEMANTIC_EMBEDDINGS_CACHE_SCHEMA &&
          val.buffer &&
          typeof val.buffer.byteLength === 'number' &&
          val.buffer.byteLength >= 20
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeSemanticEmbeddingsToIDB(cacheKey, buffer, compressedBytes) {
  const db = await openIndexCacheDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(INDEX_CACHE_STORE_NAME).put({
        cacheKey,
        schema: SEMANTIC_EMBEDDINGS_CACHE_SCHEMA,
        buffer,
        compressedBytes: Number(compressedBytes) || 0,
        savedAt: Date.now()
      });
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve(true);
      };
      tx.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(false);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(false);
    }
  });
}

function loadSemanticEmbeddings() {
  if (semanticEmbeddingsPromise) {
    return semanticEmbeddingsPromise;
  }

  semanticEmbeddingsPromise = (async () => {
    if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
      return;
    }
    try {
      const cached = await readSemanticEmbeddingsFromIDB(SEMANTIC_EMBEDDINGS_CACHE_KEY);
      if (cached && cached.buffer) {
        const parsedCached = parseSemanticEmbeddingsBuffer(cached.buffer);
        if (parsedCached) {
          semanticEmbeddings = parsedCached;
          semanticEmbeddingsBytes = Number(cached.compressedBytes) || 0;
          semanticEmbeddingsFromCache = true;
          debugLog(
            `[T9] Семантические эмбеддинги из IDB: ${parsedCached.totalCount} векторов (RU: ${parsedCached.ruCount}, EN: ${parsedCached.enCount}, dim=${parsedCached.dim})`
          );
          return;
        }
      }

      const item = await fetchBinaryGz(SEMANTIC_EMBEDDINGS_PATH);
      if (!item || !item.buffer) return;
      const parsed = parseSemanticEmbeddingsBuffer(item.buffer);
      if (!parsed) {
        debugError('Некорректный формат data/embeddings.bin.gz');
        return;
      }
      semanticEmbeddings = parsed;
      semanticEmbeddingsBytes = Number(item.compressedBytes) || 0;
      semanticEmbeddingsFromCache = false;
      writeSemanticEmbeddingsToIDB(
        SEMANTIC_EMBEDDINGS_CACHE_KEY,
        item.buffer,
        semanticEmbeddingsBytes
      ).catch(() => {});
      debugLog(
        `[T9] Семантические эмбеддинги загружены: ${parsed.totalCount} векторов (RU: ${parsed.ruCount}, EN: ${parsed.enCount}, dim=${parsed.dim})`
      );
    } catch (err) {
      debugError('Не удалось загрузить семантические эмбеддинги:', err);
    }
  })();

  return semanticEmbeddingsPromise;
}

async function readRuMorphFromIDB(cacheKey) {
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.schema === RU_MORPH_CACHE_SCHEMA &&
          val.buffer &&
          typeof val.buffer.byteLength === 'number' &&
          val.buffer.byteLength >= 32
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeRuMorphToIDB(cacheKey, buffer, compressedBytes) {
  const db = await openIndexCacheDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(INDEX_CACHE_STORE_NAME).put({
        cacheKey,
        schema: RU_MORPH_CACHE_SCHEMA,
        buffer,
        compressedBytes: Number(compressedBytes) || 0,
        savedAt: Date.now()
      });
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve(true);
      };
      tx.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(false);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(false);
    }
  });
}

function loadRuMorph() {
  if (ruMorphPromise) {
    return ruMorphPromise;
  }

  ruMorphPromise = (async () => {
    if (
      typeof fetch !== 'function' ||
      typeof chrome === 'undefined' ||
      !chrome.runtime ||
      !chrome.runtime.getURL ||
      typeof ENGINE.parseRuMorphBuffer !== 'function'
    ) {
      return;
    }
    try {
      const cached = await readRuMorphFromIDB(RU_MORPH_CACHE_KEY);
      if (cached && cached.buffer) {
        const parsedCached = ENGINE.parseRuMorphBuffer(cached.buffer);
        if (parsedCached) {
          ruMorph = parsedCached;
          ruMorphBytes = Number(cached.compressedBytes) || 0;
          ruMorphFromCache = true;
          debugLog(
            `[T9] Морфопакет RU из IDB: сущ. ${parsedCached.nounLemmaCount}, прил. ${parsedCached.adjLemmaCount}, основ гл. ${parsedCached.verbStemCount}`
          );
          return;
        }
      }

      const item = await fetchBinaryGz(RU_MORPH_PATH);
      if (!item || !item.buffer) return;
      const parsed = ENGINE.parseRuMorphBuffer(item.buffer);
      if (!parsed) {
        debugError('Некорректный формат data/ru_morph.bin.gz');
        return;
      }
      ruMorph = parsed;
      ruMorphBytes = Number(item.compressedBytes) || 0;
      ruMorphFromCache = false;
      writeRuMorphToIDB(RU_MORPH_CACHE_KEY, item.buffer, ruMorphBytes).catch(() => {});
      debugLog(
        `[T9] Морфопакет RU загружен: сущ. ${parsed.nounLemmaCount}, прил. ${parsed.adjLemmaCount}, основ гл. ${parsed.verbStemCount}`
      );
    } catch (err) {
      debugError('Не удалось загрузить морфопакет RU:', err);
    }
  })();

  return ruMorphPromise;
}

async function readNeuralLmFromIDB(cacheKey) {
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.schema === NEURAL_LM_CACHE_SCHEMA &&
          val.buffer &&
          typeof val.buffer.byteLength === 'number' &&
          val.buffer.byteLength >= 48
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeNeuralLmToIDB(cacheKey, buffer, compressedBytes) {
  const db = await openIndexCacheDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(INDEX_CACHE_STORE_NAME).put({
        cacheKey,
        schema: NEURAL_LM_CACHE_SCHEMA,
        buffer,
        compressedBytes: Number(compressedBytes) || 0,
        savedAt: Date.now()
      });
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve(true);
      };
      tx.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(false);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(false);
    }
  });
}

function loadNeuralLm() {
  if (neuralLmPromise) {
    return neuralLmPromise;
  }

  neuralLmPromise = (async () => {
    if (
      typeof fetch !== 'function' ||
      typeof chrome === 'undefined' ||
      !chrome.runtime ||
      !chrome.runtime.getURL ||
      typeof ENGINE.parseNeuralLmBuffer !== 'function'
    ) {
      return;
    }
    const startedAt = performance.now();
    try {
      const cached = await readNeuralLmFromIDB(NEURAL_LM_CACHE_KEY);
      if (cached && cached.buffer) {
        const parseStartedAt = performance.now();
        const parsedCached = ENGINE.parseNeuralLmBuffer(cached.buffer);
        if (parsedCached) {
          neuralLm = parsedCached;
          neuralLmBytes = Number(cached.compressedBytes) || 0;
          neuralLmFromCache = true;
          neuralLmLoadMs = performance.now() - parseStartedAt;
          debugLog(
            `[T9] Нейрореранкер из IDB: ${parsedCached.vocabSize} слов (RU: ${parsedCached.ruCount}, EN: ${parsedCached.enCount}, dim=${parsedCached.dim}) за ${neuralLmLoadMs.toFixed(1)} мс`
          );
          return;
        }
      }

      const fetchStartedAt = performance.now();
      const item = await fetchBinaryGz(NEURAL_LM_PATH);
      if (!item || !item.buffer) return;
      const parsed = ENGINE.parseNeuralLmBuffer(item.buffer);
      if (!parsed) {
        debugError('Некорректный формат data/neural_lm.bin.gz');
        return;
      }
      neuralLm = parsed;
      neuralLmBytes = Number(item.compressedBytes) || 0;
      neuralLmFromCache = false;
      neuralLmLoadMs = performance.now() - fetchStartedAt;
      writeNeuralLmToIDB(NEURAL_LM_CACHE_KEY, item.buffer, neuralLmBytes).catch(() => {});
      debugLog(
        `[T9] Нейрореранкер загружен: ${parsed.vocabSize} слов (RU: ${parsed.ruCount}, EN: ${parsed.enCount}, dim=${parsed.dim}) за ${neuralLmLoadMs.toFixed(1)} мс`
      );
    } catch (err) {
      debugError('Не удалось загрузить нейрореранкер:', err);
    }
  })();

  return neuralLmPromise;
}

function openIndexCacheDB() {
  if (typeof indexedDB === 'undefined' || !indexedDB || typeof indexedDB.open !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(INDEX_CACHE_DB_NAME, INDEX_CACHE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db && !db.objectStoreNames.contains(INDEX_CACHE_STORE_NAME)) {
          db.createObjectStore(INDEX_CACHE_STORE_NAME, { keyPath: 'cacheKey' });
        }
      };
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function readIndexSnapshotFromIDB(cacheKey) {
  const db = await openIndexCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readonly');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result || null;
        try { db.close(); } catch (_) {}
        if (
          val &&
          val.schema === INDEX_SNAPSHOT_SCHEMA &&
          Array.isArray(val.words) &&
          val.words.length > 0 &&
          val.sortedIndices &&
          val.freqs &&
          val.wordLangIdx
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(null);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(null);
    }
  });
}

async function writeIndexSnapshotToIDB(cacheKey, payload) {
  const db = await openIndexCacheDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
      store.put({ ...payload, cacheKey, schema: INDEX_SNAPSHOT_SCHEMA, savedAt: Date.now() });
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve(true);
      };
      tx.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(false);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(false);
    }
  });
}

async function clearIndexSnapshotsIDB() {
  const db = await openIndexCacheDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(INDEX_CACHE_STORE_NAME).clear();
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve(true);
      };
      tx.onerror = () => {
        try { db.close(); } catch (_) {}
        resolve(false);
      };
    } catch (_) {
      try { db.close(); } catch (_) {}
      resolve(false);
    }
  });
}

async function loadDictionaries(targetLangIds, gen) {
  const startedAt = performance.now();
  const cleanIds = REGISTRY.normalizeEnabledLanguages(targetLangIds);
  const activeLangs = REGISTRY.getActiveLanguages(cleanIds);
  const snapshotKey = `${INDEX_SNAPSHOT_SCHEMA}:${activeLangs.map((l) => `${l.id}=${l.dictPath}`).join('|')}`;

  const onSymSpellComplete = (completedIdx) => {
    if (completedIdx._cancelled || (typeof gen === 'number' && gen !== indexGeneration)) {
      return;
    }
    invalidateQueryCache();
    debugLog(
      `[T9] SymSpell индекс готов (${cleanIds.join(',')}): ${completedIdx.delMap.size} ключей, CPU: ${completedIdx.symSpellCpuMs.toFixed(1)} мс, wall: ${completedIdx.symSpellWallMs.toFixed(1)} мс`
    );
  };

  // Попытка быстрого пробуждения Service Worker из IndexedDB без повторной распаковки .gz и сортировок.
  const cachedSnap = await readIndexSnapshotFromIDB(snapshotKey);
  if (cachedSnap) {
    const cacheReadMs = performance.now() - startedAt;
    const index = buildSearchIndex(
      {
        _isSnapshot: true,
        words: cachedSnap.words,
        norms: cachedSnap.norms,
        freqs: cachedSnap.freqs,
        wordLangIdx: cachedSnap.wordLangIdx,
        sortedIndices: cachedSnap.sortedIndices
      },
      activeLangs,
      null,
      {
        asyncSymSpell: true,
        hotSymSpell: true,
        symSpellChunkSize: SYMSPELL_CHUNK_SIZE,
        onSymSpellComplete
      }
    );
    activeBuildingIndex = index;
    index.activeLangIds = cleanIds.slice();
    index.activeLangSet = new Set(cleanIds);
    index.activeLangs = activeLangs;
    index.langCounts = cachedSnap.langCounts || Object.create(null);
    index.dictBytes = cachedSnap.dictBytes || 0;
    index.dictBytesByLang = cachedSnap.dictBytesByLang || Object.create(null);
    index.ruWords = index.langCounts.ru || 0;
    index.enWords = index.langCounts.en || 0;
    index.decompressMs = cacheReadMs;
    index.loadTimeMs = performance.now() - startedAt;
    index.loadedFromCache = true;

    debugLog(
      `[T9] Индекс восстановлен из IndexedDB (${cleanIds.join(',')}): ${index.totalWords} слов за ${index.loadTimeMs.toFixed(1)} мс (чтение IDB: ${cacheReadMs.toFixed(1)} мс, горячее ядро SymSpell готово)`
    );
    return index;
  }

  const [modernOverlay, ...fetched] = await Promise.all([
    fetchModernDictOverlay(),
    ...activeLangs.map((lang) => fetchDictionaryText(lang.dictPath))
  ]);
  const decompressMs = performance.now() - startedAt;

  const collector = ENGINE.createDictionaryCollector(activeLangs);
  const langCounts = Object.create(null);
  const dictBytesByLang = Object.create(null);
  let totalDictBytes = 0;

  for (let i = 0; i < activeLangs.length; i += 1) {
    const lang = activeLangs[i];
    const item = fetched[i] || { text: '', compressedBytes: 0 };

    const overlayObj = modernOverlay && modernOverlay[lang.id];
    let overlayMap = null;
    if (overlayObj && typeof overlayObj === 'object') {
      const overlayWords = Object.keys(overlayObj);
      if (overlayWords.length > 0) {
        overlayMap = new Map();
        for (let j = 0; j < overlayWords.length; j += 1) {
          const w = String(overlayWords[j] || '').trim().toLowerCase();
          const f = Number(overlayObj[overlayWords[j]]);
          if (w && Number.isFinite(f) && f > 0 && lang.wordPattern.test(w)) {
            overlayMap.set(w, Math.round(f));
          }
        }
      }
    }

    parseDictionaryText(item.text, lang.wordPattern, collector, lang.id, null, {
      trustedClean: true,
      overlayMap
    });

    if (overlayMap && overlayMap.size > 0) {
      for (const [w, f] of overlayMap.entries()) {
        collector.words.push(w);
        collector.freqs.push(f);
        collector.langSlots.push(i);
        collector.counts[i] += 1;
      }
    }

    langCounts[lang.id] = collector.counts[i] || 0;
    dictBytesByLang[lang.id] = item.compressedBytes || 0;
    totalDictBytes += dictBytesByLang[lang.id];
  }

  const index = buildSearchIndex(collector, activeLangs, null, {
    asyncSymSpell: true,
    hotSymSpell: true,
    symSpellChunkSize: SYMSPELL_CHUNK_SIZE,
    onSymSpellComplete
  });
  activeBuildingIndex = index;
  index.activeLangIds = cleanIds.slice();
  index.activeLangSet = new Set(cleanIds);
  index.activeLangs = activeLangs;
  index.langCounts = langCounts;
  index.dictBytes = totalDictBytes;
  index.dictBytesByLang = dictBytesByLang;
  index.ruWords = langCounts.ru || 0;
  index.enWords = langCounts.en || 0;
  index.decompressMs = decompressMs;
  index.loadTimeMs = performance.now() - startedAt;
  index.loadedFromCache = false;

  // Асинхронно сохраняем снапшот в IndexedDB (без дублирующего norms — он быстро восстанавливается при пробуждении).
  writeIndexSnapshotToIDB(snapshotKey, {
    words: index.words,
    freqs: index.freqs,
    wordLangIdx: index.wordLangIdx,
    sortedIndices: index.sortedIndices,
    langCounts,
    dictBytes: totalDictBytes,
    dictBytesByLang
  }).catch(() => {});

  debugLog(
    `[T9] Базовый индекс готов (${cleanIds.join(',')}): ${index.totalWords} слов (RU: ${index.ruWords}, EN: ${index.enWords}), распаковка: ${index.decompressMs.toFixed(1)} мс, базовый старт: ${index.loadTimeMs.toFixed(1)} мс (горячее ядро SymSpell готово, остаток фоном)`
  );

  return index;
}

async function rebuildActiveIndex(targetIds) {
  const cleanIds = REGISTRY.normalizeEnabledLanguages(targetIds);
  const langKey = cleanIds.join(',');
  const gen = ++indexGeneration;
  activeLanguageIds = cleanIds;

  if (activeBuildingIndex) {
    activeBuildingIndex._cancelled = true;
  }
  if (searchIndex) {
    searchIndex._cancelled = true;
  }
  invalidateQueryCache();

  const p = loadDictionaries(cleanIds, gen)
    .then((idx) => {
      if (gen === indexGeneration) {
        searchIndex = idx;
      } else {
        idx._cancelled = true;
      }
      return searchIndex || idx;
    })
    .catch((err) => {
      if (gen === indexGeneration && indexPromise === p) {
        indexPromise = null;
        indexPromiseLangKey = '';
      }
      throw err;
    });

  indexPromise = p;
  indexPromiseLangKey = langKey;
  return p;
}

async function ensureReady() {
  await Promise.all([
    loadUserData(),
    loadStarterBigrams(),
    loadCorpusNgrams(),
    loadSlangDict(),
    loadSemanticEmbeddings(),
    loadRuMorph(),
    loadNeuralLm()
  ]);
  const desiredKey = activeLanguageIds.join(',');
  if (!indexPromise || indexPromiseLangKey !== desiredKey) {
    return rebuildActiveIndex(activeLanguageIds);
  }
  const idx = await indexPromise;
  if (activeLanguageIds.join(',') !== desiredKey) {
    return ensureReady();
  }
  return idx;
}

