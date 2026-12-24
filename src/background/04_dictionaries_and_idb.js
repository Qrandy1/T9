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
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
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

async function readNgramsCacheFromIDB(cacheKey) {
  if (!cacheKey) return null;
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
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
          val.schema === NGRAMS_CACHE_SCHEMA &&
          val.buffer &&
          typeof val.buffer.byteLength === 'number' &&
          val.buffer.byteLength >= 56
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

async function writeNgramsCacheToIDB(cacheKey, buffer, compressedBytes, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(INDEX_CACHE_STORE_NAME).put({
          cacheKey,
          resourceCacheIdentity: cacheKey,
          schema: NGRAMS_CACHE_SCHEMA,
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
  })();
  return trackIdbWritePromise(p);
}

function loadCorpusNgrams() {
  if (corpusNgramsPromise) {
    return corpusNgramsPromise;
  }

  corpusNgramsPromise = (async () => {
    if (
      typeof fetch !== 'function' ||
      typeof chrome === 'undefined' ||
      !chrome.runtime ||
      !chrome.runtime.getURL ||
      typeof ENGINE.parseCorpusNgramsBuffer !== 'function'
    ) {
      return;
    }
    try {
      const cached = await readNgramsCacheFromIDB(NGRAMS_CACHE_KEY);
      if (cached && cached.buffer) {
        const t0 = performance.now();
        const parsedCached = ENGINE.parseCorpusNgramsBuffer(cached.buffer);
        if (parsedCached) {
          corpusNgrams = parsedCached;
          corpusNgramsBytes = Number(cached.compressedBytes) || 0;
          corpusNgramsFromCache = true;
          corpusNgramsLoadMs = performance.now() - t0;
          debugLog(
            `[T9] Бинарные N-граммы из IDB: биграмм ${parsedCached.biKeyCount} (${parsedCached.biEntryCount}), триграмм ${parsedCached.triKeyCount} (${parsedCached.triEntryCount}), Verb->Obj ${parsedCached.voKeyCount} (${parsedCached.voEntryCount}) за ${corpusNgramsLoadMs.toFixed(1)} мс`
          );
          return;
        }
      }

      const t0 = performance.now();
      const item = await fetchBinaryGz(NGRAMS_PATH);
      if (!item || !item.buffer) return;
      const parsed = ENGINE.parseCorpusNgramsBuffer(item.buffer);
      if (!parsed) {
        debugError('Некорректный формат data/ngrams.bin.gz');
        return;
      }
      corpusNgrams = parsed;
      corpusNgramsBytes = Number(item.compressedBytes) || 0;
      corpusNgramsFromCache = false;
      corpusNgramsLoadMs = performance.now() - t0;
      const ngramsWriteEpoch = storageResetEpoch;
      writeNgramsCacheToIDB(NGRAMS_CACHE_KEY, item.buffer, corpusNgramsBytes, ngramsWriteEpoch).catch(() => {});
      debugLog(
        `[T9] Бинарные N-граммы загружены: биграмм ${parsed.biKeyCount} (${parsed.biEntryCount}), триграмм ${parsed.triKeyCount} (${parsed.triEntryCount}), Verb->Obj ${parsed.voKeyCount} (${parsed.voEntryCount}) за ${corpusNgramsLoadMs.toFixed(1)} мс`
      );
    } catch (err) {
      debugError('Не удалось загрузить бинарный корпус N-грамм:', err);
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

async function readRuMorphFromIDB(cacheKey) {
  if (!cacheKey) return null;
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
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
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

async function writeRuMorphToIDB(cacheKey, buffer, compressedBytes, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(INDEX_CACHE_STORE_NAME).put({
          cacheKey,
          resourceCacheIdentity: cacheKey,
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
  })();
  return trackIdbWritePromise(p);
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
      const morphWriteEpoch = storageResetEpoch;
      writeRuMorphToIDB(RU_MORPH_CACHE_KEY, item.buffer, ruMorphBytes, morphWriteEpoch).catch(() => {});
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
  if (!cacheKey) return null;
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
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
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

async function writeNeuralLmToIDB(cacheKey, buffer, compressedBytes, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(INDEX_CACHE_STORE_NAME).put({
          cacheKey,
          resourceCacheIdentity: cacheKey,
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
  })();
  return trackIdbWritePromise(p);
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
          semanticEmbeddings =
            typeof ENGINE.createSemanticViewFromNeuralLm === 'function'
              ? ENGINE.createSemanticViewFromNeuralLm(parsedCached)
              : null;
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
      semanticEmbeddings =
        typeof ENGINE.createSemanticViewFromNeuralLm === 'function'
          ? ENGINE.createSemanticViewFromNeuralLm(parsed)
          : null;
      neuralLmBytes = Number(item.compressedBytes) || 0;
      neuralLmFromCache = false;
      neuralLmLoadMs = performance.now() - fetchStartedAt;
      const neuralWriteEpoch = storageResetEpoch;
      writeNeuralLmToIDB(NEURAL_LM_CACHE_KEY, item.buffer, neuralLmBytes, neuralWriteEpoch).catch(() => {});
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
  if (!cacheKey) return null;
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
          val.cacheKey === cacheKey &&
          val.resourceCacheIdentity === cacheKey &&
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

async function writeIndexSnapshotToIDB(cacheKey, payload, expectedEpoch) {
  if (!cacheKey) return false;
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
  const p = (async () => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return false;
    const db = await openIndexCacheDB();
    if (!db) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) {
      try { db.close(); } catch (_) {}
      return false;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(INDEX_CACHE_STORE_NAME);
        store.put({ ...payload, cacheKey, resourceCacheIdentity: cacheKey, schema: INDEX_SNAPSHOT_SCHEMA, savedAt: Date.now() });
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
  })();
  return trackIdbWritePromise(p);
}

async function clearIndexSnapshotsIDB() {
  if (typeof indexedDB === 'undefined' || !indexedDB || typeof indexedDB.open !== 'function') {
    return { ok: true, skipped: true, cleared: false };
  }
  const db = await openIndexCacheDB();
  if (!db) {
    return { ok: false, cleared: false, error: 'Failed to open IndexedDB cache' };
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(INDEX_CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(INDEX_CACHE_STORE_NAME).clear();
      tx.oncomplete = () => {
        try { db.close(); } catch (_) {}
        resolve({ ok: true, cleared: true });
      };
      tx.onerror = () => {
        const errMsg = tx.error ? String(tx.error) : 'IndexedDB clear transaction failed';
        try { db.close(); } catch (_) {}
        resolve({ ok: false, cleared: false, error: errMsg });
      };
      tx.onabort = () => {
        const errMsg = tx.error ? String(tx.error) : 'IndexedDB clear transaction aborted';
        try { db.close(); } catch (_) {}
        resolve({ ok: false, cleared: false, error: errMsg });
      };
    } catch (err) {
      try { db.close(); } catch (_) {}
      resolve({ ok: false, cleared: false, error: String(err) });
    }
  });
}

async function loadDictionaries(targetLangIds, gen) {
  const startedAt = performance.now();
  const cleanIds = REGISTRY.normalizeEnabledLanguages(targetLangIds);
  const activeLangs = REGISTRY.getActiveLanguages(cleanIds);
  const snapshotKey = indexResourceCacheKey(activeLangs);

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
  const snapWriteEpoch = storageResetEpoch;
  // If the overlay fetch failed, do not persist a partial index under a
  // valid complete-resource identity. Retry from packaged bytes next startup.
  if (modernOverlay !== null) writeIndexSnapshotToIDB(
    snapshotKey,
    {
      words: index.words,
      freqs: index.freqs,
      wordLangIdx: index.wordLangIdx,
      sortedIndices: index.sortedIndices,
      langCounts,
      dictBytes: totalDictBytes,
      dictBytesByLang
    },
    snapWriteEpoch
  ).catch(() => {});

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

