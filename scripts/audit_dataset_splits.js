#!/usr/bin/env node
'use strict';

/**
 * Аудит разделения данных (DEV / VALIDATION / RELEASE_TEST):
 *   1. Пересчитывает пересечения по 5-граммам между DEV, VALIDATION и RELEASE_TEST.
 *   2. Проверяет точные дубли предложений и Predict-входов внутри и между сплитами.
 *   3. Отдельно от 5-грамм считает точные совпадения коротких контекстов (< 5 слов).
 *   4. Проверяет независимость источников RELEASE_TEST от train/validation и отсутствие RELEASE_TEST в pack_colab_bundle.py.
 *   5. Вычисляет SHA-256 отпечаток входов фильтра деконтаминации (для инвалидации кэша корпуса).
 *
 * Запуск:
 *   node scripts/audit_dataset_splits.js
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { SENTENCES: DEV_KSR } = require('./benchmark_ksr');
const { CASES: DEV_PRED, getPredictInputKey } = require('./benchmark_predict');

const WORD_RE = /[а-яА-ЯёЁ]+(?:-[а-яА-ЯёЁ]+)*|[a-zA-Z]+(?:[-'][a-zA-Z]+)*/g;

function foldRu(w) {
  return String(w || '').toLowerCase().replace(/ё/g, 'е');
}

function tokenizeNorm(text) {
  const m = String(text || '').match(WORD_RE);
  return m ? m.map(foldRu) : [];
}

function extract5Grams(words) {
  const out = [];
  for (let i = 0; i + 5 <= words.length; i += 1) {
    out.push(words.slice(i, i + 5).join(' '));
  }
  return out;
}

function collectSplitStats(name, ksrSentences, predCases, meta) {
  const fiveGrams = new Set();
  const exactSents = new Set();
  let internalSentDups = 0;
  for (const sc of ksrSentences || []) {
    const words = tokenizeNorm(sc.text);
    const key = words.join(' ');
    if (key) {
      if (exactSents.has(key)) internalSentDups += 1;
      exactSents.add(key);
    }
    for (const g of extract5Grams(words)) fiveGrams.add(g);
  }

  const inputKeys = new Set();
  let internalInputDups = 0;
  const shortExamples = new Set(); // <5 words: full normalized context+expected
  const longPredict5Grams = new Set();
  let shortPredictCount = 0;
  let longPredictCount = 0;

  for (const tc of predCases || []) {
    const key = getPredictInputKey(tc);
    if (inputKeys.has(key)) internalInputDups += 1;
    inputKeys.add(key);

    const ctxWords = Array.isArray(tc.leftContext) && tc.leftContext.length > 0
      ? tc.leftContext.flatMap((w) => tokenizeNorm(w))
      : [tc.prev4Word, tc.prev3Word, tc.prev2Word, tc.prevWord].filter(Boolean).flatMap((w) => tokenizeNorm(w));
    for (const exp of tc.expected || []) {
      const full = [...ctxWords, ...tokenizeNorm(exp)];
      if (full.length >= 5) {
        longPredictCount += 1;
        for (const g of extract5Grams(full)) {
          fiveGrams.add(g);
          longPredict5Grams.add(g);
        }
      } else if (full.length >= 2) {
        shortPredictCount += 1;
        shortExamples.add(`${tc.type || 'query'}|${foldRu(tc.prefix || '')}|${full.join(' ')}`);
      }
    }
  }

  return {
    name,
    meta: meta || null,
    ksrCount: (ksrSentences || []).length,
    predCount: (predCases || []).length,
    fiveGrams,
    exactSents,
    inputKeys,
    shortExamples,
    longPredict5Grams,
    internalSentDups,
    internalInputDups,
    shortPredictCount,
    longPredictCount
  };
}

function setIntersectionCount(a, b) {
  let n = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) {
    if (big.has(item)) n += 1;
  }
  return n;
}

function loadJsonIfExists(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return null;
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function computeBenchmarkFilterFingerprint(rootDir = ROOT) {
  const h = crypto.createHash('sha256');
  const files = [
    'scripts/benchmark_ksr.js',
    'scripts/benchmark_predict.js',
    'scripts/holdout/ksr.json',
    'scripts/holdout/predict.json'
  ];
  for (const rel of files) {
    const abs = path.join(rootDir, rel);
    h.update(rel + '\n');
    if (fs.existsSync(abs)) {
      h.update(fs.readFileSync(abs));
    } else {
      h.update('<missing>');
    }
    h.update('\n');
  }
  return h.digest('hex');
}

function auditSplits() {
  const valKsr = loadJsonIfExists('scripts/holdout/ksr.json');
  const valPred = loadJsonIfExists('scripts/holdout/predict.json');
  const relKsr = loadJsonIfExists('scripts/release_test/ksr.json');
  const relPred = loadJsonIfExists('scripts/release_test/predict.json');

  const dev = collectSplitStats('dev', DEV_KSR, DEV_PRED, { split: 'dev' });
  const validation = valKsr && valPred
    ? collectSplitStats('validation', valKsr.sentences, valPred.cases, { ksr: valKsr, pred: valPred })
    : null;
  const releaseTest = relKsr && relPred
    ? collectSplitStats('release_test', relKsr.sentences, relPred.cases, { ksr: relKsr, pred: relPred })
    : null;

  const overlaps = {};
  const pairs = [];
  if (validation) pairs.push([dev, validation]);
  if (releaseTest) pairs.push([dev, releaseTest]);
  if (validation && releaseTest) pairs.push([validation, releaseTest]);

  for (const [a, b] of pairs) {
    const k = `${a.name}__${b.name}`;
    overlaps[k] = {
      fiveGramOverlap: setIntersectionCount(a.fiveGrams, b.fiveGrams),
      exactSentenceOverlap: setIntersectionCount(a.exactSents, b.exactSents),
      exactPredictInputOverlap: setIntersectionCount(a.inputKeys, b.inputKeys),
      shortContextOverlap: setIntersectionCount(a.shortExamples, b.shortExamples)
    };
  }

  // Check release_test source-family independence vs train & validation
  const trainValidationFamilies = [
    'Den4ikAI/russian_dialogues',
    'Vikhrmodels/GrandMaster-PRO-MAX',
    'IlyaGusev/gazeta',
    'allenai/c4',
    'd0rj/samsum-ru',
    'd0rj/dialogsum-ru',
    'OpenAssistant/oasst2',
    'knkarthick/dialogsum',
    'knkarthick/samsum',
    'HuggingFaceH4/ultrachat_200k',
    'Skylion007/openwebtext'
  ];
  const releaseSourceViolations = [];
  if (relKsr && relPred) {
    const allRelSources = new Set([...(relKsr.sources || []), ...(relPred.sources || [])]);
    for (const src of allRelSources) {
      for (const fam of trainValidationFamilies) {
        if (String(src).toLowerCase().includes(fam.toLowerCase())) {
          releaseSourceViolations.push({ src, fam });
        }
      }
    }
  }

  // Check pack_colab_bundle.py BUNDLE_FILES never includes release_test
  const packSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'pack_colab_bundle.py'), 'utf8');
  const bundleMatch = packSrc.match(/BUNDLE_FILES\s*=\s*\[([\s\S]*?)\]/);
  const colabPacksReleaseTest = !bundleMatch || /release_test/i.test(bundleMatch[1]);

  const errors = [];
  if (!validation) errors.push('Missing validation split (scripts/holdout/{ksr,predict}.json)');
  if (!releaseTest) errors.push('Missing independent closed release_test split (scripts/release_test/{ksr,predict}.json)');
  if (overlaps.dev__validation && overlaps.dev__validation.fiveGramOverlap > 0) {
    errors.push(`dev vs validation 5-gram overlap = ${overlaps.dev__validation.fiveGramOverlap}`);
  }
  if (overlaps.dev__validation && overlaps.dev__validation.exactSentenceOverlap > 0) {
    errors.push(`dev vs validation exact sentence overlap = ${overlaps.dev__validation.exactSentenceOverlap}`);
  }
  if (overlaps.dev__release_test) {
    if (overlaps.dev__release_test.fiveGramOverlap > 0) {
      errors.push(`dev vs release_test 5-gram overlap = ${overlaps.dev__release_test.fiveGramOverlap}`);
    }
    if (overlaps.dev__release_test.exactSentenceOverlap > 0) {
      errors.push(`dev vs release_test exact sentence overlap = ${overlaps.dev__release_test.exactSentenceOverlap}`);
    }
    if (overlaps.dev__release_test.exactPredictInputOverlap > 0) {
      errors.push(`dev vs release_test exact Predict input overlap = ${overlaps.dev__release_test.exactPredictInputOverlap}`);
    }
  }
  if (overlaps.validation__release_test) {
    if (overlaps.validation__release_test.fiveGramOverlap > 0) {
      errors.push(`validation vs release_test 5-gram overlap = ${overlaps.validation__release_test.fiveGramOverlap}`);
    }
    if (overlaps.validation__release_test.exactSentenceOverlap > 0) {
      errors.push(`validation vs release_test exact sentence overlap = ${overlaps.validation__release_test.exactSentenceOverlap}`);
    }
    if (overlaps.validation__release_test.exactPredictInputOverlap > 0) {
      errors.push(`validation vs release_test exact Predict input overlap = ${overlaps.validation__release_test.exactPredictInputOverlap}`);
    }
  }
  if (releaseTest && (releaseTest.internalSentDups > 0 || releaseTest.internalInputDups > 0)) {
    errors.push(`release_test internal duplicates: sents=${releaseTest.internalSentDups}, predictInputs=${releaseTest.internalInputDups}`);
  }
  if (releaseSourceViolations.length > 0) {
    errors.push(`release_test shares dataset family with train/validation: ${JSON.stringify(releaseSourceViolations)}`);
  }
  if (colabPacksReleaseTest) {
    errors.push('scripts/pack_colab_bundle.py must NEVER pack release_test into t9_colab_bundle.zip');
  }

  return {
    ok: errors.length === 0,
    errors,
    fingerprint: computeBenchmarkFilterFingerprint(ROOT),
    splits: {
      dev: {
        ksr: dev.ksrCount,
        predict: dev.predCount,
        fiveGrams: dev.fiveGrams.size,
        internalInputDups: dev.internalInputDups,
        shortPredictCases: dev.shortPredictCount,
        longPredictCases: dev.longPredictCount
      },
      validation: validation
        ? {
            ksr: validation.ksrCount,
            predict: validation.predCount,
            fiveGrams: validation.fiveGrams.size,
            internalSentDups: validation.internalSentDups,
            internalInputDups: validation.internalInputDups,
            shortPredictCases: validation.shortPredictCount,
            longPredictCases: validation.longPredictCount
          }
        : null,
      release_test: releaseTest
        ? {
            ksr: releaseTest.ksrCount,
            predict: releaseTest.predCount,
            fiveGrams: releaseTest.fiveGrams.size,
            internalSentDups: releaseTest.internalSentDups,
            internalInputDups: releaseTest.internalInputDups,
            shortPredictCases: releaseTest.shortPredictCount,
            longPredictCases: releaseTest.longPredictCount
          }
        : null
    },
    overlaps,
    releaseSourceViolations
  };
}

if (require.main === module) {
  const report = auditSplits();
  console.log('=== DATASET SPLIT AUDIT (DEV / VALIDATION / RELEASE_TEST) ===');
  console.log('Splits:', JSON.stringify(report.splits, null, 2));
  console.log('Cross-split overlaps (5-gram, exact sentence, exact input, short <5w):', JSON.stringify(report.overlaps, null, 2));
  console.log(`Decontam filter fingerprint (SHA-256): ${report.fingerprint}`);
  if (!report.ok) {
    console.error('\n[AUDIT FAILED]:');
    for (const e of report.errors) console.error('  -', e);
    process.exitCode = 1;
  } else {
    console.log('\n[AUDIT PASSED] Zero leaks across splits; release_test isolated from training/validation/Colab.');
  }
}

module.exports = { auditSplits, computeBenchmarkFilterFingerprint };
