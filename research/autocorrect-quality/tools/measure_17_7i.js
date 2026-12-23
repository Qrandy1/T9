'use strict';

// Run once per clean Node process. Keep the existing benchmark, ordering,
// warmup, precision definition and hidden-case reporting unchanged.
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '../../..'));
const {runBenchmark} = require(path.join(root, 'research/autocorrect-quality/benchmark'));

async function run() {
  const result = await runBenchmark({mode: process.argv[3] || 'normal', holdout: process.argv.includes('--holdout')});
  if (result.meta.apiErrors) throw Error('API errors: ' + result.meta.apiErrors);
  const memory = process.memoryUsage();
  const mib = bytes => Math.round(bytes / 1048576 * 10) / 10;
  console.log(JSON.stringify({
    node: process.version, mode: result.meta.mode, holdout: result.meta.holdout,
    ...result.metrics.overall, ambiguousChanged: result.ambiguous?.changed,
    peakRssMiB: mib(process.resourceUsage().maxRSS * 1024),
    heapUsedMiB: mib(memory.heapUsed), externalMiB: mib(memory.external)
  }));
}
run().catch(err => { console.error(err); process.exitCode = 1; });
