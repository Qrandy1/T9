function createEmptyTypingStats() {
  return {
    version: 1,
    totalCorrections: 0,
    totalSuggestionsAccepted: 0,
    totalCharsSaved: 0,
    totalUndos: 0,
    daily: Object.create(null),
    typoPairs: Object.create(null),
    keyMisses: Object.create(null),
    speedWindow: []
  };
}

function getLocalDateKey(ts) {
  const d = new Date(Number(ts) || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeTypingStats(raw) {
  const empty = createEmptyTypingStats();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  empty.totalCorrections = Math.max(0, Number(raw.totalCorrections) || 0);
  empty.totalSuggestionsAccepted = Math.max(0, Number(raw.totalSuggestionsAccepted) || 0);
  empty.totalCharsSaved = Math.max(0, Number(raw.totalCharsSaved) || 0);
  empty.totalUndos = Math.max(0, Number(raw.totalUndos) || 0);

  if (raw.daily && typeof raw.daily === 'object' && !Array.isArray(raw.daily)) {
    const keys = Object.keys(raw.daily).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
    const start = Math.max(0, keys.length - MAX_TYPING_STATS_DAYS);
    for (let i = start; i < keys.length; i += 1) {
      const k = keys[i];
      const item = raw.daily[k];
      if (!item || typeof item !== 'object') continue;
      empty.daily[k] = {
        corrections: Math.max(0, Number(item.corrections) || 0),
        suggestions: Math.max(0, Number(item.suggestions) || 0),
        charsSaved: Math.max(0, Number(item.charsSaved) || 0)
      };
    }
  }

  if (raw.typoPairs && typeof raw.typoPairs === 'object' && !Array.isArray(raw.typoPairs)) {
    const entries = [];
    for (const key of Object.keys(raw.typoPairs)) {
      const item = raw.typoPairs[key];
      if (!item || typeof item !== 'object') continue;
      const original = String(item.original || '').trim().toLowerCase();
      const replaced = String(item.replaced || '').trim().toLowerCase();
      const count = Math.max(0, Number(item.count) || 0);
      if (!original || !replaced || count <= 0) continue;
      entries.push({
        key: `${original}\t${replaced}`,
        original,
        replaced,
        count,
        lastAt: Number(item.lastAt) || 0
      });
    }
    entries.sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
    for (let i = 0; i < entries.length && i < MAX_TYPO_PAIRS; i += 1) {
      const e = entries[i];
      empty.typoPairs[e.key] = {
        original: e.original,
        replaced: e.replaced,
        count: e.count,
        lastAt: e.lastAt
      };
    }
  }

  if (raw.keyMisses && typeof raw.keyMisses === 'object' && !Array.isArray(raw.keyMisses)) {
    for (const ch of Object.keys(raw.keyMisses)) {
      const item = raw.keyMisses[ch];
      if (!item || typeof item !== 'object' || ch.length !== 1) continue;
      const wrong = Object.create(null);
      if (item.wrong && typeof item.wrong === 'object') {
        for (const wKey of Object.keys(item.wrong)) {
          const wCnt = Math.max(0, Number(item.wrong[wKey]) || 0);
          if (wCnt > 0) wrong[wKey] = wCnt;
        }
      }
      const count = Math.max(0, Number(item.count) || 0);
      if (count > 0) {
        empty.keyMisses[ch] = { count, wrong };
      }
    }
  }

  if (Array.isArray(raw.speedWindow)) {
    const clean = [];
    for (let i = 0; i < raw.speedWindow.length; i += 1) {
      const s = raw.speedWindow[i];
      if (!s || typeof s !== 'object') continue;
      const chars = Number(s.chars);
      const durationMs = Number(s.durationMs);
      if (Number.isFinite(chars) && chars >= 5 && Number.isFinite(durationMs) && durationMs >= 500) {
        clean.push({ chars, durationMs, at: Number(s.at) || 0 });
      }
    }
    empty.speedWindow = clean.slice(-MAX_SPEED_SAMPLES);
  }

  return empty;
}

function serializeTypingStats() {
  const dailyOut = {};
  for (const k of Object.keys(typingStats.daily)) {
    dailyOut[k] = { ...typingStats.daily[k] };
  }
  const typoPairsOut = {};
  for (const k of Object.keys(typingStats.typoPairs)) {
    typoPairsOut[k] = { ...typingStats.typoPairs[k] };
  }
  const keyMissesOut = {};
  for (const k of Object.keys(typingStats.keyMisses)) {
    keyMissesOut[k] = {
      count: typingStats.keyMisses[k].count,
      wrong: { ...typingStats.keyMisses[k].wrong }
    };
  }
  return {
    version: 1,
    totalCorrections: typingStats.totalCorrections,
    totalSuggestionsAccepted: typingStats.totalSuggestionsAccepted,
    totalCharsSaved: typingStats.totalCharsSaved,
    totalUndos: typingStats.totalUndos,
    daily: dailyOut,
    typoPairs: typoPairsOut,
    keyMisses: keyMissesOut,
    speedWindow: typingStats.speedWindow.slice()
  };
}

function writeTypingStatsToStorage() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  pendingSelfTypingStatsWrites += 1;
  let decremented = false;
  const done = () => {
    if (!decremented) {
      decremented = true;
      pendingSelfTypingStatsWrites = Math.max(0, pendingSelfTypingStatsWrites - 1);
    }
  };
  try {
    const maybePromise = chrome.storage.local.set({ typingStats: serializeTypingStats() }, done);
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(done, done);
    }
  } catch (_) {
    done();
  }
}

function persistTypingStatsImmediate() {
  if (saveTypingStatsTimer) {
    clearTimeout(saveTypingStatsTimer);
    saveTypingStatsTimer = null;
  }
  writeTypingStatsToStorage();
}

function schedulePersistTypingStats() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveTypingStatsTimer) clearTimeout(saveTypingStatsTimer);
  saveTypingStatsTimer = setTimeout(() => {
    saveTypingStatsTimer = null;
    writeTypingStatsToStorage();
  }, 1200);
}

function ensureDailyStatsBucket(dayKey) {
  if (!typingStats.daily[dayKey]) {
    typingStats.daily[dayKey] = { corrections: 0, suggestions: 0, charsSaved: 0 };
  }
  const keys = Object.keys(typingStats.daily).sort();
  while (keys.length > MAX_TYPING_STATS_DAYS) {
    const oldest = keys.shift();
    if (oldest) delete typingStats.daily[oldest];
  }
  return typingStats.daily[dayKey];
}

const HEATMAP_VALID_KEYS = new Set(
  'йцукенгшщзхъфывапролджэячсмитьбюёqwertyuiopasdfghjklzxcvbnm'.split('')
);
const PERSONAL_KEY_MIN_COUNT = 3;
const PERSONAL_KEY_MIN_SHARE = 0.25;
const PERSONAL_KEY_MAX_DISCOUNT = 0.16;
const PERSONAL_OMIT_MIN_COUNT = 3;
const PERSONAL_OMIT_MAX_DISCOUNT = 0.14;
const RU_HEATMAP_KEY_RE = /^[а-яё]$/;
const EN_HEATMAP_KEY_RE = /^[a-z]$/;

function computePersonalKeyDiscount(pairCount, subTotal) {
  if (pairCount < PERSONAL_KEY_MIN_COUNT || subTotal <= 0 || pairCount / subTotal < PERSONAL_KEY_MIN_SHARE) {
    return 0;
  }
  const tier = Math.floor(Math.log2(pairCount / PERSONAL_KEY_MIN_COUNT));
  const raw = 0.08 + Math.min(2, Math.max(0, tier)) * 0.04;
  return Math.min(PERSONAL_KEY_MAX_DISCOUNT, Math.round(raw * 100) / 100);
}

function computePersonalOmitDiscount(omitCount, totalCount) {
  if (omitCount < PERSONAL_OMIT_MIN_COUNT || totalCount <= 0 || omitCount / totalCount < PERSONAL_KEY_MIN_SHARE) {
    return 0;
  }
  const tier = Math.floor(Math.log2(omitCount / PERSONAL_OMIT_MIN_COUNT));
  const raw = 0.06 + Math.min(2, Math.max(0, tier)) * 0.04;
  return Math.min(PERSONAL_OMIT_MAX_DISCOUNT, Math.round(raw * 100) / 100);
}

function rebuildPersonalKeyDiscounts(opts) {
  const map = Object.create(null);
  const sigParts = [];
  const activeList = [];
  let activePairs = 0;

  const expKeys = Object.keys(typingStats.keyMisses).sort();
  for (let i = 0; i < expKeys.length; i += 1) {
    const exp = expKeys[i];
    const item = typingStats.keyMisses[exp];
    if (!item || !item.wrong || item.count <= 0) continue;

    const expIsRu = RU_HEATMAP_KEY_RE.test(exp);
    const expIsEn = !expIsRu && EN_HEATMAP_KEY_RE.test(exp);
    if (!expIsRu && !expIsEn) continue;

    let subTotal = 0;
    const wrongKeys = Object.keys(item.wrong).sort();
    for (let j = 0; j < wrongKeys.length; j += 1) {
      const typ = wrongKeys[j];
      const cnt = Number(item.wrong[typ]) || 0;
      if (cnt <= 0 || typ === exp) continue;
      if (expIsRu ? RU_HEATMAP_KEY_RE.test(typ) : EN_HEATMAP_KEY_RE.test(typ)) {
        subTotal += cnt;
      }
    }

    if (subTotal >= PERSONAL_KEY_MIN_COUNT) {
      for (let j = 0; j < wrongKeys.length; j += 1) {
        const typ = wrongKeys[j];
        const cnt = Number(item.wrong[typ]) || 0;
        if (cnt <= 0 || typ === exp) continue;
        if (expIsRu ? !RU_HEATMAP_KEY_RE.test(typ) : !EN_HEATMAP_KEY_RE.test(typ)) continue;

        const discount = computePersonalKeyDiscount(cnt, subTotal);
        if (discount > 0) {
          if (!map[typ]) map[typ] = Object.create(null);
          map[typ][exp] = discount;
          activePairs += 1;
          sigParts.push(`${typ}>${exp}:${discount}`);
          activeList.push({ typed: typ, expected: exp, count: cnt, discount, kind: 'sub' });
        }
      }
    }

    const omitCount = Math.max(0, Number(item.wrong._omit) || 0);
    const totalMisses = subTotal + omitCount;
    const omitDisc = computePersonalOmitDiscount(omitCount, totalMisses);
    if (omitDisc > 0) {
      if (!map._omit) map._omit = Object.create(null);
      map._omit[exp] = omitDisc;
      activePairs += 1;
      sigParts.push(`_omit>${exp}:${omitDisc}`);
      activeList.push({ typed: '_omit', expected: exp, count: omitCount, discount: omitDisc, kind: 'omit' });
    }
  }

  activeList.sort(
    (a, b) =>
      b.discount - a.discount ||
      b.count - a.count ||
      a.expected.localeCompare(b.expected) ||
      a.typed.localeCompare(b.typed)
  );

  const nextSignature = sigParts.join('|');
  const changed = nextSignature !== personalKeySignature;
  personalKeyDiscounts = activePairs > 0 ? map : null;
  personalKeyPairsCount = activePairs;
  personalKeySignature = nextSignature;
  personalKeyActiveList = activeList;

  if (opts && opts.resetVersion) {
    const hadVersion = personalKeyVersion !== 0;
    personalKeyVersion = 0;
    if (hadVersion || changed) {
      invalidateQueryCache();
    }
  } else if (changed) {
    personalKeyVersion += 1;
  }

  return changed;
}

function removePersonalKeyPair(rawTyped, rawExpected) {
  const exp = String(rawExpected || '').trim().toLowerCase();
  const typ = rawTyped === '_omit' ? '_omit' : String(rawTyped || '').trim().toLowerCase();
  if (!HEATMAP_VALID_KEYS.has(exp) || (typ !== '_omit' && !HEATMAP_VALID_KEYS.has(typ))) {
    return false;
  }
  const km = typingStats.keyMisses[exp];
  if (!km || !km.wrong || !km.wrong[typ]) {
    return false;
  }
  const removedCnt = Number(km.wrong[typ]) || 0;
  delete km.wrong[typ];
  km.count = Math.max(0, (Number(km.count) || 0) - removedCnt);
  if (km.count <= 0 || Object.keys(km.wrong).length === 0) {
    delete typingStats.keyMisses[exp];
  }
  rebuildPersonalKeyDiscounts();
  persistTypingStatsImmediate();
  return true;
}

function extractKeyMisses(original, replaced) {
  const a = String(original || '').trim().toLowerCase();
  const b = String(replaced || '').trim().toLowerCase();
  if (!a || !b || a === b || a.indexOf(' ') !== -1 || b.indexOf(' ') !== -1) return [];
  if (a.length > 32 || b.length > 32 || Math.abs(a.length - b.length) > 3) return [];

  const aRu = /^[а-яё-]+$/.test(a);
  const bRu = /^[а-яё-]+$/.test(b);
  const aEn = /^[a-z'-]+$/.test(a);
  const bEn = /^[a-z'-]+$/.test(b);
  if (!(aRu && bRu) && !(aEn && bEn)) return [];
  if (a.replace(/ё/g, 'е') === b.replace(/ё/g, 'е')) return [];

  const m = a.length;
  const n = b.length;
  const dp = [];
  for (let i = 0; i <= m; i += 1) {
    const row = new Array(n + 1);
    row[0] = i;
    dp.push(row);
  }
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const subCost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(dp[i - 1][j - 1] + subCost, dp[i - 1][j] + 1, dp[i][j - 1] + 1);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }

  const misses = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      i -= 1;
      j -= 1;
    } else if (
      i > 1 &&
      j > 1 &&
      a[i - 1] === b[j - 2] &&
      a[i - 2] === b[j - 1] &&
      dp[i][j] === dp[i - 2][j - 2] + 1
    ) {
      misses.push({ expected: b[j - 1], typed: a[i - 1] });
      misses.push({ expected: b[j - 2], typed: a[i - 2] });
      i -= 2;
      j -= 2;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      misses.push({ expected: b[j - 1], typed: a[i - 1] });
      i -= 1;
      j -= 1;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      misses.push({ expected: b[j - 1], typed: '_omit' });
      j -= 1;
    } else {
      i -= 1;
    }
  }

  const out = [];
  for (let k = 0; k < misses.length && out.length < 3; k += 1) {
    if (HEATMAP_VALID_KEYS.has(misses[k].expected)) {
      out.push(misses[k]);
    }
  }
  return out;
}

function recordAutocorrectToStats(original, replaced, timestamp) {
  const orig = String(original || '').trim().toLowerCase();
  const repl = String(replaced || '').trim().toLowerCase();
  if (!orig || !repl || orig === repl) return;

  const ts = Number(timestamp) || Date.now();
  const dayKey = getLocalDateKey(ts);
  const bucket = ensureDailyStatsBucket(dayKey);
  const estSaved = Math.max(2, Math.min(8, Math.round(repl.length * 0.75)));

  typingStats.totalCorrections += 1;
  typingStats.totalCharsSaved += estSaved;
  bucket.corrections += 1;
  bucket.charsSaved += estSaved;

  const pairKey = `${orig}\t${repl}`;
  const prevPair = typingStats.typoPairs[pairKey];
  if (prevPair) {
    prevPair.count += 1;
    prevPair.lastAt = ts;
  } else {
    typingStats.typoPairs[pairKey] = { original: orig, replaced: repl, count: 1, lastAt: ts };
    const pairKeys = Object.keys(typingStats.typoPairs);
    if (pairKeys.length > MAX_TYPO_PAIRS) {
      pairKeys.sort(
        (k1, k2) =>
          typingStats.typoPairs[k2].count - typingStats.typoPairs[k1].count ||
          typingStats.typoPairs[k2].lastAt - typingStats.typoPairs[k1].lastAt
      );
      for (let i = MAX_TYPO_PAIRS; i < pairKeys.length; i += 1) {
        delete typingStats.typoPairs[pairKeys[i]];
      }
    }
  }

  const misses = extractKeyMisses(orig, repl);
  for (let i = 0; i < misses.length; i += 1) {
    const exp = misses[i].expected;
    const typ = misses[i].typed;
    if (!typingStats.keyMisses[exp]) {
      typingStats.keyMisses[exp] = { count: 0, wrong: Object.create(null) };
    }
    typingStats.keyMisses[exp].count += 1;
    typingStats.keyMisses[exp].wrong[typ] = (typingStats.keyMisses[exp].wrong[typ] || 0) + 1;
  }
  if (misses.length > 0) {
    rebuildPersonalKeyDiscounts();
  }

  schedulePersistTypingStats();
}

function recordAutocorrectUndoToStats(original, replaced, timestamp) {
  const orig = String(original || '').trim().toLowerCase();
  const repl = String(replaced || '').trim().toLowerCase();
  typingStats.totalUndos += 1;
  if (typingStats.totalCorrections > 0) typingStats.totalCorrections -= 1;

  const dayKey = getLocalDateKey(timestamp || Date.now());
  const bucket = typingStats.daily[dayKey];
  if (bucket && bucket.corrections > 0) {
    bucket.corrections -= 1;
  }

  if (orig && repl) {
    const pairKey = `${orig}\t${repl}`;
    const entry = typingStats.typoPairs[pairKey];
    if (entry) {
      entry.count -= 1;
      if (entry.count <= 0) {
        delete typingStats.typoPairs[pairKey];
      }
    }

    const misses = extractKeyMisses(orig, repl);
    let keyMissChanged = false;
    for (let i = 0; i < misses.length; i += 1) {
      const exp = misses[i].expected;
      const typ = misses[i].typed;
      const km = typingStats.keyMisses[exp];
      if (!km) continue;
      if (km.wrong && km.wrong[typ] > 0) {
        km.wrong[typ] -= 1;
        if (km.wrong[typ] <= 0) {
          delete km.wrong[typ];
        }
        if (km.count > 0) km.count -= 1;
        keyMissChanged = true;
      } else if (km.count > 0) {
        km.count -= 1;
        keyMissChanged = true;
      }
      if (km.count <= 0 || !km.wrong || Object.keys(km.wrong).length === 0) {
        delete typingStats.keyMisses[exp];
        keyMissChanged = true;
      }
    }
    if (keyMissChanged) {
      rebuildPersonalKeyDiscounts();
    }
  }
  schedulePersistTypingStats();
}

function recordSuggestionAcceptedToStats(charsSaved, timestamp) {
  const ts = Number(timestamp) || Date.now();
  const dayKey = getLocalDateKey(ts);
  const bucket = ensureDailyStatsBucket(dayKey);
  const saved = Math.max(0, Math.min(64, Math.round(Number(charsSaved) || 0)));

  typingStats.totalSuggestionsAccepted += 1;
  typingStats.totalCharsSaved += saved;
  bucket.suggestions += 1;
  bucket.charsSaved += saved;
  schedulePersistTypingStats();
}

function recordSpeedBurstToStats(chars, durationMs, timestamp) {
  const c = Number(chars);
  const d = Number(durationMs);
  if (!Number.isFinite(c) || !Number.isFinite(d) || c < 5 || c > 500 || d < 500 || d > 120000) {
    return false;
  }
  const cpm = (c / d) * 60000;
  if (cpm < 20 || cpm > 1200) return false;
  typingStats.speedWindow.push({ chars: Math.round(c), durationMs: Math.round(d), at: Number(timestamp) || Date.now() });
  if (typingStats.speedWindow.length > MAX_SPEED_SAMPLES) {
    typingStats.speedWindow = typingStats.speedWindow.slice(-MAX_SPEED_SAMPLES);
  }
  schedulePersistTypingStats();
  return true;
}

function computeTypingStatsSummary() {
  const now = Date.now();
  const todayKey = getLocalDateKey(now);
  const todayBucket = typingStats.daily[todayKey] || { corrections: 0, suggestions: 0, charsSaved: 0 };

  let weekCorrections = 0;
  let weekSuggestions = 0;
  let weekCharsSaved = 0;
  for (let d = 0; d < 7; d += 1) {
    const dk = getLocalDateKey(now - d * 86400000);
    const b = typingStats.daily[dk];
    if (b) {
      weekCorrections += b.corrections || 0;
      weekSuggestions += b.suggestions || 0;
      weekCharsSaved += b.charsSaved || 0;
    }
  }

  let sumChars = 0;
  let sumMs = 0;
  for (let i = 0; i < typingStats.speedWindow.length; i += 1) {
    sumChars += typingStats.speedWindow[i].chars || 0;
    sumMs += typingStats.speedWindow[i].durationMs || 0;
  }
  const avgCpm = sumMs > 0 ? Math.round((sumChars / sumMs) * 60000) : 0;

  const topTypos = Object.keys(typingStats.typoPairs)
    .map((k) => ({ ...typingStats.typoPairs[k] }))
    .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    .slice(0, 10);

  const keyMissesOut = {};
  let totalKeyMisses = 0;
  for (const ch of Object.keys(typingStats.keyMisses)) {
    const item = typingStats.keyMisses[ch];
    if (!item || item.count <= 0) continue;
    totalKeyMisses += item.count;
    keyMissesOut[ch] = { count: item.count, wrong: { ...item.wrong } };
  }

  return {
    today: { ...todayBucket },
    last7Days: {
      corrections: weekCorrections,
      suggestions: weekSuggestions,
      charsSaved: weekCharsSaved
    },
    allTime: {
      corrections: typingStats.totalCorrections,
      suggestions: typingStats.totalSuggestionsAccepted,
      charsSaved: typingStats.totalCharsSaved,
      undos: typingStats.totalUndos
    },
    avgCpm,
    speedSamplesCount: typingStats.speedWindow.length,
    topTypos,
    keyMisses: keyMissesOut,
    totalKeyMisses,
    personalKeyActivePairs: personalKeyPairsCount,
    personalKeyVersion,
    personalKeyPairs: personalKeyActiveList.map((item) => ({ ...item }))
  };
}

