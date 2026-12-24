#!/usr/bin/env node
'use strict';

/**
 * Детерминированный снимок Top-5 подсказок и решений автокоррекции по всем dev-кейсам
 * benchmark_predict, benchmark_ksr, benchmark и benchmark_hard (плюс holdout, если он есть).
 *
 * Использование:
 *   node scripts/snapshot_rankings.js                       -> пишет temp/rankings_before.json
 *   node scripts/snapshot_rankings.js --out temp/after.json -> пишет в указанный файл
 *   node scripts/snapshot_rankings.js --compare             -> сверяет байт в байт с temp/rankings_before.json
 *   node scripts/snapshot_rankings.js --compare path.json   -> сверяет байт в байт с path.json
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EXTENSION_BASE, ADMIN_UI } = require('../tests/helpers/mock_sender');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SNAPSHOT_PATH = path.join(ROOT, 'temp', 'rankings_before.json');
const FIXED_NOW_MS = 1700000000000;

const { CASES: PREDICT_CASES } = require('./benchmark_predict');
const { SENTENCES: KSR_SENTENCES, tokenizeSentence, matchSuggestionSpan } = require('./benchmark_ksr');
const { TYPO_CASES, CONTEXT_PREFIX_CASES, VALID_WORDS } = require('./benchmark');
const { HARD_TYPO_CASES, VALID_HARD_WORDS, VALID_CONTEXT_PHRASES } = require('./benchmark_hard');

function parseArgs(argv) {
  const opts = {
    outPath: DEFAULT_SNAPSHOT_PATH,
    comparePath: null
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      opts.outPath = path.resolve(ROOT, argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--out=')) {
      opts.outPath = path.resolve(ROOT, arg.slice('--out='.length));
    } else if (arg === '--compare') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        opts.comparePath = path.resolve(ROOT, next);
        i += 1;
      } else {
        opts.comparePath = DEFAULT_SNAPSHOT_PATH;
      }
    } else if (arg.startsWith('--compare=')) {
      opts.comparePath = path.resolve(ROOT, arg.slice('--compare='.length));
    }
  }
  return opts;
}

function createRuntimeEnv() {
  const storageData = {
    ...require(path.join(ROOT, 'tests/helpers/disclosure')).accepted(),
    enabled: true,
    learningEnabled: true,
    autocorrectAggressiveness: 'normal',
    yoMode: 'force',
    keyboardProximity: true,
    adaptiveAutocorrect: true,
    hyphenSupport: true,
    ignoreUppercase: true,
    protectSlang: true,
    minAutocorrectLength: 3,
    bigramSuggestions: true,
    semanticRerank: true,
    neuralRerank: true,
    sessionVocabulary: true,
    showSuggestions: true,
    maxSuggestions: 5
  };
  const listeners = [];
  const chrome = {
    runtime: {
      lastError: null,
      getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(ROOT, rel),
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: { addListener() {} }
    },
    storage: {
      local: {
        get(defaults, cb) {
          const out = { ...defaults, ...storageData };
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          Object.assign(storageData, items);
          if (cb) cb();
          return Promise.resolve();
        }
      },
      onChanged: { addListener() {} }
    }
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    performance: globalThis.performance,
    URL,
    Date,
    Math,
    Map,
    Set,
    RegExp,
    Array,
    Object,
    JSON,
    Promise,
    Number,
    String,
    Boolean,
    Error,
    Float64Array,
    Int32Array,
    Uint8Array,
    Blob,
    Response,
    DecompressionStream,
    chrome,
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);

  for (const f of ['languages.js', 'settings.js', 'engine.js', 'background.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }

  function send(msg, sender = {}) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (resp) => {
        if (done) return;
        done = true;
        resolve(resp);
      };
      let handled = false;
      for (const fn of listeners) {
        if (fn(require(path.join(ROOT, 'tests/helpers/disclosure')).editorMessage(storageData, msg), sender, finish) === true) handled = true;
      }
      if (!handled && !done) reject(new Error('Unhandled message ' + msg.type));
    });
  }

  return { send, ctx, sandbox };
}

function top5(arr) {
  return Array.isArray(arr) ? arr.slice(0, 5) : [];
}

function clearCaches(ctx) {
  vm.runInContext(
    `queryCache.clear();
     if (typeof neuralLm !== "undefined" && neuralLm && typeof T9_ENGINE.clearNeuralContextCache === "function") {
       T9_ENGINE.clearNeuralContextCache(neuralLm);
       if ((neuralLm.ctxCache && neuralLm.ctxCache.size !== 0) || (neuralLm.kvCache && neuralLm.kvCache.size !== 0)) {
         throw new Error("Failed to clear neural context/KV caches");
       }
     }`,
    ctx
  );
}

async function snapshotPredictCases(send, ctx, cases) {
  const runOneMode = async (semanticRerank) => {
    clearCaches(ctx);
    const out = [];
    for (let i = 0; i < cases.length; i += 1) {
      const tc = cases[i];
      if (tc.type === 'next') {
        const res = await send({
          type: 'T9_NEXT_WORD',
          prevWord: tc.prevWord,
          prev2Word: tc.prev2Word || '',
          prev3Word: tc.prev3Word || '',
          prev4Word: tc.prev4Word || '',
          prevPunct: tc.prevPunct || '',
          prevClauseWord: tc.prevClauseWord || '',
          isBOS: Boolean(tc.isBOS),
          topicWords: tc.topicWords || [],
          semanticRerank,
          neuralRerank: semanticRerank,
          nowMs: FIXED_NOW_MS,
          limit: 5
        });
        out.push({
          idx: i,
          group: tc.group,
          type: 'next',
          top5: top5(res && res.suggestions)
        });
      } else {
        const res = await send({
          type: 'T9_QUERY',
          prefix: tc.prefix,
          prevWord: tc.prevWord || '',
          prev2Word: tc.prev2Word || '',
          prev3Word: tc.prev3Word || '',
          prev4Word: tc.prev4Word || '',
          prevPunct: tc.prevPunct || '',
          prevClauseWord: tc.prevClauseWord || '',
          isBOS: Boolean(tc.isBOS),
          topicWords: tc.topicWords || [],
          semanticRerank,
          neuralRerank: semanticRerank,
          nowMs: FIXED_NOW_MS,
          limit: 5
        });
        out.push({
          idx: i,
          group: tc.group,
          type: 'query',
          prefix: tc.prefix,
          top5: top5(res && res.suggestions),
          autocorrect: (res && res.autocorrect) || null
        });
      }
    }
    return out;
  };

  return {
    base: await runOneMode(false),
    full: await runOneMode(true)
  };
}

async function snapshotKsrSentences(send, ctx, sentences) {
  clearCaches(ctx);
  const fullMode = true;
  const out = [];

  for (let sIdx = 0; sIdx < sentences.length; sIdx += 1) {
    const sc = sentences[sIdx];
    const tokens = tokenizeSentence(sc.text);
    const sessAll = Array.isArray(sc.sessionWords) ? sc.sessionWords : [];
    const localTopic = [];
    const steps = [];
    let i = 0;

    while (i < tokens.length) {
      const cur = tokens[i];
      const prevTok = i > 0 ? tokens[i - 1] : null;
      const prev2Tok = i > 1 ? tokens[i - 2] : null;
      const prev3Tok = i > 2 ? tokens[i - 3] : null;
      const prev4Tok = i > 3 ? tokens[i - 4] : null;

      const prevPunct = prevTok ? prevTok.punctAfter.slice(-1) : '';
      const isSentenceEnd = prevPunct === '.' || prevPunct === '!' || prevPunct === '?';
      const isComma = prevPunct === ',';
      const isBOS = i === 0 || isSentenceEnd;

      const prevWord = !prevTok || isSentenceEnd || isComma ? '' : prevTok.word;
      const prev2Word = prevWord && prev2Tok && !prev2Tok.punctAfter ? prev2Tok.word : '';
      const prev3Word = prev2Word && prev3Tok && !prev3Tok.punctAfter ? prev3Tok.word : '';
      const prev4Word = prev3Word && prev4Tok && !prev4Tok.punctAfter ? prev4Tok.word : '';
      const prevClauseWord = isComma && prevTok ? prevTok.word : '';
      const leftContext = [];
      if (isComma && prevTok) {
        for (let k = i - 1; k >= 0 && leftContext.length < 6; k -= 1) {
          if (k < i - 1 && /[.!?;:]/.test(tokens[k].punctAfter)) break;
          leftContext.push(tokens[k].word);
        }
        leftContext.reverse();
      } else if (prevWord) {
        for (let k = i - 1; k >= 0 && leftContext.length < 8; k -= 1) {
          if (k < i - 1 && /[.!?;:,]/.test(tokens[k].punctAfter)) break;
          leftContext.push(tokens[k].word);
        }
        leftContext.reverse();
      }

      let acceptedSpan = 0;
      if (prevWord || isComma) {
        const nw = await send({
          type: 'T9_NEXT_WORD',
          prevWord,
          prev2Word,
          prev3Word,
          prev4Word,
          leftContext,
          prevPunct,
          prevClauseWord,
          isBOS,
          sessionWords: sessAll,
          topicWords: localTopic.slice(-16),
          semanticRerank: fullMode,
          neuralRerank: fullMode,
          nowMs: FIXED_NOW_MS,
          limit: 5
        });
        const sug = top5(nw && nw.suggestions);
        steps.push({ tok: i, kind: 'next', top5: sug });
        acceptedSpan = matchSuggestionSpan(sug, tokens, i, 1);
      }

      if (acceptedSpan === 0) {
        const wLen = cur.word.length;
        for (let c = 1; c < wLen; c += 1) {
          const pref = cur.word.slice(0, c);
          const prefLow = pref.toLowerCase();
          const prefSess =
            sessAll.length > 0
              ? sessAll.filter((it) => it.word.toLowerCase().startsWith(prefLow))
              : [];
          const q = await send({
            type: 'T9_QUERY',
            prefix: pref,
            prevWord,
            prev2Word,
            prev3Word,
            prev4Word,
            leftContext,
            prevPunct,
            prevClauseWord,
            isBOS,
            sessionWords: prefSess,
            topicWords: localTopic.slice(-16),
            semanticRerank: fullMode,
            neuralRerank: fullMode,
            nowMs: FIXED_NOW_MS,
            limit: 5
          });
          const sug = top5(q && q.suggestions);
          steps.push({ tok: i, kind: 'query', p: pref, top5: sug });
          const span = matchSuggestionSpan(sug, tokens, i, 1);
          if (span > 0) {
            let spanChars = 0;
            for (let s = 0; s < span; s += 1) {
              spanChars += tokens[i + s].word.length + (s < span - 1 ? 1 : 0);
            }
            if (spanChars - c >= 2) {
              acceptedSpan = span;
              break;
            }
          }
        }
      }

      const advance = acceptedSpan > 0 ? acceptedSpan : 1;
      for (let s = 0; s < advance; s += 1) {
        const tk = tokens[i + s];
        if (tk.word.length >= 4) localTopic.push(tk.word.toLowerCase());
      }
      i += advance;
    }

    out.push({ idx: sIdx, group: sc.group, steps });
  }

  return out;
}

async function snapshotAutocorrectBench(send, ctx) {
  clearCaches(ctx);
  const typoCases = [];
  for (let i = 0; i < TYPO_CASES.length; i += 1) {
    const tc = TYPO_CASES[i];
    const ac = await send({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || '',
      nowMs: FIXED_NOW_MS
    });
    const q = await send({
      type: 'T9_QUERY',
      prefix: tc.word,
      prevWord: tc.prevWord || '',
      nowMs: FIXED_NOW_MS,
      limit: 5
    });
    typoCases.push({
      idx: i,
      group: tc.group,
      word: tc.word,
      prevWord: tc.prevWord || '',
      autocorrect: (ac && ac.autocorrect) || null,
      reason: (ac && ac.autocorrectReason) || null,
      replacePrevWord: Boolean(ac && ac.replacePrevWord),
      top5: top5(q && q.suggestions)
    });
  }

  const contextPrefixCases = [];
  for (let i = 0; i < CONTEXT_PREFIX_CASES.length; i += 1) {
    const cc = CONTEXT_PREFIX_CASES[i];
    const q = await send({
      type: 'T9_QUERY',
      prefix: cc.prefix,
      prevWord: cc.prevWord || '',
      prev2Word: cc.prev2Word || '',
      nowMs: FIXED_NOW_MS,
      limit: 5
    });
    contextPrefixCases.push({
      idx: i,
      prefix: cc.prefix,
      top5: top5(q && q.suggestions)
    });
  }

  const validWords = [];
  for (let i = 0; i < VALID_WORDS.length; i += 1) {
    const vw = VALID_WORDS[i];
    const ac = await send({
      type: 'T9_AUTOCORRECT',
      word: vw,
      nowMs: FIXED_NOW_MS
    });
    validWords.push({
      word: vw,
      autocorrect: (ac && ac.autocorrect) || null,
      reason: (ac && ac.autocorrectReason) || null
    });
  }

  const aggressivenessModes = {};
  const sampleSubset = TYPO_CASES.slice(0, 35);
  for (const mode of ['soft', 'normal', 'strict']) {
    const subTypo = [];
    for (let i = 0; i < sampleSubset.length; i += 1) {
      const tc = sampleSubset[i];
      const mr = await send({
        type: 'T9_AUTOCORRECT',
        word: tc.word,
        prevWord: tc.prevWord || '',
        aggressiveness: mode,
        nowMs: FIXED_NOW_MS
      });
      subTypo.push((mr && mr.autocorrect) || null);
    }
    const subValid = [];
    for (let i = 0; i < VALID_WORDS.length; i += 1) {
      const vr = await send({
        type: 'T9_AUTOCORRECT',
        word: VALID_WORDS[i],
        aggressiveness: mode,
        nowMs: FIXED_NOW_MS
      });
      subValid.push((vr && vr.autocorrect) || null);
    }
    aggressivenessModes[mode] = { typo: subTypo, valid: subValid };
  }

  return { typoCases, contextPrefixCases, validWords, aggressivenessModes };
}

async function snapshotHardBench(send, ctx, sandbox) {
  clearCaches(ctx);
  const hardTypos = [];
  for (let i = 0; i < HARD_TYPO_CASES.length; i += 1) {
    const tc = HARD_TYPO_CASES[i];
    const ac = await send({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || '',
      prev2Word: tc.prev2Word || '',
      nowMs: FIXED_NOW_MS
    });
    const q = await send({
      type: 'T9_QUERY',
      prefix: tc.word,
      prevWord: tc.prevWord || '',
      prev2Word: tc.prev2Word || '',
      nowMs: FIXED_NOW_MS,
      limit: 5
    });
    hardTypos.push({
      idx: i,
      group: tc.group,
      word: tc.word,
      prevWord: tc.prevWord || '',
      prev2Word: tc.prev2Word || '',
      autocorrect: (ac && ac.autocorrect) || null,
      reason: (ac && ac.autocorrectReason) || null,
      replacePrevWord: Boolean(ac && ac.replacePrevWord),
      top5: top5(q && q.suggestions)
    });
  }

  const validHardWords = [];
  for (let i = 0; i < VALID_HARD_WORDS.length; i += 1) {
    const vw = VALID_HARD_WORDS[i];
    const r = await send({
      type: 'T9_AUTOCORRECT',
      word: vw,
      nowMs: FIXED_NOW_MS
    });
    validHardWords.push({
      word: vw,
      autocorrect: (r && r.autocorrect) || null
    });
  }

  const validContextPhrases = [];
  for (let i = 0; i < VALID_CONTEXT_PHRASES.length; i += 1) {
    const vc = VALID_CONTEXT_PHRASES[i];
    const r = await send({
      type: 'T9_AUTOCORRECT',
      word: vc.word,
      prevWord: vc.prevWord,
      prev2Word: vc.prev2Word || '',
      nowMs: FIXED_NOW_MS
    });
    validContextPhrases.push({
      prev2Word: vc.prev2Word || '',
      prevWord: vc.prevWord,
      word: vc.word,
      autocorrect: (r && r.autocorrect) || null
    });
  }

  // Personal model check (always executed last because it mutates typingStats)
  const baseAdj = await send({ type: 'T9_AUTOCORRECT', word: 'какре', nowMs: FIXED_NOW_MS });
  for (let i = 0; i < 3; i += 1) {
    await send({
      type: 'T9_LOG_AUTOCORRECT',
      id: `snap-adj-${i}`,
      original: 'ртчет',
      replaced: 'отчет',
      timestamp: FIXED_NOW_MS + i
    });
  }
  const afterAdj = await send({ type: 'T9_AUTOCORRECT', word: 'какре', nowMs: FIXED_NOW_MS + 10 });
  for (let i = 0; i < 3; i += 1) {
    await send({
      type: 'T9_LOG_AUTOCORRECT',
      id: `snap-omit-${i}`,
      original: 'првет',
      replaced: 'привет',
      timestamp: FIXED_NOW_MS + 20 + i
    });
  }
  const stAfterPersonal = await send({ type: 'T9_STATS' }, ADMIN_UI);
  const omitPair = (stAfterPersonal.typingStats.personalKeyPairs || []).find(
    (p) => p.kind === 'omit' && p.expected === 'и'
  );
  const omitDl = sandbox.T9_ENGINE.computeWeightedDamerauLevenshtein(
    'првет',
    'привет',
    sandbox.T9_LANGUAGE_REGISTRY.languageMap.ru,
    true,
    1,
    { _omit: { 'и': omitPair ? omitPair.discount : 0 } }
  );

  return {
    hardTypos,
    validHardWords,
    validContextPhrases,
    personalModel: {
      baseAdj: (baseAdj && baseAdj.autocorrect) || null,
      afterAdj: (afterAdj && afterAdj.autocorrect) || null,
      omitDiscount: omitPair ? Number(omitPair.discount.toFixed(6)) : 0,
      omitCost: Number(omitDl.cost.toFixed(6))
    }
  };
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function findFirstDiffLine(expectedStr, actualStr) {
  const expLines = expectedStr.split('\n');
  const actLines = actualStr.split('\n');
  const maxLen = Math.max(expLines.length, actLines.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (expLines[i] !== actLines[i]) {
      return {
        line: i + 1,
        expected: expLines[i] === undefined ? '<EOF>' : expLines[i],
        actual: actLines[i] === undefined ? '<EOF>' : actLines[i]
      };
    }
  }
  return null;
}

async function generateSnapshotJson() {
  const { send, ctx, sandbox } = createRuntimeEnv();
  await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);

  const predict = await snapshotPredictCases(send, ctx, PREDICT_CASES);
  const ksr = await snapshotKsrSentences(send, ctx, KSR_SENTENCES);
  const bench = await snapshotAutocorrectBench(send, ctx);
  const benchHard = await snapshotHardBench(send, ctx, sandbox);

  const payload = {
    schemaVersion: 1,
    fixedNowMs: FIXED_NOW_MS,
    benchmark_predict: predict,
    benchmark_ksr: ksr,
    benchmark: bench,
    benchmark_hard: benchHard
  };

  return JSON.stringify(payload, null, 2) + '\n';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const t0 = performance.now();
  const jsonText = await generateSnapshotJson();
  const buf = Buffer.from(jsonText, 'utf8');
  const hash = sha256(buf);
  const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);

  if (opts.comparePath) {
    if (!fs.existsSync(opts.comparePath)) {
      console.error(`[Snapshot] Reference file not found: ${opts.comparePath}`);
      process.exit(1);
    }
    const refBuf = fs.readFileSync(opts.comparePath);
    const refHash = sha256(refBuf);
    if (buf.equals(refBuf)) {
      console.log(
        `[Snapshot] MATCH (byte-identical): ${buf.length} bytes, sha256=${hash} (${elapsedSec} s)`
      );
      return;
    }
    const diff = findFirstDiffLine(refBuf.toString('utf8'), jsonText);
    console.error(`[Snapshot] MISMATCH vs ${opts.comparePath}`);
    console.error(`  expected: ${refBuf.length} bytes, sha256=${refHash}`);
    console.error(`  actual  : ${buf.length} bytes, sha256=${hash}`);
    if (diff) {
      console.error(`  first diff at line ${diff.line}:`);
      console.error(`    - ${diff.expected}`);
      console.error(`    + ${diff.actual}`);
    }
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(opts.outPath, buf);
  console.log(
    `[Snapshot] Wrote ${path.relative(ROOT, opts.outPath)} (${buf.length} bytes, sha256=${hash}) in ${elapsedSec} s`
  );
}

main().catch((err) => {
  console.error('SNAPSHOT ERROR:', err);
  process.exit(1);
});
