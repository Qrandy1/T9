#!/usr/bin/env node
'use strict';

/**
 * Stage 19/E4 continuation: separate real keydown -> visible Ghost measurement.
 *
 * This does NOT reuse engine handler timing or message round-trip timing.
 * It records the page keydown timestamp for a trusted Playwright key press and
 * the first animation frame after the keyboard event where the inline Ghost
 * is visibly rendered AND matches the secure renderer paint revision. Values
 * are one-way visible-Ghost frame latency, not compositor presentation pixels.
 *
 * Usage:
 *   node scripts/stage19_e4_keydown_ghost.js --browser=chromium --trials=25
 *   node scripts/stage19_e4_keydown_ghost.js --browser=firefox --trials=15
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const { privateFrame, resolvePrivateParts } = require('../tests/e2e/private_display');

const ROOT = path.resolve(__dirname, '..');
const R = require('./stage19_e3_report');
const B = require('./stage19_e3_browser');

function parseArgs(argv) {
  const args = {
    browser: 'chromium',
    trials: 25,
    warmup: 3,
    out: '',
    extensionDir: '',
    target: 'Worl',
    finalKey: 'l'
  };
  for (const token of argv) {
    if (token.startsWith('--browser=')) args.browser = token.slice('--browser='.length);
    else if (token.startsWith('--trials=')) args.trials = Math.max(1, Number(token.split('=')[1]) || 1);
    else if (token.startsWith('--warmup=')) args.warmup = Math.max(0, Number(token.split('=')[1]) || 0);
    else if (token.startsWith('--out=')) args.out = path.resolve(token.slice('--out='.length));
    else if (token.startsWith('--extension-dir=')) args.extensionDir = path.resolve(token.slice('--extension-dir='.length));
    else if (token.startsWith('--target=')) args.target = token.slice('--target='.length);
    else if (token.startsWith('--final-key=')) args.finalKey = token.slice('--final-key='.length);
  }
  if (!args.out) {
    args.out = path.join(ROOT, 'docs', 'stage19_e4_isolation', `keydown_ghost_${args.browser}.json`);
  }
  if (!args.extensionDir) {
    args.extensionDir = path.join(ROOT, 'dist', args.browser === 'firefox' ? 'firefox' : 'chrome');
  }
  return args;
}

async function removeTempDir(dir) {
  const resolved = path.resolve(dir);
  const root = path.resolve(os.tmpdir());
  if (path.dirname(resolved) !== root || !path.basename(resolved).startsWith('t9-stage19-e4-')) {
    throw new Error(`refusing to remove unexpected profile ${resolved}`);
  }
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      fs.rmSync(resolved, { recursive: true, force: true });
      return true;
    } catch (_) {
      await wait(250);
    }
  }
  try {
    execFileSync('powershell', ['-NoProfile', '-Command',
      `Remove-Item -LiteralPath '${resolved.replace(/'/g, "''")}' -Recurse -Force -ErrorAction SilentlyContinue`], { stdio: 'ignore' });
  } catch (_) {}
  if (fs.existsSync(resolved)) throw new Error(`could not remove profile ${resolved}`);
  return true;
}

const GHOST_SELECTOR = '#ru-t9-extension-host .is-open[data-ghost-mode="inline"] .is-active .t9-word';

async function installPageProbe(page) {
  await page.evaluate(() => {
    const field = document.getElementById('editor');
    const now = () => performance.timeOrigin + performance.now();
    const parts = (node) => !node ? [] : node.nodeType === 1 && node.hasAttribute('data-t9-private-slot')
      ? [{ slot: node.getAttribute('data-t9-private-slot'), hiddenPrefix: node.classList.contains('t9-prefix') }]
      : node.nodeType === 3
        ? [{ text: node.nodeValue || '' }]
        : Array.from(node.childNodes || []).flatMap(parts);
    const state = window.__t9KeyGhost = { active: false, keydownTime: 0, key: '', frames: [] };
    field.addEventListener('keydown', (event) => {
      if (state.active && state.keydownTime === 0 && event.isTrusted) {
        state.keydownTime = now();
        state.key = event.key || '';
      }
    }, true);
    function frame() {
      requestAnimationFrame(frame);
      if (!state.active) return;
      const prefix = field.value ?? field.textContent ?? '';
      const popups = Array.from(document.querySelectorAll('#ru-t9-extension-host')).flatMap((host) =>
        Array.from(host.shadowRoot?.querySelectorAll('.t9-popup.is-open') || []));
      const words = popups.flatMap((p) => Array.from(p.querySelectorAll('.is-active .t9-word')))
        .filter((w) => w.getBoundingClientRect().width > 0 && w.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
      const host = document.getElementById('ru-t9-extension-host');
      const overlay = host?.shadowRoot?.querySelector('.t9-private-display');
      const word = words[0];
      state.frames.push({
        time: now(),
        prefix,
        revision: popups[0]?.getAttribute('data-t9-privacy-revision') || host?.getAttribute('data-t9-privacy-revision') || '',
        rendererVisible: Boolean(overlay && overlay.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })),
        word: word ? parts(word) : null,
        displayedPrefix: word ? parts(word.querySelector('.t9-prefix')) : null
      });
      if (state.frames.length > 600) state.frames.splice(0, state.frames.length - 600);
    }
    requestAnimationFrame(frame);
    window.__startKeyGhost = () => {
      state.active = true;
      state.keydownTime = 0;
      state.key = '';
      state.frames = [];
    };
    window.__finishKeyGhost = () => {
      state.active = false;
      return { keydownTime: state.keydownTime, key: state.key, frames: state.frames };
    };
  });
}

async function installRendererPaintProbe(renderer) {
  await renderer.evaluate(() => {
    const view = document.getElementById('t9-private-view');
    if (!view) throw new Error('private renderer not ready');
    let paints = [];
    const snapshot = () => paints.push({
      time: performance.timeOrigin + performance.now(),
      revision: view.getAttribute('data-t9-privacy-revision') || '',
      labels: {
        ...Object.fromEntries(Array.from(view.querySelectorAll('.t9-private-text[data-t9-private-slot]'))
          .map((el) => [el.getAttribute('data-t9-private-slot'), el.textContent || ''])),
        __announcement: document.getElementById('t9-private-announcement')?.textContent || ''
      }
    });
    new MutationObserver(snapshot).observe(view, { subtree: true, childList: true, attributes: true, characterData: true });
    snapshot();
    window.__takeKeyGhostPaints = () => {
      const out = paints;
      paints = paints.slice(-1);
      return out;
    };
  });
}

function analyzeKeyTrial(pageTrial, paints, targetPrefix) {
  if (!pageTrial.keydownTime) throw new Error('trusted keydown was not observed');
  const sorted = paints.slice().sort((a, b) => a.time - b.time);
  let paintIndex = -1;
  for (const frame of pageTrial.frames) {
    while (paintIndex + 1 < sorted.length && sorted[paintIndex + 1].time <= frame.time) paintIndex += 1;
    if (frame.time < pageTrial.keydownTime) continue;
    const paint = paintIndex >= 0 ? sorted[paintIndex] : null;
    if (!frame.word || !frame.rendererVisible || !paint) continue;
    if (frame.revision && paint.revision && frame.revision !== paint.revision) continue;
    const word = resolvePrivateParts(frame.word, paint.labels);
    if (!word || !word.startsWith(targetPrefix) || word.length <= targetPrefix.length) continue;
    let displayedPrefix = resolvePrivateParts(frame.displayedPrefix, paint.labels);
    if (displayedPrefix === null) {
      const suffix = resolvePrivateParts(frame.word.filter((part) => !part.hiddenPrefix), paint.labels);
      if (suffix && word.endsWith(suffix) && paint.labels.__announcement === word) {
        displayedPrefix = word.slice(0, -suffix.length);
      }
    }
    if (displayedPrefix !== targetPrefix) continue;
    return {
      ms: frame.time - pageTrial.keydownTime,
      word,
      time: frame.time,
      keydownTime: pageTrial.keydownTime,
      key: pageTrial.key
    };
  }
  throw new Error(`visible Ghost for prefix "${targetPrefix}" not observed; frames=${pageTrial.frames.length} paints=${sorted.length}`);
}

async function runTrialsOnPage({ page, renderer, args, targetText, finalKey }) {
  // Prepare clean inline Ghost for prefix without finalKey.
  const basePrefix = targetText.slice(0, -1);
  const targetPrefix = targetText;
  let currentLabels = null;
  async function resetBase() {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(basePrefix, { delay: 12 });
    await page.locator(GHOST_SELECTOR).waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(80);
  }
  const trials = [];
  await installRendererPaintProbe(renderer);
  for (let i = 0; i < args.warmup + args.trials; i += 1) {
    await resetBase();
    // Clear old renderer paint snapshots (keep the observer installed once).
    await renderer.evaluate(() => { if (typeof window.__takeKeyGhostPaints === 'function') window.__takeKeyGhostPaints(); });
    await page.evaluate(() => window.__startKeyGhost());
    await page.keyboard.press(finalKey);
    try {
      await page.waitForFunction((expected) => document.getElementById('editor').value === expected, targetPrefix, { timeout: 5000 });
    } catch (err) {
      const debug = await page.evaluate(() => ({
        value: document.getElementById('editor').value,
        active: document.activeElement && document.activeElement.id,
        keydownTime: window.__t9KeyGhost.keydownTime,
        key: window.__t9KeyGhost.key,
        frames: window.__t9KeyGhost.frames.length
      }));
      throw new Error(`value did not become ${JSON.stringify(targetPrefix)}: ${JSON.stringify(debug)}`);
    }
    // Wait until the parent probe sees a painted inline word after keydown.
    await page.waitForFunction(() => {
      const s = window.__t9KeyGhost;
      return Boolean(s && s.keydownTime && s.frames.some((f) => f.time >= s.keydownTime && f.word && f.rendererVisible));
    }, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(40);
    const pageTrial = await page.evaluate(() => window.__finishKeyGhost());
    const paints = await renderer.evaluate(() => window.__takeKeyGhostPaints());
    try {
      const result = analyzeKeyTrial(pageTrial, paints, targetPrefix);
      if (i >= args.warmup) trials.push(result);
    } catch (err) {
      if (i >= args.warmup) throw err;
    }
  }
  return trials;
}

async function runChromium(args, baseUrl) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 't9-stage19-e4-keyghost-'));
  let session = null;
  try {
    session = await B.launchExtensionContext({ profileDir, extensionDir: args.extensionDir });
    const { context, worker, extensionId } = session;
    await worker.evaluate(() => new Promise((resolve) => {
      chrome.storage.local.set({
        ghostDisplay: 'inline', learningEnabled: false, autoCapitalize: false, showSuggestions: true
      }, () => resolve());
    }));
    await wait(300);
    await worker.evaluate(async () => {
      if (typeof ensureReady === 'function') {
        const idx = await ensureReady();
        if (idx && idx.symSpellPromise && !idx.symSpellReady) await idx.symSpellPromise;
      }
    }).catch(() => {});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(baseUrl + '/textarea.html', { waitUntil: 'domcontentloaded' });
    await wait(500);
    await page.click('#editor');
    await wait(300);
    await page.keyboard.type(args.target, { delay: 15 });
    await page.locator(GHOST_SELECTOR).waitFor({ state: 'visible', timeout: 20000 });
    await wait(150);
    const renderer = privateFrame(page);
    if (!renderer) throw new Error('Chromium private renderer not found');
    await installPageProbe(page);
    const trials = await runTrialsOnPage({ page, renderer, args, targetText: args.target, finalKey: args.finalKey });
    if (errors.length) throw new Error('page errors: ' + errors.slice(0, 3).join(' | '));
    return { trials, browserVersion: context.browser().version() };
  } finally {
    if (session) await B.closeContextSafe(session.context, session.raw);
    await removeTempDir(profileDir);
  }
}

async function runFirefox(args, baseUrl) {
  const { withFirefoxSettings } = require('../tests/e2e/firefox');
  let out = null;
  await withFirefoxSettings(args.extensionDir, {
    ghostDisplay: 'inline', learningEnabled: false, autoCapitalize: false, showSuggestions: true
  }, async (context) => {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(baseUrl + '/textarea.html', { waitUntil: 'domcontentloaded' });
    await wait(700);
    await page.click('#editor');
    await wait(300);
    await page.keyboard.type(args.target, { delay: 15 });
    await page.locator(GHOST_SELECTOR).waitFor({ state: 'visible', timeout: 25000 });
    await wait(200);
    const renderer = privateFrame(page);
    if (!renderer) throw new Error('Firefox private renderer not found');
    await installPageProbe(page);
    const trials = await runTrialsOnPage({ page, renderer, args, targetText: args.target, finalKey: args.finalKey });
    if (errors.length) throw new Error('page errors: ' + errors.slice(0, 3).join(' | '));
    out = { trials, browserVersion: context.browser().version() };
  });
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!['chromium', 'firefox'].includes(args.browser)) throw new Error('browser must be chromium or firefox');
  if (!fs.existsSync(path.join(args.extensionDir, 'manifest.json'))) {
    throw new Error(`missing extension ${args.extensionDir}; run node build.js ${args.browser === 'firefox' ? 'firefox' : 'chrome'}`);
  }
  const { startStaticServer } = require('../tests/e2e/run_e2e');
  const startedServer = await startStaticServer();
  const server = startedServer.server;
  try {
    const result = args.browser === 'firefox' ? await runFirefox(args, startedServer.baseUrl) : await runChromium(args, startedServer.baseUrl);
    const samples = result.trials.map((t) => t.ms);
    const stats = R.summarize(samples);
    const out = {
      schema: 't9-stage19-e4-keydown-ghost/v1',
      evidenceClass: 'real-browser-extension',
      simulated: false,
      generatedAt: new Date().toISOString(),
      browser: args.browser,
      browserVersion: result.browserVersion,
      extensionDir: args.extensionDir,
      trials: result.trials.length,
      warmup: args.warmup,
      targetPrefix: args.target,
      finalKey: args.finalKey,
      definition: 'trusted keydown timestamp -> first requestAnimationFrame with visible inline Ghost and matching secure-renderer paint revision (not compositor presentation)',
      stats: stats ? { n: stats.n, meanMs: stats.mean, p50Ms: stats.p50, p95Ms: stats.p95, minMs: stats.min, maxMs: stats.max, stdevMs: stats.stdev, cv: stats.cv } : null,
      samples: result.trials
    };
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, JSON.stringify(out, null, 2));
    console.log(JSON.stringify({ browser: args.browser, version: result.browserVersion, stats: out.stats }, null, 2));
    console.log(`wrote ${args.out}`);
  } finally {
    server.close();
  }
}

if (require.main === module) {
  main().catch((err) => { console.error(err && err.stack ? err.stack : err); process.exit(1); });
}
