#!/usr/bin/env node
'use strict';

/**
 * Абляция именованных скореров ядра T9 (Этап 14.5, Шаг 3).
 *
 * По очереди отключает каждый зарегистрированный скорер (через disabledScorers)
 * и измеряет дельту качества (ablated - baseline) по:
 *   - dev / holdout Predict (Top-1 п.п. и MRR)
 *   - dev / holdout KSR (Top-1 п.п.)
 *   - benchmark.js (typo recall и FP из 40)
 *   - benchmark_hard.js (hard typo recall и FP из 184)
 *
 * Скореры с |Δ| < 0.2 п.п. по всем метрикам и без влияния на FP и typo recall
 * помечаются как кандидаты на удаление.
 *
 * Использование:
 *   node scripts/ablation.js
 *   node scripts/ablation.js --only prefix.bos_starter,prefix.long_tail_penalty
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EXTENSION_BASE, ADMIN_UI } = require('../tests/helpers/mock_sender');

const ROOT = path.resolve(__dirname, '..');
const FIXED_NOW_MS = 1700000000000;

const { CASES: DEV_PRED_CASES, runMode: runPredictMode, loadHoldoutPredict, pctNum } = require('./benchmark_predict');
const { SENTENCES: DEV_KSR_SENTENCES, evalStream: runKsrStream, loadHoldoutKsr, ksrNum } = require('./benchmark_ksr');
const { TYPO_CASES, VALID_WORDS } = require('./benchmark');
const { HARD_TYPO_CASES, VALID_HARD_WORDS, VALID_CONTEXT_PHRASES } = require('./benchmark_hard');

function parseArgs(argv) {
  const opts = { only: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--only' && argv[i + 1]) {
      opts.only = new Set(argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean));
      i += 1;
    } else if (argv[i].startsWith('--only=')) {
      opts.only = new Set(argv[i].slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean));
    }
  }
  return opts;
}

function applyCaseSimple(suggestion, original) {
  if (!suggestion || !original) return suggestion;
  const first = original[0];
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return suggestion[0].toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

function createRuntimeEnv() {
  const storageData = {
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
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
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
        if (fn(msg, sender, finish) === true) handled = true;
      }
      if (!handled && !done) reject(new Error('Unhandled message ' + msg.type));
    });
  }
  return { send, ctx, sandbox };
}

async function evalAutocorrectSuite(send, ctx, disabledScorers) {
  vm.runInContext('queryCache.clear();', ctx);
  let benchHits = 0;
  for (const tc of TYPO_CASES) {
    const res = await send({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || '',
      nowMs: FIXED_NOW_MS,
      disabledScorers
    });
    if (res && res.autocorrect === tc.expected) benchHits += 1;
  }
  let benchFp = 0;
  for (const vw of VALID_WORDS) {
    const res = await send({
      type: 'T9_AUTOCORRECT',
      word: vw,
      nowMs: FIXED_NOW_MS,
      disabledScorers
    });
    const actual = res && res.autocorrect ? applyCaseSimple(res.autocorrect, vw) : null;
    if (actual && actual !== vw) benchFp += 1;
  }

  let hardHits = 0;
  for (const tc of HARD_TYPO_CASES) {
    const res = await send({
      type: 'T9_AUTOCORRECT',
      word: tc.word,
      prevWord: tc.prevWord || '',
      prev2Word: tc.prev2Word || '',
      nowMs: FIXED_NOW_MS,
      disabledScorers
    });
    const actual = res && res.autocorrect ? res.autocorrect : null;
    if (actual === tc.expected && (!tc.replacePrevWord || Boolean(res.replacePrevWord))) {
      hardHits += 1;
    }
  }
  let hardFp = 0;
  for (const vw of VALID_HARD_WORDS) {
    const r = await send({ type: 'T9_AUTOCORRECT', word: vw, nowMs: FIXED_NOW_MS, disabledScorers });
    const actual = r && r.autocorrect ? applyCaseSimple(r.autocorrect, vw) : null;
    if (actual && actual !== vw) hardFp += 1;
  }
  for (const vc of VALID_CONTEXT_PHRASES) {
    const r = await send({
      type: 'T9_AUTOCORRECT',
      word: vc.word,
      prevWord: vc.prevWord,
      prev2Word: vc.prev2Word || '',
      nowMs: FIXED_NOW_MS,
      disabledScorers
    });
    if (r && r.autocorrect && r.autocorrect.toLowerCase() !== vc.word.toLowerCase()) {
      hardFp += 1;
    }
  }
  return { benchHits, benchFp, hardHits, hardFp };
}

async function evaluateAll(send, ctx, holdoutPredCases, holdoutKsrSents, disabledScorers) {
  const extraOpts = { nowMs: FIXED_NOW_MS, disabledScorers };
  const devPred = await runPredictMode(send, ctx, true, DEV_PRED_CASES, extraOpts);
  const holdPred = await runPredictMode(send, ctx, true, holdoutPredCases, extraOpts);
  const devKsr = await runKsrStream(send, ctx, true, DEV_KSR_SENTENCES, extraOpts);
  const holdKsr = await runKsrStream(send, ctx, true, holdoutKsrSents, extraOpts);
  const ac = await evalAutocorrectSuite(send, ctx, disabledScorers);

  return {
    devPredTop1: pctNum(devPred.total.top1, devPred.total.count),
    devPredMrr: devPred.total.mrrSum / Math.max(1, devPred.total.count),
    holdPredTop1: pctNum(holdPred.total.top1, holdPred.total.count),
    holdPredMirrorTop1: pctNum(holdPred.byPart.mirror.top1, holdPred.byPart.mirror.count),
    holdPredMrr: holdPred.total.mrrSum / Math.max(1, holdPred.total.count),
    devKsrTop1: ksrNum(devKsr.total.rawKeys, devKsr.total.keysTop1),
    holdKsrTop1: ksrNum(holdKsr.total.rawKeys, holdKsr.total.keysTop1),
    holdKsrMirrorTop1: ksrNum(holdKsr.byPart.mirror.rawKeys, holdKsr.byPart.mirror.keysTop1),
    benchHits: ac.benchHits,
    benchFp: ac.benchFp,
    hardHits: ac.hardHits,
    hardFp: ac.hardFp
  };
}

function fmtDelta(v, decimals = 2) {
  const s = v.toFixed(decimals);
  return v > 0 ? `+${s}` : s;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const holdPredData = loadHoldoutPredict();
  const holdKsrData = loadHoldoutKsr();

  const { send, ctx, sandbox } = createRuntimeEnv();
  await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);

  const allScorers = sandbox.T9_ENGINE.listRegisteredScorers().filter((s) => s.ablatable);
  const targetScorers = opts.only ? allScorers.filter((s) => opts.only.has(s.id)) : allScorers;

  console.log(`[Ablation] Registered ablatable scorers: ${targetScorers.length}/${allScorers.length}`);
  console.log(`[Ablation] Running full baseline (dev + holdout + autocorrect/FP)...\n`);
  const t0 = performance.now();
  const base = await evaluateAll(send, ctx, holdPredData.cases, holdKsrData.sentences, null);

  console.log(
    `[Baseline] Dev Pred: Top-1=${base.devPredTop1.toFixed(1)}% MRR=${base.devPredMrr.toFixed(3)} | ` +
      `Hold Pred: Top-1=${base.holdPredTop1.toFixed(1)}% (mir=${base.holdPredMirrorTop1.toFixed(1)}%) MRR=${base.holdPredMrr.toFixed(3)} | ` +
      `Dev KSR=${base.devKsrTop1.toFixed(1)}% | Hold KSR=${base.holdKsrTop1.toFixed(1)}% (mir=${base.holdKsrMirrorTop1.toFixed(1)}%) | ` +
      `Bench=${base.benchHits}/${TYPO_CASES.length} FP=${base.benchFp}/${VALID_WORDS.length} | ` +
      `Hard=${base.hardHits}/${HARD_TYPO_CASES.length} FP=${base.hardFp}/${VALID_HARD_WORDS.length + VALID_CONTEXT_PHRASES.length}\n`
  );

  console.log(
    'Scorer ID                    | dDevP1 | dDevMRR | dHldP1 | dHldMRR | dDevKSR | dHldKSR | dTypo(B/H) | dFP(B/H) | Candidate'
  );
  console.log(
    '-----------------------------+--------+---------+--------+---------+---------+---------+------------+----------+----------'
  );

  const candidates = [];
  for (const sc of targetScorers) {
    const res = await evaluateAll(send, ctx, holdPredData.cases, holdKsrData.sentences, [sc.id]);
    const dDevP1 = res.devPredTop1 - base.devPredTop1;
    const dDevMrr = res.devPredMrr - base.devPredMrr;
    const dHldP1 = res.holdPredTop1 - base.holdPredTop1;
    const dHldMrr = res.holdPredMrr - base.holdPredMrr;
    const dDevKsr = res.devKsrTop1 - base.devKsrTop1;
    const dHldKsr = res.holdKsrTop1 - base.holdKsrTop1;
    const dBenchHits = res.benchHits - base.benchHits;
    const dHardHits = res.hardHits - base.hardHits;
    const dBenchFp = res.benchFp - base.benchFp;
    const dHardFp = res.hardFp - base.hardFp;

    const maxAbsPct = Math.max(Math.abs(dDevP1), Math.abs(dHldP1), Math.abs(dDevKsr), Math.abs(dHldKsr));
    const maxAbsMrr = Math.max(Math.abs(dDevMrr), Math.abs(dHldMrr));
    const isRemovalCandidate =
      maxAbsPct < 0.2 && maxAbsMrr < 0.002 && dBenchHits === 0 && dHardHits === 0 && dBenchFp === 0 && dHardFp === 0;
    if (isRemovalCandidate) {
      candidates.push(sc.id);
    }

    const typoStr = `${dBenchHits >= 0 ? '+' : ''}${dBenchHits}/${dHardHits >= 0 ? '+' : ''}${dHardHits}`;
    const fpStr = `${dBenchFp >= 0 ? '+' : ''}${dBenchFp}/${dHardFp >= 0 ? '+' : ''}${dHardFp}`;
    console.log(
      `${sc.id.padEnd(28)} | ${fmtDelta(dDevP1, 2).padStart(6)} | ${fmtDelta(dDevMrr, 3).padStart(7)} | ` +
        `${fmtDelta(dHldP1, 2).padStart(6)} | ${fmtDelta(dHldMrr, 3).padStart(7)} | ` +
        `${fmtDelta(dDevKsr, 2).padStart(7)} | ${fmtDelta(dHldKsr, 2).padStart(7)} | ` +
        `${typoStr.padStart(10)} | ${fpStr.padStart(8)} | ${isRemovalCandidate ? 'REMOVE?' : '-'}`
    );
  }

  const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(`\n[Ablation] Done in ${elapsedSec} s.`);
  if (candidates.length > 0) {
    console.log(`[Ablation] Candidates with |Δ| < 0.2 п.п. and 0 FP/typo impact (${candidates.length}): ${candidates.join(', ')}`);
  } else {
    console.log('[Ablation] No zero-impact removal candidates found.');
  }
}

main().catch((err) => {
  console.error('ABLATION ERROR:', err);
  process.exitCode = 1;
});
