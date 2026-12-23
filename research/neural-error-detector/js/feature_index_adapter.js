/* Lazy / reusable feature-index adapter prototype for the NED hybrid model.
 *
 * Motivation (from the v2 audit):
 *   - js/feature_extractor.js eagerly parses all four T9 dictionaries, builds a
 *     merged `known` Map that duplicates every word, and always builds a
 *     SymSpell-like deletion index.  In Node this took ~2.17 s and significant
 *     extra memory.
 *
 * This prototype keeps exactly the same 36-feature semantics (verified by
 * parity tests against js/feature_extractor.js) but:
 *   1. Can reuse dictionaries already loaded by the T9 engine (Map/Set-like
 *      views) without copying them.
 *   2. Parses raw dictionary texts lazily on the first feature lookup.
 *   3. Does not materialize a merged `known` Map: membership/frequency lookup
 *      queries the original RU/EN/modern/slang maps directly.
 *   4. Builds the deletion index lazily only when an unknown segment needs
 *      edit-1 lookup, or reuses an existing deletion index.
 *
 * Main engine code is untouched: this is a research-folder prototype that can
 * be adopted later behind the existing T9FeatureExtractor interface.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./feature_extractor.js'));
  } else {
    root.T9FeatureIndexAdapter = factory(root.T9FeatureExtractorModule || null);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (featureModule) {
  'use strict';

  function toMapLikeView(map, defaultGet) {
    // Accept Map, Set, plain object, or an already loaded engine view.
    if (!map) return null;
    const entriesFn = () => {
      if (typeof map.entries === 'function') return Array.from(map.entries());
      if (typeof map.toEntries === 'function') return map.toEntries();
      if (typeof map === 'object') return Object.entries(map).map(([k, v]) => [k, Number(v)]);
      return [];
    };
    if (typeof map.get === 'function' && typeof map.has === 'function') {
      return {
        has: (k) => map.has(k),
        get: (k) => {
          const v = map.get(k);
          if (v !== undefined) return Number(v);
          return typeof defaultGet === 'number' && map.has(k) ? defaultGet : undefined;
        },
        size: () => (typeof map.size === 'number' ? map.size : undefined),
        toEntries: entriesFn,
      };
    }
    if (typeof map.has === 'function') {
      return {
        has: (k) => map.has(k),
        get: (k) => (map.has(k) ? (typeof defaultGet === 'number' ? defaultGet : undefined) : undefined),
        size: () => (typeof map.size === 'number' ? map.size : undefined),
        toEntries: entriesFn,
      };
    }
    if (typeof map === 'object') {
      return {
        has: (k) => Object.prototype.hasOwnProperty.call(map, k),
        get: (k) => (Object.prototype.hasOwnProperty.call(map, k) ? Number(map[k]) : undefined),
        size: () => Object.keys(map).length,
        toEntries: () => Object.entries(map).map(([k, v]) => [k, Number(v)]),
      };
    }
    return null;
  }

  function foldYo(text) {
    return text.replace(/ё/g, 'е').replace(/Ё/g, 'Е');
  }

  function mapSize(map) {
    if (!map) return 0;
    return typeof map.size === 'function' ? map.size() : typeof map.size === 'number' ? map.size : 0;
  }

  function mergeMax(map, word, freq) {
    const prev = map.get(word);
    if (prev === undefined || freq > prev) map.set(word, freq);
  }

  function parseDictText(text) {
    const out = new Map();
    if (!text) return out;
    for (const rawLine of String(text).split(/\r?\n/)) {
      const line = rawLine.replace(/\n$/, '');
      if (!line) continue;
      const idx = line.lastIndexOf(' ');
      if (idx < 0) continue;
      const wordRaw = line.slice(0, idx);
      const freq = Number(line.slice(idx + 1));
      if (!Number.isFinite(freq)) continue;
      const w = wordRaw.trim().toLowerCase();
      if (!w) continue;
      mergeMax(out, w, freq);
      if (w.includes('ё')) mergeMax(out, foldYo(w), freq);
    }
    return out;
  }

  function parseModernJson(text) {
    const out = new Map();
    if (!text) return out;
    let obj;
    try {
      obj = JSON.parse(text);
    } catch (_) {
      return out;
    }
    for (const lang of ['ru', 'en']) {
      const entries = (obj && obj[lang]) || {};
      for (const [wraw, fraw] of Object.entries(entries)) {
        const lw = String(wraw).trim().toLowerCase();
        if (!lw) continue;
        const f = Number(fraw);
        if (!Number.isFinite(f)) continue;
        mergeMax(out, lw, f);
        if (lw.includes('ё')) mergeMax(out, foldYo(lw), f);
      }
    }
    return out;
  }

  function parseSlangJson(text) {
    const out = new Map();
    if (!text) return out;
    let obj;
    try {
      obj = JSON.parse(text);
    } catch (_) {
      return out;
    }
    for (const lang of ['ru', 'en']) {
      let items = (obj && obj[lang]) || [];
      if (items && !Array.isArray(items) && typeof items === 'object') items = Object.keys(items);
      if (!Array.isArray(items)) continue;
      for (const wraw of items) {
        const lw = String(wraw).trim().toLowerCase();
        if (!lw) continue;
        mergeMax(out, lw, 3000.0);
        if (lw.includes('ё')) mergeMax(out, foldYo(lw), 3000.0);
      }
    }
    return out;
  }

  function createLazyFeatureIndex(input) {
    const opts = input || {};
    const topEditWords = opts.topEditWords === undefined ? 12000 : Number(opts.topEditWords);
    const reuse = opts.reuse || null;
    const sources = opts.sources || null;
    const loadSources = typeof opts.loadSources === 'function' ? opts.loadSources : null;
    const reuseDelIndex = opts.reuse && opts.reuse.delIndex ? opts.reuse.delIndex : null;

    const state = {
      parsed: false,
      deletionBuilt: Boolean(reuseDelIndex),
      rawLoaded: Boolean(sources),
      rawReleased: false,
      parseMs: null,
      deletionMs: null,
      count: {
        ru: 0,
        en: 0,
        modern: 0,
        slang: 0,
        deletions: reuseDelIndex && typeof reuseDelIndex.size === 'number' ? reuseDelIndex.size : 0,
      },
    };

    let ruMap = null;
    let enMap = null;
    let modernMap = null;
    let slangMap = null;
    let delMap = reuseDelIndex || null;

    function ensureRawSources() {
      if (!state.rawLoaded && loadSources) {
        const loaded = loadSources() || {};
        if (!opts.sources) opts.sources = loaded;
        state.rawLoaded = true;
      }
    }

    function ensureParsed() {
      if (state.parsed) return;
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      ensureRawSources();
      const src = opts.sources || sources || {};
      if (reuse && reuse.ru) {
        ruMap = toMapLikeView(reuse.ru);
      } else {
        ruMap = parseDictText(src.ruText || '');
      }
      if (reuse && reuse.en) {
        enMap = toMapLikeView(reuse.en);
      } else {
        enMap = parseDictText(src.enText || '');
      }
      if (reuse && reuse.modern) {
        modernMap = toMapLikeView(reuse.modern, 3000.0);
      } else {
        modernMap = toMapLikeView(parseModernJson(src.modernJson || ''), 3000.0);
      }
      if (reuse && reuse.slang) {
        slangMap = toMapLikeView(reuse.slang, 3000.0);
      } else {
        slangMap = toMapLikeView(parseSlangJson(src.slangJson || ''), 3000.0);
      }
      state.count.ru = mapSize(ruMap);
      state.count.en = mapSize(enMap);
      state.count.modern = mapSize(modernMap);
      state.count.slang = mapSize(slangMap);
      state.parsed = true;
      state.parseMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (opts.releaseRawAfterParse) {
        if (opts.sources) {
          for (const k of Object.keys(opts.sources)) opts.sources[k] = '';
        }
        state.rawReleased = true;
      }
    }

    function mapHas(map, word) {
      if (!map) return false;
      return map.has(word);
    }

    function mapGet(map, word) {
      if (!map) return undefined;
      return map.get(word);
    }

    // Views are objects with has/get so we can construct T9FeatureExtractor
    // without triggering parsing; parsing occurs on the first lookup.
    const ruView = {
      has: (w) => {
        ensureParsed();
        return mapHas(ruMap, w);
      },
      get: (w) => {
        ensureParsed();
        return mapGet(ruMap, w);
      },
      get size() {
        ensureParsed();
        return mapSize(ruMap);
      },
    };
    const enView = {
      has: (w) => {
        ensureParsed();
        return mapHas(enMap, w);
      },
      get: (w) => {
        ensureParsed();
        return mapGet(enMap, w);
      },
      get size() {
        ensureParsed();
        return mapSize(enMap);
      },
    };
    const modernView = {
      has: (w) => {
        ensureParsed();
        return mapHas(modernMap, w);
      },
      get: (w) => {
        ensureParsed();
        return mapGet(modernMap, w);
      },
      get size() {
        ensureParsed();
        return mapSize(modernMap);
      },
    };
    const slangView = {
      has: (w) => {
        ensureParsed();
        return mapHas(slangMap, w);
      },
      get: (w) => {
        ensureParsed();
        const v = mapGet(slangMap, w);
        return v === undefined ? undefined : Math.max(v, 3000.0);
      },
      get size() {
        ensureParsed();
        return mapSize(slangMap);
      },
    };
    // Merged known view: NO copied Map.  Scans the original dictionaries.
    const knownView = {
      has: (w) => ruView.has(w) || enView.has(w) || modernView.has(w) || slangView.has(w),
      get: (w) => {
        let best;
        for (const view of [ruView, enView, modernView, slangView]) {
          const v = view.get(w);
          if (v !== undefined && (best === undefined || v > best)) best = v;
        }
        return best;
      },
    };

    function ensureDeletionIndex() {
      if (state.deletionBuilt) return;
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      ensureParsed();
      const target = new Map();
      for (const source of [ruMap, enMap]) {
        if (!source) continue;
        let entries = [];
        // Reused dictionary views expose toEntries() lazily; plain Maps also
        // work via entries().
        if (typeof source.entries === 'function') {
          entries = Array.from(source.entries());
        } else if (typeof source.toEntries === 'function') {
          entries = source.toEntries();
        } else {
          continue;
        }
        entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        for (const [word, freq] of entries.slice(0, topEditWords)) {
          if (word.length < 2 || word.length > 32) continue;
          const seenDel = new Set();
          for (let i = 0; i < word.length; i += 1) {
            const d = word.slice(0, i) + word.slice(i + 1);
            if (seenDel.has(d)) continue;
            seenDel.add(d);
            const prev = target.get(d);
            if (prev === undefined) target.set(d, [freq, 1]);
            else target.set(d, [Math.max(prev[0], freq), Math.min(prev[1] + 1, 100000)]);
          }
        }
      }
      delMap = target;
      state.count.deletions = target.size;
      state.deletionBuilt = true;
      state.deletionMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    }

    const delIndexView = {
      has: (key) => {
        if (!state.deletionBuilt) ensureDeletionIndex();
        return delMap.has(key);
      },
      get: (key) => {
        if (!state.deletionBuilt) ensureDeletionIndex();
        return delMap.get(key);
      },
      get size() {
        if (!state.deletionBuilt) ensureDeletionIndex();
        return delMap.size;
      },
    };

    return {
      known: knownView,
      ru: ruView,
      en: enView,
      modern: modernView,
      slang: slangView,
      delIndex: delIndexView,
      // Diagnostics
      ensureParsed,
      ensureDeletionIndex,
      isParsed: () => state.parsed,
      isDeletionBuilt: () => state.deletionBuilt,
      stats: () => ({
        parsed: state.parsed,
        deletionBuilt: state.deletionBuilt,
        parse_ms: state.parseMs,
        deletion_ms: state.deletionMs,
        raw_released: state.rawReleased,
        counts: { ...state.count },
      }),
    };
  }

  function createLazyFeatureExtractor(input) {
    if (!featureModule || !featureModule.T9FeatureExtractor) {
      throw new Error('feature_extractor.js module is required');
    }
    const index = createLazyFeatureIndex(input);
    const extractor = new featureModule.T9FeatureExtractor(index);
    return { extractor, index };
  }

  return {
    createLazyFeatureIndex,
    createLazyFeatureExtractor,
    parseDictText,
    parseModernJson,
    parseSlangJson,
  };
});
