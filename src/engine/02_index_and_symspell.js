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
    let overlayPrefixMask = null;
    if (overlayMap && overlayMap.size > 0) {
      // Exact overlay lookups are only needed for words sharing a 4-char
      // prefix with some overlay entry (~4% of dictionary words); hashing all
      // 570k words against the Map was a measurable cold-start cost.
      const HASH_MUL = 2654435761;
      const mask = new Uint8Array(65536);
      let maskable = true;
      for (const key of overlayMap.keys()) {
        if (typeof key !== 'string' || !key) {
          maskable = false;
          break;
        }
        const len = key.length;
        const c0 = key.charCodeAt(0) & 255;
        const c1 = (len > 1 ? key.charCodeAt(1) : 0) & 255;
        const c2 = (len > 2 ? key.charCodeAt(2) : 0) & 255;
        const c3 = (len > 3 ? key.charCodeAt(3) : 0) & 255;
        const code = (c0 << 24) | (c1 << 16) | (c2 << 8) | c3;
        mask[Math.imul(code, HASH_MUL) >>> 16] = 1;
      }
      overlayPrefixMask = maskable ? { mask, HASH_MUL } : null;
    }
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
          // Words of length >= 13 are SlicedStrings in V8: keep the exact
          // Map lookup (as before) so the dictionary String is flattened and
          // the multi-megabyte source text does not stay retained.
          let maybeInOverlay = !overlayPrefixMask || word.length >= 13;
          if (!maybeInOverlay) {
            const wl = word.length;
            const w0 = word.charCodeAt(0) & 255;
            const w1 = (wl > 1 ? word.charCodeAt(1) : 0) & 255;
            const w2 = (wl > 2 ? word.charCodeAt(2) : 0) & 255;
            const w3 = (wl > 3 ? word.charCodeAt(3) : 0) & 255;
            const wcode = (w0 << 24) | (w1 << 16) | (w2 << 8) | w3;
            maybeInOverlay = overlayPrefixMask.mask[Math.imul(wcode, overlayPrefixMask.HASH_MUL) >>> 16] !== 0;
          }
          if (maybeInOverlay) {
            const ovFreq = overlayMap.get(word);
            if (ovFreq !== undefined) {
              if (ovFreq > freq) freq = ovFreq;
              overlayMap.delete(word);
            }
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

