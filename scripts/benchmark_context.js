'use strict';

const assert = require('node:assert/strict');
const { ADMIN_UI } = require('../tests/helpers/mock_sender');
const predict = require('./benchmark_predict');
const ksr = require('./benchmark_ksr');

const NOW_MS = 1700000000000;
const MODES = [
  { name: 'full' },
  { name: 'no_semantics', semanticRerank: false },
  { name: 'no_transformer', neuralRerank: false },
  { name: 'neither', semanticRerank: false, neuralRerank: false },
  { name: 'no_topics', omitTopics: true },
  { name: 'no_prefix_grammar_scorer', disabledScorers: ['prefix.grammar_morph'] }
];

function detectTargetLanguage(tc) {
  const probe = tc.type === 'next'
    ? (Array.isArray(tc.expected) && tc.expected[0] ? String(tc.expected[0]) : String(tc.prevWord || ''))
    : String(tc.prefix || (Array.isArray(tc.expected) && tc.expected[0]) || '');
  return /[а-яё]/i.test(probe) ? 'ru' : 'en';
}

function summarizePredict(cases, ranks, baseline) {
  const groups = {};
  const wins = [];
  const losses = [];
  for (const [i, tc] of cases.entries()) {
    const language = detectTargetLanguage(tc);
    const key = language + '/' + tc.group;
    const group = groups[key] ||= { count: 0, top1: 0, top3: 0, reciprocalRank: 0, wins: 0, losses: 0 };
    const rank = ranks[i];
    group.count++;
    if (rank === 1) group.top1++;
    if (rank > 0 && rank <= 3) group.top3++;
    if (rank > 0) group.reciprocalRank += 1 / rank;
    if (rank === 1 && baseline[i] !== 1) {
      group.wins++;
      wins.push({ caseIndex: i, before: baseline[i], after: rank });
    }
    if (rank !== 1 && baseline[i] === 1) {
      group.losses++;
      losses.push({ caseIndex: i, before: baseline[i], after: rank });
    }
  }
  for (const group of Object.values(groups)) {
    group.mrr = group.reciprocalRank / group.count;
    delete group.reciprocalRank;
  }
  return { groups, wins, losses };
}

function withoutTopics(send, omitTopics) {
  return omitTopics ? message => send({ ...message, topicWords: [] }) : send;
}

async function main() {
  const isValidation = process.argv.includes('--validation') || process.argv.includes('--holdout');
  const predCases = isValidation ? predict.loadHoldoutPredict().cases : predict.CASES;
  const ksrSentences = isValidation ? ksr.loadHoldoutKsr().sentences : ksr.SENTENCES;
  const splitName = isValidation ? 'validation' : 'dev';

  const p = predict.createEnv();
  const k = process.argv.includes('--ksr') ? ksr.createEnv() : null;
  for (const env of [p, k].filter(Boolean)) {
    const stats = await env.send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);
    assert(stats.ok && stats.semanticVectorsCount > 0 && stats.neuralVocabSize > 0,
      'Semantic and Transformer resources must be loaded');
  }

  let baseline;
  for (const variant of MODES) {
    const { name, omitTopics, disabledScorers } = variant;
    const mode = {
      fullContext: true,
      semanticRerank: variant.semanticRerank !== false,
      neuralRerank: variant.neuralRerank !== false
    };
    const options = { nowMs: NOW_MS, disabledScorers };
    const send = withoutTopics(p.send, omitTopics);
    const suggestions = [];
    const result = await predict.runMode(async message => {
      const response = await send(message);
      suggestions.push(response.suggestions);
      return response;
    }, p.ctx, mode, predCases, options);
    assert.equal(result.apiErrors, 0, name + ' Predict API errors');
    assert.equal(suggestions.length, predCases.length);
    const ranks = predCases.map((tc, i) => predict.findBestRank(suggestions[i], tc.expected));
    baseline ||= ranks;
    const { count, top1, top3, mrrSum } = result.total;
    const row = {
      split: splitName,
      mode: name,
      predict: { count, top1, top3, mrr: mrrSum / count, ...summarizePredict(predCases, ranks, baseline) }
    };

    if (k) {
      const stream = await ksr.evalStream(withoutTopics(k.send, omitTopics), k.ctx, mode, ksrSentences, options);
      assert.equal(stream.total.apiErrors, 0, name + ' KSR API errors');
      assert.equal(stream.total.textMismatches, 0, name + ' KSR text mismatches');
      row.ksr = Object.fromEntries(Object.entries({ all: stream.total, ...stream.byGroup })
        .map(([group, bucket]) => [group, {
          rawKeys: bucket.rawKeys,
          top1: ksr.ksrNum(bucket.rawKeys, bucket.keysTop1),
          top3: ksr.ksrNum(bucket.rawKeys, bucket.keysTop3)
        }]));
    }
    console.log(JSON.stringify(row));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
