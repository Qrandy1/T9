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
        ...(item.speed ? { speed: cleanSpeed(item.speed) } : {}),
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

function writeTypingStatsToStorage(expectedEpoch) {
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return Promise.resolve({ skipped: true });
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  pendingSelfTypingStatsWrites += 1;
  let decremented = false;
  const done = () => {
    if (!decremented) {
      decremented = true;
      pendingSelfTypingStatsWrites = Math.max(0, pendingSelfTypingStatsWrites - 1);
    }
  };
  return storageLocalSetAsync({ typingStats: serializeTypingStats() }, expectedEpoch).then(
    (res) => {
      done();
      return res;
    },
    (err) => {
      done();
      throw err;
    }
  );
}

function persistTypingStatsImmediate() {
  if (saveTypingStatsTimer) {
    clearTimeout(saveTypingStatsTimer);
    saveTypingStatsTimer = null;
  }
  return writeTypingStatsToStorage(storageResetEpoch);
}

function schedulePersistTypingStats() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveTypingStatsTimer) clearTimeout(saveTypingStatsTimer);
  const epoch = storageResetEpoch;
  saveTypingStatsTimer = setTimeout(() => {
    saveTypingStatsTimer = null;
    if (epoch !== storageResetEpoch) return;
    writeTypingStatsToStorage(epoch).catch(() => {});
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

function removePersonalKeyPair(rawTyped, rawExpected, deferPersist = false) {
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
  if (!deferPersist) persistTypingStatsImmediate().catch(() => {});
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

  // In aggregate-only mode neither word pairs nor the derived key heatmap
  // learn from the text, while the existing numeric correction count remains.
  if (!bgStoreOriginalWords) {
    schedulePersistTypingStats();
    return;
  }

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

  if (bgStoreOriginalWords && orig && repl) {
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

function cleanSpeed(raw = {}) {
  const integer = value => Number.isSafeInteger(value) ? value : 0;
  return {
    activeMs: Math.max(0, integer(raw.activeMs)),
    // Older daily buckets included all edits in both rates.
    activeManual: Math.max(0, integer(raw.activeManual ?? raw.manual)),
    activeOutput: integer(raw.activeOutput ?? raw.output),
    manual: Math.max(0, integer(raw.manual)),
    output: integer(raw.output),
    suggested: integer(raw.suggested)
  };
}

function addSpeedTotals(total, part) {
  if (!part) return;
  for (const key of Object.keys(total)) total[key] += part[key];
}

function recordTypingSpeed(batch) {
  if (!bgSettings.typingSpeedEnabled || !batch || typeof batch !== 'object') return;
  const day = getLocalDateKey(Date.now());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const key = batch.day === getLocalDateKey(yesterday) ? batch.day : day;
  const bucket = ensureDailyStatsBucket(key);
  bucket.speed = cleanSpeed(bucket.speed);
  addSpeedTotals(bucket.speed, cleanSpeed(batch));
  schedulePersistTypingStats();
}

function speedSummary(values) {
  const speed = cleanSpeed(values);
  const rate = n => speed.activeMs ? Math.max(0, n) * 60000 / speed.activeMs : 0;
  for (const [key, count] of [['manual', speed.activeManual], ['output', speed.activeOutput]]) {
    speed[key + 'Cpm'] = Math.round(rate(count));
    speed[key + 'Wpm'] = Math.round(rate(count) * 2) / 10;
  }
  return speed;
}

function computeTypingStatsSummary() {
  const now = Date.now();
  const todayKey = getLocalDateKey(now);
  const todayBucket = typingStats.daily[todayKey] || { corrections: 0, suggestions: 0, charsSaved: 0 };

  const weekSpeed = cleanSpeed();
  let weekCorrections = 0;
  let weekSuggestions = 0;
  let weekCharsSaved = 0;
  for (let d = 0; d < 7; d += 1) {
    const date = new Date(now);
    date.setDate(date.getDate() - d);
    const dk = getLocalDateKey(date);
    const b = typingStats.daily[dk];
    if (b) {
      addSpeedTotals(weekSpeed, b.speed);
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
    today: { ...todayBucket, speed: speedSummary(todayBucket.speed) },
    last7Days: {
      speed: speedSummary(weekSpeed),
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

// =========================================================================
// Локальные агрегатные метрики полезности (usageMetrics v2 — строго без слов)
// =========================================================================
function createEmptyLatencyHistogram() {
  return {
    buckets: new Array(USAGE_LATENCY_BUCKET_COUNT).fill(0),
    count: 0,
    sumMs: 0
  };
}

function createEmptyMsgLatencyStats() {
  return {
    ready: createEmptyLatencyHistogram(),
    engine: createEmptyLatencyHistogram(),
    client: createEmptyLatencyHistogram(),
    render: createEmptyLatencyHistogram(),
    cacheHits: 0,
    cacheMisses: 0
  };
}

function normalizeSuggestionViews(raw) {
  const views = {};
  for (const type of VIEW_TYPES) {
    views[type] = {};
    for (const key of VIEW_EVENTS) views[type][key] = toSafeCount(raw?.[type]?.[key]);
  }
  return views;
}

function recordSuggestionView(type, event) {
  if (!VIEW_TYPES.includes(type) || !VIEW_EVENTS.includes(event)) return;
  usageMetrics.views[type][event] += 1;
  schedulePersistUsageMetrics();
}

function createEmptyUsageMetrics() {
  const autocorrect = Object.create(null);
  for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
    autocorrect[USAGE_AUTOCORRECT_TYPES[i]] = { applied: 0, undone: 0, lateEdited: 0 };
  }
  const sources = Object.create(null);
  for (let i = 0; i < USAGE_SUGGESTION_SOURCES.length; i += 1) {
    sources[USAGE_SUGGESTION_SOURCES[i]] = 0;
  }
  const byMessageType = Object.create(null);
  for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
    byMessageType[USAGE_LATENCY_MSG_TYPES[i]] = createEmptyMsgLatencyStats();
  }
  return {
    version: USAGE_METRICS_VERSION,
    seriesVersion: USAGE_METRICS_VERSION,
    legacySeriesDiscarded: false,
    views: normalizeSuggestionViews(),
    suggestions: {
      shown: 0,
      acceptedRank1: 0,
      acceptedRank2: 0,
      acceptedRank3Plus: 0,
      dismissed: 0
    },
    sources,
    autocorrect,
    latency: {
      ready: createEmptyLatencyHistogram(),
      engine: createEmptyLatencyHistogram(),
      client: createEmptyLatencyHistogram(),
      render: createEmptyLatencyHistogram(),
      byMessageType
    }
  };
}

function toSafeCount(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(1000000000, Math.floor(n));
}

function normalizeLatencyHistogram(rawHist) {
  const out = createEmptyLatencyHistogram();
  if (!rawHist || typeof rawHist !== 'object' || Array.isArray(rawHist)) return out;
  let bucketSum = 0;
  if (Array.isArray(rawHist.buckets)) {
    for (let i = 0; i < USAGE_LATENCY_BUCKET_COUNT; i += 1) {
      const c = toSafeCount(rawHist.buckets[i]);
      out.buckets[i] = c;
      bucketSum += c;
    }
  }
  const rawCount = toSafeCount(rawHist.count);
  out.count = Math.max(rawCount, bucketSum);
  const rawSum = Number(rawHist.sumMs);
  out.sumMs = Number.isFinite(rawSum) && rawSum >= 0 ? Math.round(rawSum * 100) / 100 : 0;
  return out;
}

function serializeLatencyHistogram(hist) {
  const h = hist || createEmptyLatencyHistogram();
  return {
    buckets: Array.isArray(h.buckets)
      ? h.buckets.slice(0, USAGE_LATENCY_BUCKET_COUNT).map((v) => toSafeCount(v))
      : new Array(USAGE_LATENCY_BUCKET_COUNT).fill(0),
    count: toSafeCount(h.count),
    sumMs: Number.isFinite(h.sumMs) && h.sumMs >= 0 ? Math.round(h.sumMs * 100) / 100 : 0
  };
}

function normalizeUsageMetrics(raw) {
  const out = createEmptyUsageMetrics();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

  // Серии старой схемы (v1 с объединёнными гистограммами и сниппетами) НЕ объединяются с v2.
  const rawVersion = Number(raw.version) || 1;
  if (rawVersion !== USAGE_METRICS_VERSION) {
    out.legacySeriesDiscarded = true;
    return out;
  }

  out.legacySeriesDiscarded = Boolean(raw.legacySeriesDiscarded);
  out.views = normalizeSuggestionViews(raw.views);

  if (raw.suggestions && typeof raw.suggestions === 'object' && !Array.isArray(raw.suggestions)) {
    out.suggestions.shown = toSafeCount(raw.suggestions.shown);
    out.suggestions.acceptedRank1 = toSafeCount(raw.suggestions.acceptedRank1);
    out.suggestions.acceptedRank2 = toSafeCount(raw.suggestions.acceptedRank2);
    out.suggestions.acceptedRank3Plus = toSafeCount(raw.suggestions.acceptedRank3Plus);
    out.suggestions.dismissed = toSafeCount(raw.suggestions.dismissed);
  }

  if (raw.sources && typeof raw.sources === 'object' && !Array.isArray(raw.sources)) {
    for (let i = 0; i < USAGE_SUGGESTION_SOURCES.length; i += 1) {
      const k = USAGE_SUGGESTION_SOURCES[i];
      out.sources[k] = toSafeCount(raw.sources[k]);
    }
  }

  if (raw.autocorrect && typeof raw.autocorrect === 'object' && !Array.isArray(raw.autocorrect)) {
    for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
      const t = USAGE_AUTOCORRECT_TYPES[i];
      const item = raw.autocorrect[t];
      if (!item || typeof item !== 'object') continue;
      out.autocorrect[t] = {
        applied: toSafeCount(item.applied),
        undone: toSafeCount(item.undone),
        lateEdited: toSafeCount(item.lateEdited)
      };
    }
  }

  if (raw.latency && typeof raw.latency === 'object' && !Array.isArray(raw.latency)) {
    for (let i = 0; i < USAGE_LATENCY_STAGES.length; i += 1) {
      const st = USAGE_LATENCY_STAGES[i];
      out.latency[st] = normalizeLatencyHistogram(raw.latency[st]);
    }
    if (raw.latency.byMessageType && typeof raw.latency.byMessageType === 'object') {
      for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
        const mt = USAGE_LATENCY_MSG_TYPES[i];
        const rawMt = raw.latency.byMessageType[mt];
        if (!rawMt || typeof rawMt !== 'object') continue;
        const dst = createEmptyMsgLatencyStats();
        for (let j = 0; j < USAGE_LATENCY_STAGES.length; j += 1) {
          const st = USAGE_LATENCY_STAGES[j];
          dst[st] = normalizeLatencyHistogram(rawMt[st]);
        }
        dst.cacheHits = toSafeCount(rawMt.cacheHits);
        dst.cacheMisses = toSafeCount(rawMt.cacheMisses);
        out.latency.byMessageType[mt] = dst;
      }
    }
  }

  return out;
}

function serializeUsageMetrics(sourceObj) {
  const src = sourceObj || usageMetrics;
  const autocorrectOut = {};
  for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
    const t = USAGE_AUTOCORRECT_TYPES[i];
    const item = (src.autocorrect && src.autocorrect[t]) || { applied: 0, undone: 0, lateEdited: 0 };
    autocorrectOut[t] = {
      applied: toSafeCount(item.applied),
      undone: toSafeCount(item.undone),
      lateEdited: toSafeCount(item.lateEdited)
    };
  }
  const sourcesOut = {};
  for (let i = 0; i < USAGE_SUGGESTION_SOURCES.length; i += 1) {
    const s = USAGE_SUGGESTION_SOURCES[i];
    sourcesOut[s] = toSafeCount(src.sources && src.sources[s]);
  }
  const byMessageTypeOut = {};
  for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
    const mt = USAGE_LATENCY_MSG_TYPES[i];
    const row = (src.latency && src.latency.byMessageType && src.latency.byMessageType[mt]) || createEmptyMsgLatencyStats();
    byMessageTypeOut[mt] = {
      ready: serializeLatencyHistogram(row.ready),
      engine: serializeLatencyHistogram(row.engine),
      client: serializeLatencyHistogram(row.client),
      render: serializeLatencyHistogram(row.render),
      cacheHits: toSafeCount(row.cacheHits),
      cacheMisses: toSafeCount(row.cacheMisses)
    };
  }
  return {
    version: USAGE_METRICS_VERSION,
    seriesVersion: USAGE_METRICS_VERSION,
    legacySeriesDiscarded: Boolean(src.legacySeriesDiscarded),
    suggestions: {
      shown: toSafeCount(src.suggestions && src.suggestions.shown),
      acceptedRank1: toSafeCount(src.suggestions && src.suggestions.acceptedRank1),
      acceptedRank2: toSafeCount(src.suggestions && src.suggestions.acceptedRank2),
      acceptedRank3Plus: toSafeCount(src.suggestions && src.suggestions.acceptedRank3Plus),
      dismissed: toSafeCount(src.suggestions && src.suggestions.dismissed)
    },
    views: normalizeSuggestionViews(src.views),
    sources: sourcesOut,
    autocorrect: autocorrectOut,
    latency: {
      ready: serializeLatencyHistogram(src.latency && src.latency.ready),
      engine: serializeLatencyHistogram(src.latency && src.latency.engine),
      client: serializeLatencyHistogram(src.latency && src.latency.client),
      render: serializeLatencyHistogram(src.latency && src.latency.render),
      byMessageType: byMessageTypeOut
    }
  };
}

function writeUsageMetricsToStorage(expectedEpoch) {
  if (expectedEpoch !== undefined && expectedEpoch !== storageResetEpoch) return Promise.resolve({ skipped: true });
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return Promise.resolve();
  pendingSelfUsageMetricsWrites += 1;
  let decremented = false;
  const done = () => {
    if (!decremented) {
      decremented = true;
      pendingSelfUsageMetricsWrites = Math.max(0, pendingSelfUsageMetricsWrites - 1);
    }
  };
  return storageLocalSetAsync({ usageMetrics: serializeUsageMetrics() }, expectedEpoch).then(
    (res) => {
      done();
      return res;
    },
    (err) => {
      done();
      throw err;
    }
  );
}

function persistUsageMetricsImmediate() {
  if (saveUsageMetricsTimer) {
    clearTimeout(saveUsageMetricsTimer);
    saveUsageMetricsTimer = null;
  }
  return writeUsageMetricsToStorage(storageResetEpoch);
}

function schedulePersistUsageMetrics() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (saveUsageMetricsTimer) clearTimeout(saveUsageMetricsTimer);
  const epoch = storageResetEpoch;
  saveUsageMetricsTimer = setTimeout(() => {
    saveUsageMetricsTimer = null;
    if (epoch !== storageResetEpoch) return;
    writeUsageMetricsToStorage(epoch).catch(() => {});
  }, 1200);
}

function resetUsageMetricsState() {
  usageMetrics = createEmptyUsageMetrics();
  recentAutocorrectMetricMap.clear();
  if (saveUsageMetricsTimer) {
    clearTimeout(saveUsageMetricsTimer);
    saveUsageMetricsTimer = null;
  }
}

function classifyAutocorrectMetricType(rawReason, isSnippet, original, replaced) {
  if (isSnippet) return 'snippet';
  const r = String(rawReason || '').trim().toLowerCase();
  if (r === 'snippet') return 'snippet';
  if (r === 'punctuation' || r === 'comma' || r === 'smart-comma') return 'punctuation';
  if (r === 'lookback') return 'lookback';
  if (r === 'layout') return 'layout';
  if (r === 'split' || r === 'join' || r === 'split/merge') return 'split/merge';
  if (r === 'ru-morph' || r === 'morph' || r === 'context') return 'ru-morph';
  if (USAGE_AUTOCORRECT_TYPE_SET.has(r)) return r;
  if (typeof original === 'string' && typeof replaced === 'string') {
    const origHasSpace = original.trim().indexOf(' ') !== -1;
    const replHasSpace = replaced.trim().indexOf(' ') !== -1;
    if (origHasSpace !== replHasSpace) return 'split/merge';
  }
  return 'typo';
}

function normalizeUsageSource(rawSource) {
  const s = String(rawSource || '').trim();
  return USAGE_SUGGESTION_SOURCE_SET.has(s) ? s : '';
}

function metricTrackingId(rawId) {
  if (bgStoreOriginalWords) return rawId;
  const id = typeof rawId === 'string' ? rawId : '';
  // Content uses ac/sn/punct-<numeric epoch>-<numeric sequence>. Do not retain
  // arbitrary sender-provided strings as RAM metric IDs when opted out.
  return /^(?:ac|sn|punct)-[0-9]{1,16}-[0-9]{1,10}$/.test(id) ? id : '';
}

function rememberRecentAutocorrectMetric(logId, metricType, timestamp) {
  if (!logId) return;
  const row = { type: metricType, undone: false, lateEdited: false };
  if (!bgStoreOriginalWords) row.timestamp = Number(timestamp) || Date.now();
  recentAutocorrectMetricMap.set(logId, row);
  if (recentAutocorrectMetricMap.size > MAX_RECENT_AC_METRIC_IDS) {
    const oldestKey = recentAutocorrectMetricMap.keys().next().value;
    if (oldestKey !== undefined) recentAutocorrectMetricMap.delete(oldestKey);
  }
}

function recordUsageSuggestionShown(rawCount) {
  const delta = Math.max(1, Math.min(20, Math.round(Number(rawCount) || 1)));
  usageMetrics.suggestions.shown += delta;
  schedulePersistUsageMetrics();
}

function recordUsageSuggestionAccepted(rawRank, rawSource) {
  const rank = Number(rawRank);
  if (Number.isFinite(rank) && rank >= 3) {
    usageMetrics.suggestions.acceptedRank3Plus += 1;
  } else if (Number.isFinite(rank) && rank === 2) {
    usageMetrics.suggestions.acceptedRank2 += 1;
  } else {
    usageMetrics.suggestions.acceptedRank1 += 1;
  }
  const src = normalizeUsageSource(rawSource);
  if (src) {
    usageMetrics.sources[src] = (usageMetrics.sources[src] || 0) + 1;
  }
  schedulePersistUsageMetrics();
}

function recordUsageSuggestionDismissed(rawCount) {
  const delta = Math.max(1, Math.min(20, Math.round(Number(rawCount) || 1)));
  usageMetrics.suggestions.dismissed += delta;
  schedulePersistUsageMetrics();
}

function recordUsageAutocorrectApplied(logId, rawReason, isSnippet, original, replaced, timestamp) {
  logId = metricTrackingId(logId);
  const metricType = classifyAutocorrectMetricType(rawReason, isSnippet, original, replaced);
  usageMetrics.autocorrect[metricType].applied += 1;
  if (logId) {
    rememberRecentAutocorrectMetric(logId, metricType, timestamp);
  }
  schedulePersistUsageMetrics();
  return metricType;
}

function recordUsageAutocorrectUndone(logId, rawReason, isSnippet, original, replaced) {
  logId = metricTrackingId(logId);
  const rec = logId ? recentAutocorrectMetricMap.get(logId) : null;
  if (!bgStoreOriginalWords && !rec) return false;
  if (rec && rec.undone) return false;
  const metricType = rec
    ? rec.type
    : classifyAutocorrectMetricType(rawReason, isSnippet, original, replaced);
  usageMetrics.autocorrect[metricType].undone += 1;
  if (rec) {
    rec.undone = true;
  } else if (logId) {
    recentAutocorrectMetricMap.set(logId, { type: metricType, undone: true, lateEdited: false });
  }
  schedulePersistUsageMetrics();
  return true;
}

function recordUsageAutocorrectLateEdit(logId, rawReason, original, replaced) {
  logId = metricTrackingId(logId);
  const rec = logId ? recentAutocorrectMetricMap.get(logId) : null;
  if (!bgStoreOriginalWords && !rec) return false;
  if (rec && (rec.undone || rec.lateEdited)) return false;
  const metricType = rec
    ? rec.type
    : classifyAutocorrectMetricType(rawReason, false, original, replaced);
  usageMetrics.autocorrect[metricType].lateEdited += 1;
  if (rec) {
    rec.lateEdited = true;
  } else if (logId) {
    recentAutocorrectMetricMap.set(logId, { type: metricType, undone: false, lateEdited: true });
  }
  schedulePersistUsageMetrics();
  return true;
}

function addLatencySampleToHistogram(hist, v) {
  if (!hist || !Array.isArray(hist.buckets)) return;
  let bucketIdx = USAGE_LATENCY_BOUNDS_MS.length;
  for (let i = 0; i < USAGE_LATENCY_BOUNDS_MS.length; i += 1) {
    if (v <= USAGE_LATENCY_BOUNDS_MS[i]) {
      bucketIdx = i;
      break;
    }
  }
  hist.buckets[bucketIdx] += 1;
  hist.count += 1;
  hist.sumMs += v;
}

function recordUsageLatencyStage(stage, ms, msgType, cacheHit) {
  if (!USAGE_LATENCY_STAGE_SET.has(stage)) return;
  const v = Number(ms);
  const validSample = Number.isFinite(v) && v >= 0 && v < 60000;
  if (validSample) {
    addLatencySampleToHistogram(usageMetrics.latency[stage], v);
  }
  if (msgType && USAGE_LATENCY_MSG_TYPE_SET.has(msgType)) {
    const mtBucket = usageMetrics.latency.byMessageType[msgType];
    if (mtBucket) {
      if (validSample) addLatencySampleToHistogram(mtBucket[stage], v);
      if (typeof cacheHit === 'boolean') {
        if (cacheHit) mtBucket.cacheHits += 1;
        else mtBucket.cacheMisses += 1;
      }
    }
  }
  if (validSample || typeof cacheHit === 'boolean') {
    schedulePersistUsageMetrics();
  }
}

function recordUsageLatency(ms, stage, msgType) {
  recordUsageLatencyStage(USAGE_LATENCY_STAGE_SET.has(stage) ? stage : 'client', ms, msgType);
}

function computeLatencyPercentileFromHistogram(buckets, totalCount, pct) {
  if (!totalCount || totalCount <= 0) return { ms: 0, label: '—', overflow: false };
  const target = Math.max(1, Math.ceil(totalCount * pct));
  let cum = 0;
  for (let i = 0; i < USAGE_LATENCY_BOUNDS_MS.length; i += 1) {
    cum += buckets[i] || 0;
    if (cum >= target) {
      const bound = USAGE_LATENCY_BOUNDS_MS[i];
      return { ms: bound, label: `≤${bound} мс`, overflow: false };
    }
  }
  const topBound = USAGE_LATENCY_BOUNDS_MS[USAGE_LATENCY_BOUNDS_MS.length - 1];
  return { ms: topBound, label: `>${topBound} мс`, overflow: true };
}

function summarizeLatencyHistogram(hist) {
  const h = hist || createEmptyLatencyHistogram();
  const p50 = computeLatencyPercentileFromHistogram(h.buckets, h.count, 0.5);
  const p95 = computeLatencyPercentileFromHistogram(h.buckets, h.count, 0.95);
  return {
    boundsMs: USAGE_LATENCY_BOUNDS_MS.slice(),
    buckets: h.buckets.slice(0, USAGE_LATENCY_BUCKET_COUNT),
    count: h.count,
    avgMs: h.count > 0 ? h.sumMs / h.count : 0,
    p50Ms: p50.ms,
    p50Label: p50.label,
    p50Overflow: p50.overflow,
    p95Ms: p95.ms,
    p95Label: p95.label,
    p95Overflow: p95.overflow
  };
}

function computeUsageMetricsSummary() {
  const snap = serializeUsageMetrics();
  const s = snap.suggestions;
  const acceptedTotal = s.acceptedRank1 + s.acceptedRank2 + s.acceptedRank3Plus;
  const acceptRate = s.shown > 0 ? acceptedTotal / s.shown : 0;

  let appliedTotal = 0;
  let undoneTotal = 0;
  let lateEditedTotal = 0;
  let coreApplied = 0;
  let coreUndone = 0;
  let coreLateEdited = 0;
  for (let i = 0; i < USAGE_AUTOCORRECT_TYPES.length; i += 1) {
    const t = USAGE_AUTOCORRECT_TYPES[i];
    const row = snap.autocorrect[t];
    appliedTotal += row.applied;
    undoneTotal += row.undone;
    lateEditedTotal += row.lateEdited;
    if (USAGE_CORE_AUTOCORRECT_TYPE_SET.has(t)) {
      coreApplied += row.applied;
      coreUndone += row.undone;
      coreLateEdited += row.lateEdited;
    }
  }
  const snippetRow = snap.autocorrect.snippet || { applied: 0, undone: 0, lateEdited: 0 };
  const punctuationRow = snap.autocorrect.punctuation || { applied: 0, undone: 0, lateEdited: 0 };

  const revertRate = appliedTotal > 0 ? undoneTotal / appliedTotal : 0;
  const totalEditRate = appliedTotal > 0 ? (undoneTotal + lateEditedTotal) / appliedTotal : 0;
  const coreRevertRate = coreApplied > 0 ? coreUndone / coreApplied : 0;
  const coreTotalEditRate = coreApplied > 0 ? (coreUndone + coreLateEdited) / coreApplied : 0;

  const readySum = summarizeLatencyHistogram(snap.latency.ready);
  const engineSum = summarizeLatencyHistogram(snap.latency.engine);
  const clientSum = summarizeLatencyHistogram(snap.latency.client);
  const renderSum = summarizeLatencyHistogram(snap.latency.render);
  const byMessageTypeSum = {};
  for (let i = 0; i < USAGE_LATENCY_MSG_TYPES.length; i += 1) {
    const mt = USAGE_LATENCY_MSG_TYPES[i];
    const row = snap.latency.byMessageType[mt] || createEmptyMsgLatencyStats();
    const hits = row.cacheHits || 0;
    const misses = row.cacheMisses || 0;
    const totalCacheChecks = hits + misses;
    byMessageTypeSum[mt] = {
      ready: summarizeLatencyHistogram(row.ready),
      engine: summarizeLatencyHistogram(row.engine),
      client: summarizeLatencyHistogram(row.client),
      render: summarizeLatencyHistogram(row.render),
      cacheHits: hits,
      cacheMisses: misses,
      cacheHitRate: totalCacheChecks > 0 ? hits / totalCacheChecks : 0
    };
  }
  const primaryLat = clientSum.count > 0 ? clientSum : engineSum;

  return {
    version: USAGE_METRICS_VERSION,
    seriesVersion: USAGE_METRICS_VERSION,
    legacySeriesDiscarded: Boolean(snap.legacySeriesDiscarded),
    suggestions: {
      ...s,
      acceptedTotal
    },
    acceptRate,
    views: snap.views,
    sources: {
      ...snap.sources,
      unknown: Math.max(0, acceptedTotal - Object.values(snap.sources).reduce((sum, n) => sum + n, 0))
    },
    autocorrect: snap.autocorrect,
    autocorrectTotals: {
      applied: appliedTotal,
      undone: undoneTotal,
      lateEdited: lateEditedTotal,
      coreApplied,
      coreUndone,
      coreLateEdited,
      nonSnippetApplied: coreApplied,
      nonSnippetUndone: coreUndone,
      nonSnippetLateEdited: coreLateEdited,
      snippetApplied: snippetRow.applied,
      snippetUndone: snippetRow.undone,
      snippetLateEdited: snippetRow.lateEdited,
      punctuationApplied: punctuationRow.applied,
      punctuationUndone: punctuationRow.undone,
      punctuationLateEdited: punctuationRow.lateEdited
    },
    revertRate,
    totalEditRate,
    nonSnippetRevertRate: coreRevertRate,
    nonSnippetTotalEditRate: coreTotalEditRate,
    coreRevertRate,
    coreTotalEditRate,
    semanticGate: {
      seriesVersion: USAGE_METRICS_VERSION,
      comparable: true,
      eligibleApplied: coreApplied,
      undone: coreUndone,
      lateEdited: coreLateEdited,
      revertRate: coreRevertRate,
      totalEditRate: coreTotalEditRate,
      minRequiredApplied: 500,
      maxRevertRate: 0.02,
      eligible: coreApplied >= 500 && coreRevertRate < 0.02
    },
    latency: {
      boundsMs: USAGE_LATENCY_BOUNDS_MS.slice(),
      ready: readySum,
      engine: engineSum,
      client: clientSum,
      render: renderSum,
      byMessageType: byMessageTypeSum,
      buckets: primaryLat.buckets,
      count: primaryLat.count,
      avgMs: primaryLat.avgMs,
      p50Ms: primaryLat.p50Ms,
      p50Label: primaryLat.p50Label,
      p50Overflow: primaryLat.p50Overflow,
      p95Ms: primaryLat.p95Ms,
      p95Label: primaryLat.p95Label,
      p95Overflow: primaryLat.p95Overflow
    }
  };
}

