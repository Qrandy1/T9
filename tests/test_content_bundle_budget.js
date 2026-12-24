'use strict';
// Same existing 320 KiB ceiling as scripts/benchmark.js, enforced as a fast
// static regression check as well. This does not replace the benchmark's
// frame-initialization, background heap or engine quality gates.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const content = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
const maxBytes = 320 * 1024;
const bytes = Buffer.byteLength(content);
assert(bytes <= maxBytes, `content.js ${bytes} exceeds existing ${maxBytes}-byte ceiling`);
new vm.Script(content, { filename:'content.js' });
// Named entry points support diagnostics and the independent transport probes.
// Do not require byte-identical statement syntax from a minifier.
for (const name of ['sendBackgroundMessage','flushClientLatency','applyAutocorrectNow',
  'tryAsyncAutocorrectAfterTrigger','tryUndoLastAutocorrect','replaceContentEditableText',
  'replaceInputFieldText','editorRange']) {
  assert(new RegExp(`\\bfunction\\s+${name}\\s*\\(`).test(content), `missing readable function ${name}`);
}
console.log(`✓ content.js ${bytes}/${maxBytes} bytes, ${maxBytes - bytes} headroom; entry-point names preserved`);
