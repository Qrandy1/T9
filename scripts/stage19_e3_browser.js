'use strict';

/**
 * Real Chromium/extension plumbing for Stage 19/E3.
 *
 * Nothing here modifies the extension package. Instrumentation is injected
 * into the live MV3 service worker at runtime through the DevTools protocol
 * and the temporary profile is always created under os.tmpdir().
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, timeoutMs = 15000, label = 'condition', intervalMs = 100) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

class RawCDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.ws = null;
  }

  async open(timeoutMs = 10000) {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Raw CDP WebSocket open timeout')), timeoutMs);
      this.ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      this.ws.onerror = (event) => {
        clearTimeout(timer);
        reject(new Error(`Raw CDP WebSocket error: ${event && event.message ? event.message : 'unknown'}`));
      };
    });
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(`${entry.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
        else entry.resolve(msg.result);
      }
    };
    this.ws.onclose = () => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Raw CDP connection closed'));
      }
      this.pending.clear();
    };
  }

  send(method, params = {}, sessionId = null, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) {
        reject(new Error('Raw CDP is not open'));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Raw CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      if (this.ws && this.ws.readyState <= 1) this.ws.close();
    } catch (_) {}
    this.ws = null;
  }
}

function getRawEndpoint(profileDir) {
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  if (!fs.existsSync(portFile)) throw new Error('DevToolsActivePort is missing');
  const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error('DevToolsActivePort is malformed');
  return { port: Number(lines[0]), wsPath: lines[1], wsUrl: `ws://127.0.0.1:${lines[0]}${lines[1]}` };
}

async function launchExtensionContext({ profileDir, extensionDir, viewport = null }) {
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--disable-extensions-except=${extensionDir}`,
    `--load-extension=${extensionDir}`,
    '--no-first-run',
    '--no-default-browser-check'
  ];
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    args,
    viewport
  });
  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 20000 }));
  const extensionId = new URL(worker.url()).host;
  if (!/^[a-z]{32}$/.test(extensionId)) throw new Error(`Unexpected extension id ${extensionId}`);
  await waitFor(() => fs.existsSync(path.join(profileDir, 'DevToolsActivePort')), 5000, 'DevToolsActivePort');
  const endpoint = getRawEndpoint(profileDir);
  const raw = new RawCDP(endpoint.wsUrl);
  await raw.open();
  await waitFor(
    async () => findServiceWorkerTarget(raw, extensionId),
    10000,
    'extension service worker CDP target'
  );
  return { context, worker, extensionId, raw, endpoint, launchArgs: args };
}

async function closeContextSafe(context, raw) {
  try {
    if (raw) raw.close();
  } catch (_) {}
  if (!context) return;
  try {
    await Promise.race([context.close(), sleep(10000)]);
  } catch (_) {}
}

async function findServiceWorkerTarget(raw, extensionId) {
  const { targetInfos } = await raw.send('Target.getTargets');
  return (
    targetInfos.find(
      (t) =>
        t.type === 'service_worker' &&
        typeof t.url === 'string' &&
        t.url.startsWith(`chrome-extension://${extensionId}/`) &&
        t.url.endsWith('/background.js')
    ) || null
  );
}

async function withServiceWorkerSession(raw, extensionId, fn) {
  const target = await findServiceWorkerTarget(raw, extensionId);
  if (!target) throw new Error('Extension service worker target is not running');
  const attached = await raw.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  try {
    return await fn(attached.sessionId, target);
  } finally {
    await raw.send('Target.detachFromTarget', { sessionId: attached.sessionId }).catch(() => {});
  }
}

async function evalWorker(raw, extensionId, fn, arg = undefined, timeoutMs = 30000) {
  const expression = arg === undefined ? `(${fn.toString()})()` : `(${fn.toString()})(${JSON.stringify(arg)})`;
  return withServiceWorkerSession(raw, extensionId, async (sessionId) => {
    const result = await raw.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: false
      },
      sessionId,
      timeoutMs
    );
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails;
      const text =
        (detail.exception && (detail.exception.description || detail.exception.value)) ||
        detail.text ||
        JSON.stringify(detail);
      throw new Error(`Service worker evaluation failed: ${String(text).slice(0, 1000)}`);
    }
    return result.result ? result.result.value : undefined;
  });
}

async function evalPageTarget(raw, targetId, fn, arg = undefined, timeoutMs = 20000) {
  const expression = arg === undefined ? `(${fn.toString()})()` : `(${fn.toString()})(${JSON.stringify(arg)})`;
  const attached = await raw.send('Target.attachToTarget', { targetId, flatten: true });
  try {
    const result = await raw.send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      attached.sessionId,
      timeoutMs
    );
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails;
      throw new Error(`Target evaluation failed: ${String(detail.exception ? detail.exception.description : detail.text).slice(0, 1000)}`);
    }
    return result.result ? result.result.value : undefined;
  } finally {
    await raw.send('Target.detachFromTarget', { sessionId: attached.sessionId }).catch(() => {});
  }
}

async function evalTargetById(raw, targetId, fn, arg, timeoutMs) {
  return evalPageTarget(raw, targetId, fn, arg, timeoutMs);
}

async function waitForPageTarget(raw, predicate, timeoutMs = 10000) {
  return waitFor(async () => {
    const { targetInfos } = await raw.send('Target.getTargets');
    return targetInfos.find((t) => t.type === 'page' && predicate(t)) || null;
  }, timeoutMs, 'page target');
}

async function enableIncognitoAccess({ profileDir, extensionDir, extensionId }) {
  const first = await launchExtensionContext({ profileDir, extensionDir });
  try {
    const page = await first.context.newPage();
    await page.goto(`chrome://extensions/?id=${extensionId}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    const toggled = await page.evaluate(() => {
      function findDeep(root, selector) {
        if (!root) return null;
        const direct = root.querySelector ? root.querySelector(selector) : null;
        if (direct) return direct;
        const all = root.querySelectorAll ? Array.from(root.querySelectorAll('*')) : [];
        for (const el of all) {
          if (el.shadowRoot) {
            const found = findDeep(el.shadowRoot, selector);
            if (found) return found;
          }
        }
        return null;
      }
      const toggle = findDeep(document, '#allow-incognito');
      if (!toggle) return false;
      const inner = toggle.shadowRoot && toggle.shadowRoot.querySelector('cr-toggle');
      (inner || toggle).click();
      return Boolean(inner ? inner.checked : true);
    });
    if (!toggled) throw new Error('Could not enable Allow in incognito in disposable profile');
    await page.waitForTimeout(500);
  } finally {
    await closeContextSafe(first.context, first.raw);
  }
  await sleep(300);
}

async function assertIncognitoAllowed({ profileDir, extensionDir, extensionId, raw }) {
  const allowed = await evalWorker(raw, extensionId, () => chrome.extension.isAllowedIncognitoAccess());
  if (allowed !== true) throw new Error('Extension incognito access is not enabled in disposable profile');
}

async function openSilentExtensionPage(context, extensionId) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto(`chrome-extension://${extensionId}/privacy-display.html`, {
    waitUntil: 'domcontentloaded'
  });
  // Verify the page is extension-owned and intentionally silent.
  const info = await page.evaluate(() => ({
    url: location.href,
    hasRuntimeSend: typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function'
  }));
  if (!info.url.startsWith(`chrome-extension://${extensionId}/privacy-display.html`)) {
    throw new Error('Silent extension page is not extension-owned');
  }
  if (!info.hasRuntimeSend) throw new Error('Silent extension page has no chrome.runtime.sendMessage');
  return { page, errors };
}

async function sendBackgroundFromPage(page, message, timeoutMs = 60000) {
  return page.evaluate(
    ({ message: payload, timeoutMs: timeout }) =>
      new Promise((resolve) => {
        const startedAt = performance.now();
        let finished = false;
        const timer = setTimeout(() => {
          if (finished) return;
          finished = true;
          resolve({
            clientMs: performance.now() - startedAt,
            response: { ok: false, error: 'client_sendMessage_timeout' },
            timedOut: true
          });
        }, timeout);
        try {
          chrome.runtime.sendMessage(payload, (response) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            const lastError = chrome.runtime.lastError ? chrome.runtime.lastError.message : null;
            resolve({
              clientMs: performance.now() - startedAt,
              response: lastError ? { ok: false, error: lastError } : response,
              timedOut: false
            });
          });
        } catch (err) {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          resolve({
            clientMs: performance.now() - startedAt,
            response: { ok: false, error: String(err) },
            timedOut: false
          });
        }
      }),
    { message, timeoutMs }
  );
}

async function sendBackgroundMessageList(raw, extensionId, messages, options = {}) {
  const out = [];
  for (const message of messages) {
    if (options.beforeEach) await options.beforeEach(message);
    const pageResult = await sendBackgroundFromPage(options.page, message, options.timeoutMs || 60000);
    out.push({ message, ...pageResult });
  }
  return out;
}

async function installInstrumentation(raw, extensionId) {
  // The service worker target can appear before the large concatenated
  // background bundle has finished its importScripts/evaluation. Wait for the
  // real background entry points before wrapping anything; otherwise a race
  // would silently produce a report full of missing hooks.
  await waitFor(
    async () =>
      evalWorker(
        raw,
        extensionId,
        () =>
          typeof self.ensureReady === 'function' &&
          typeof self.handleBackgroundMessage === 'function' &&
          typeof self.loadUserData === 'function' &&
          typeof self.loadNeuralLm === 'function' &&
          typeof self.buildSearchIndex === 'function' &&
          typeof self.parseDictionaryText === 'function' &&
          Boolean(self.T9_ENGINE && typeof self.T9_ENGINE === 'object')
      ).catch(() => false),
    15000,
    'background script ready for instrumentation',
    100
  );
  const result = await evalWorker(raw, extensionId, () => {
    if (self.__t9Perf && self.__t9Perf.installed) {
      self.__t9Perf.trackFns = true;
      self.__t9Perf.trackMessages = true;
      return { installed: true, reused: true };
    }
    const state = {
      installed: true,
      installedAt: performance.now(),
      trackFns: true,
      trackMessages: true,
      events: [],
      messages: [],
      missing: []
    };
    self.__t9Perf = state;
    const now = () => performance.now();
    const safeMeta = (v) => {
      if (typeof v === 'string' && v.length <= 200) return v;
      if (typeof v === 'number' || typeof v === 'boolean' || v == null) return v;
      return undefined;
    };
    const logEvent = (name, start, end, extra) => {
      if (!state.trackFns) return;
      const row = { name, start, end, ms: end - start };
      if (extra) Object.assign(row, extra);
      state.events.push(row);
      if (state.events.length > 4000) state.events.splice(0, state.events.length - 4000);
    };
    const wrapAsyncGlobal = (name, metaFn) => {
      const orig = self[name];
      if (typeof orig !== 'function') {
        state.missing.push(name);
        return;
      }
      self[name] = function wrappedStage(...args) {
        const startedAt = now();
        try {
          const ret = orig.apply(this, args);
          if (ret && typeof ret.then === 'function') {
            return ret.then(
              (value) => {
                logEvent(name, startedAt, now(), { ok: true, meta: metaFn ? metaFn(args) : undefined });
                return value;
              },
              (err) => {
                logEvent(name, startedAt, now(), { ok: false, meta: metaFn ? metaFn(args) : undefined });
                throw err;
              }
            );
          }
          logEvent(name, startedAt, now(), { ok: true, sync: true, meta: metaFn ? metaFn(args) : undefined });
          return ret;
        } catch (err) {
          logEvent(name, startedAt, now(), { ok: false, sync: true, meta: metaFn ? metaFn(args) : undefined });
          throw err;
        }
      };
    };
    const wrapSyncGlobal = (name, metaFn) => {
      const orig = self[name];
      if (typeof orig !== 'function') {
        state.missing.push(name);
        return;
      }
      self[name] = function wrappedSyncStage(...args) {
        const startedAt = now();
        try {
          const value = orig.apply(this, args);
          logEvent(name, startedAt, now(), { ok: true, sync: true, meta: metaFn ? metaFn(args) : undefined });
          return value;
        } catch (err) {
          logEvent(name, startedAt, now(), { ok: false, sync: true, meta: metaFn ? metaFn(args) : undefined });
          throw err;
        }
      };
    };
    const pathArg = (args) => ({ path: safeMeta(args[0]) });
    [
      ['loadUserData', null],
      ['loadStarterBigrams', null],
      ['fetchModernDictOverlay', null],
      ['fetchDictionaryText', pathArg],
      ['fetchBinaryGz', pathArg],
      ['openIndexCacheDB', null],
      ['readNgramsCacheFromIDB', null],
      ['writeNgramsCacheToIDB', null],
      ['loadCorpusNgrams', null],
      ['readRuMorphFromIDB', null],
      ['writeRuMorphToIDB', null],
      ['loadRuMorph', null],
      ['readNeuralLmFromIDB', null],
      ['writeNeuralLmToIDB', null],
      ['loadNeuralLm', null],
      ['readIndexSnapshotFromIDB', null],
      ['writeIndexSnapshotToIDB', null],
      ['loadDictionaries', null],
      ['ensureReady', null]
    ].forEach(([name, metaFn]) => wrapAsyncGlobal(name, metaFn));
    [
      ['buildSearchIndex', null],
      ['parseDictionaryText', (args) => ({ langId: safeMeta(args[3]) })]
    ].forEach(([name, metaFn]) => wrapSyncGlobal(name, metaFn));

    const engine = globalThis.T9_ENGINE || globalThis.ENGINE;
    if (engine) {
      for (const name of [
        'parseNeuralLmBuffer',
        'createSemanticViewFromNeuralLm',
        'parseCorpusNgramsBuffer',
        'parseRuMorphBuffer',
        'parseDictionaryText',
        'buildSearchIndex'
      ]) {
        const orig = engine[name];
        if (typeof orig !== 'function') {
          state.missing.push('ENGINE.' + name);
          continue;
        }
        engine[name] = function wrappedEngineStage(...args) {
          const startedAt = now();
          try {
            const value = orig.apply(this, args);
            logEvent('ENGINE.' + name, startedAt, now(), { ok: true, sync: true });
            return value;
          } catch (err) {
            logEvent('ENGINE.' + name, startedAt, now(), { ok: false, sync: true });
            throw err;
          }
        };
      }
    } else {
      state.missing.push('T9_ENGINE');
    }

    const origHandle = self.handleBackgroundMessage;
    if (typeof origHandle !== 'function') {
      state.missing.push('handleBackgroundMessage');
    } else {
      const hashString = (str) => {
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i += 1) {
          h ^= str.charCodeAt(i);
          h = Math.imul(h, 0x01000193) >>> 0;
        }
        return h.toString(16).padStart(8, '0');
      };
      self.handleBackgroundMessage = function wrappedHandle(message, sender, sendResponse) {
        const startedAt = now();
        const type = message && typeof message.type === 'string' ? message.type : '';
        const row = {
          type,
          start: startedAt,
          end: null,
          totalMs: null,
          incognito: Boolean(
            sender &&
              (sender.incognito === true || (sender.tab && sender.tab.incognito === true))
          ),
          senderKind: sender && typeof sender.url === 'string' && sender.url.startsWith('chrome-extension://')
            ? 'extension'
            : sender && typeof sender.url === 'string' && /^https?:/i.test(sender.url)
              ? 'web'
              : 'other',
          subframe: Boolean(sender && typeof sender.frameId === 'number' && sender.frameId > 0)
        };
        return origHandle.call(this, message, sender, (response) => {
          row.end = now();
          row.totalMs = row.end - row.start;
          row.ok = Boolean(response && response.ok === true);
          row.cached = Boolean(response && response.cached === true);
          row.tookMs = response && typeof response.tookMs === 'number' ? response.tookMs : null;
          row.suggestionsCount = response && Array.isArray(response.suggestions) ? response.suggestions.length : null;
          row.autocorrect = response && typeof response.autocorrect === 'string' ? response.autocorrect : null;
          row.autocorrectReason = response && typeof response.autocorrectReason === 'string' ? response.autocorrectReason : null;
          if (response && Array.isArray(response.suggestions)) {
            row.suggestionsHash = hashString(JSON.stringify(response.suggestions));
          }
          if (response && response.fixedText !== undefined) {
            row.fixedTextHash = hashString(String(response.fixedText));
            row.changedCount = response.changedCount;
          }
          if (response && response.error) row.error = String(response.error).slice(0, 200);
          if (state.trackMessages) {
            state.messages.push(row);
            if (state.messages.length > 8000) state.messages.splice(0, state.messages.length - 8000);
          }
          sendResponse(response);
        });
      };
    }
    return {
      installed: true,
      reused: false,
      missing: state.missing.slice()
    };
  });
  if (!result || (Array.isArray(result.missing) && result.missing.length > 0)) {
    throw new Error(`Instrumentation hooks missing: ${JSON.stringify(result && result.missing)}`);
  }
  return result;
}

async function snapshotInstrumentation(raw, extensionId, options = {}) {
  return evalWorker(raw, extensionId, (opts) => {
    const state = self.__t9Perf;
    if (!state) return { events: [], messages: [], missing: ['__t9Perf'] };
    if (typeof opts.trackFns === 'boolean') state.trackFns = opts.trackFns;
    if (typeof opts.trackMessages === 'boolean') state.trackMessages = opts.trackMessages;
    const out = {
      events: state.events.slice(),
      messages: state.messages.slice(),
      missing: state.missing.slice()
    };
    if (opts.clearEvents) state.events.length = 0;
    if (opts.clearMessages) state.messages.length = 0;
    return out;
  }, options);
}

async function clearPerfBuffers(raw, extensionId, options = {}) {
  return evalWorker(raw, extensionId, (opts) => {
    const state = self.__t9Perf;
    if (!state) return false;
    if (opts.events !== false) state.events.length = 0;
    if (opts.messages !== false) state.messages.length = 0;
    return true;
  }, options);
}

async function resetQueryCache(raw, extensionId) {
  return evalWorker(raw, extensionId, () => {
    if (typeof queryCache !== 'undefined' && queryCache && typeof queryCache.clear === 'function') {
      queryCache.clear();
      return true;
    }
    return false;
  });
}

async function waitForBackgroundSettings(raw, extensionId, expected, timeoutMs = 5000) {
  return waitFor(
    () =>
      evalWorker(raw, extensionId, (want) => {
        if (typeof bgSettings === 'undefined' || !bgSettings) return false;
        return Object.keys(want).every((k) => bgSettings[k] === want[k]);
      }, expected),
    timeoutMs,
    `background settings ${JSON.stringify(expected)}`
  );
}

async function setNeuralSettingsFromPage(page, raw, extensionId, enabled) {
  await page.evaluate(
    ({ on }) =>
      new Promise((resolve, reject) => {
        chrome.storage.local.set(
          { neuralRerank: on, semanticRerank: on, ghostCompose: on },
          () => {
            const err = chrome.runtime.lastError;
            if (err) reject(new Error(err.message));
            else resolve();
          }
        );
      }),
    { on: enabled }
  );
  await waitForBackgroundSettings(raw, extensionId, {
    neuralRerank: enabled,
    semanticRerank: enabled,
    ghostCompose: enabled
  });
}

async function setStoreOriginalWordsFromPage(page, raw, extensionId, enabled) {
  const result = await sendBackgroundFromPage(page, {
    type: 'T9_WORD_STORAGE_POLICY',
    storeOriginalWords: Boolean(enabled)
  });
  if (!result.response || result.response.ok !== true) {
    throw new Error(`T9_WORD_STORAGE_POLICY failed: ${JSON.stringify(result.response)}`);
  }
  await waitFor(
    () => evalWorker(raw, extensionId, (want) => typeof bgStoreOriginalWords === 'boolean' && bgStoreOriginalWords === want, Boolean(enabled)),
    5000,
    'bgStoreOriginalWords'
  );
  return result.response;
}

async function stopServiceWorkerWithEvents(page, cdp, versions, timeoutMs = 8000) {
  versions.length = 0;
  await cdp.send('ServiceWorker.stopAllWorkers');
  await waitFor(() => versions.some((v) => v.running === 'stopped'), timeoutMs, 'service worker stopped event');
  await waitFor(
    async () => {
      const targets = await cdp.send('Target.getTargets').catch(() => null);
      if (!targets) return true;
      return !targets.targetInfos.some((t) => t.type === 'service_worker');
    },
    2000,
    'service worker target removal'
  ).catch(() => {});
}

async function waitForServiceWorkerRunning(cdp, versions, timeoutMs = 10000) {
  await waitFor(() => versions.some((v) => v.running === 'running'), timeoutMs, 'service worker running event');
}

async function waitForPendingIdbWrites(raw, extensionId) {
  return evalWorker(raw, extensionId, async () => {
    if (typeof pendingIdbWrites === 'undefined' || !pendingIdbWrites) return { pending: 0, supported: false };
    for (let round = 0; round < 12; round += 1) {
      const pending = Array.from(pendingIdbWrites);
      if (pending.length === 0) break;
      await Promise.allSettled(pending);
      await new Promise((r) => setTimeout(r, 40));
    }
    return { pending: pendingIdbWrites.size, supported: true };
  });
}

async function readWorkerStats(raw, extensionId, options = {}) {
  return evalWorker(raw, extensionId, (opts) => {
    const safeIndex = typeof searchIndex !== 'undefined' ? searchIndex : null;
    const out = {
      indexReady: Boolean(safeIndex && safeIndex.totalWords > 100000),
      totalWords: safeIndex ? safeIndex.totalWords : 0,
      loadedFromCache: Boolean(safeIndex && safeIndex.loadedFromCache),
      indexCoreTimeMs: safeIndex ? Number(safeIndex.coreTimeMs) || 0 : 0,
      indexLoadTimeMs: safeIndex ? Number(safeIndex.loadTimeMs) || 0 : 0,
      indexDecompressMs: safeIndex ? Number(safeIndex.decompressMs) || 0 : 0,
      symSpellReady: Boolean(safeIndex && safeIndex.symSpellReady),
      symSpellHotReady: Boolean(safeIndex && safeIndex.symSpellHotReady),
      symSpellCpuMs: safeIndex ? Number(safeIndex.symSpellCpuMs) || 0 : 0,
      symSpellWallMs: safeIndex ? Number(safeIndex.symSpellWallMs) || 0 : 0,
      symSpellProgress: safeIndex ? Number(safeIndex.symSpellProgress) || 0 : 0,
      del1Keys: safeIndex && safeIndex.delMap ? safeIndex.delMap.size : 0,
      corpusNgramsFromCache: typeof corpusNgramsFromCache !== 'undefined' ? Boolean(corpusNgramsFromCache) : null,
      corpusNgramsLoadMs: typeof corpusNgramsLoadMs !== 'undefined' ? Number(corpusNgramsLoadMs) || 0 : 0,
      ruMorphFromCache: typeof ruMorphFromCache !== 'undefined' ? Boolean(ruMorphFromCache) : null,
      neuralLmFromCache: typeof neuralLmFromCache !== 'undefined' ? Boolean(neuralLmFromCache) : null,
      neuralLmLoadMs: typeof neuralLmLoadMs !== 'undefined' ? Number(neuralLmLoadMs) || 0 : 0,
      bgStoreOriginalWords: typeof bgStoreOriginalWords !== 'undefined' ? Boolean(bgStoreOriginalWords) : null,
      pendingIdbWrites: typeof pendingIdbWrites !== 'undefined' && pendingIdbWrites ? pendingIdbWrites.size : -1
    };
    if (opts.waitSymSpell && safeIndex && safeIndex.symSpellPromise && !safeIndex.symSpellReady) {
      const waitStart = performance.now();
      return safeIndex.symSpellPromise.then(() => {
        out.symSpellWaitMs = performance.now() - waitStart;
        out.symSpellReady = Boolean(safeIndex.symSpellReady);
        out.symSpellCpuMs = Number(safeIndex.symSpellCpuMs) || 0;
        out.symSpellWallMs = Number(safeIndex.symSpellWallMs) || 0;
        out.symSpellProgress = Number(safeIndex.symSpellProgress) || 1;
        return out;
      });
    }
    return out;
  }, options);
}

async function waitForSymSpellAndTiming(raw, extensionId) {
  return evalWorker(raw, extensionId, async () => {
    const idx = typeof searchIndex !== 'undefined' ? searchIndex : null;
    const perf = self.__t9Perf;
    const firstMessage = perf && perf.messages ? perf.messages.find((m) => m.type === 'T9_QUERY') : null;
    let waitMs = 0;
    if (idx && idx.symSpellPromise && !idx.symSpellReady) {
      const t0 = performance.now();
      await idx.symSpellPromise;
      waitMs = performance.now() - t0;
    }
    const readyAt = performance.now();
    return {
      waitMs,
      fullSymSpellFromHandlerStartMs: firstMessage ? readyAt - firstMessage.start : null,
      symSpellReady: Boolean(idx && idx.symSpellReady),
      symSpellCpuMs: idx ? Number(idx.symSpellCpuMs) || 0 : 0,
      symSpellWallMs: idx ? Number(idx.symSpellWallMs) || 0 : 0,
      symSpellProgress: idx ? Number(idx.symSpellProgress) || 0 : 0
    };
  });
}

async function workerHeap(raw, extensionId, options = {}) {
  return withServiceWorkerSession(raw, extensionId, async (sessionId) => {
    try {
      if (options.gc) {
        await raw.send('HeapProfiler.collectGarbage', {}, sessionId).catch(() => {});
      }
      const heap = await raw.send('Runtime.getHeapUsage', {}, sessionId);
      return {
        usedSize: heap.usedSize,
        totalSize: heap.totalSize,
        embedderHeapUsedSize: heap.embedderHeapUsedSize,
        backingStorageSize: heap.backingStorageSize
      };
    } catch (_) {
      return null;
    }
  });
}

async function readIdbSummary(raw, extensionId) {
  return evalWorker(raw, extensionId, () =>
    new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve({ supported: false, records: [], totalLogicalBytes: 0 });
        return;
      }
      const req = indexedDB.open('t9-index-cache', 1);
      let created = false;
      req.onupgradeneeded = () => {
        created = true;
        if (!req.result.objectStoreNames.contains('snapshots')) {
          req.result.createObjectStore('snapshots', { keyPath: 'cacheKey' });
        }
      };
      req.onerror = () => resolve({ supported: false, error: 'open_failed', records: [], totalLogicalBytes: 0 });
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('snapshots')) {
            db.close();
            resolve({ supported: true, created, records: [], totalLogicalBytes: 0 });
            return;
          }
          const tx = db.transaction('snapshots', 'readonly');
          const store = tx.objectStore('snapshots');
          const records = [];
          let totalLogicalBytes = 0;
          const cursorReq = store.openCursor();
          cursorReq.onerror = () => {
            db.close();
            resolve({ supported: true, created, records, totalLogicalBytes, error: 'cursor_failed' });
          };
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) {
              db.close();
              resolve({ supported: true, created, records, totalLogicalBytes });
              return;
            }
            const val = cursor.value || {};
            let logicalBytes = 0;
            try {
              const json = JSON.stringify(val);
              logicalBytes = new TextEncoder().encode(json).length;
            } catch (_) {
              logicalBytes = 0;
            }
            const rec = {
              cacheKey: typeof val.cacheKey === 'string' ? val.cacheKey : '',
              schema: typeof val.schema === 'string' ? val.schema : '',
              bufferBytes: val.buffer && typeof val.buffer.byteLength === 'number' ? val.buffer.byteLength : 0,
              compressedBytes: Number(val.compressedBytes) || 0,
              logicalBytes
            };
            if (Array.isArray(val.words)) rec.wordCount = val.words.length;
            if (val.sortedIndices && val.sortedIndices.byteLength) rec.sortedIndicesBytes = val.sortedIndices.byteLength;
            records.push(rec);
            totalLogicalBytes += logicalBytes;
            cursor.continue();
          };
        } catch (err) {
          try { db.close(); } catch (_) {}
          resolve({ supported: true, created, records: [], totalLogicalBytes: 0, error: String(err) });
        }
      };
    })
  );
}

async function readDirectIdbProbe(raw, extensionId) {
  return evalWorker(raw, extensionId, async () => {
    const out = {};
    const timed = async (name, fn) => {
      const t0 = performance.now();
      const value = await fn();
      out[name] = {
        ms: performance.now() - t0,
        bytes: value && value.buffer && typeof value.buffer.byteLength === 'number' ? value.buffer.byteLength : 0,
        found: Boolean(value)
      };
    };
    await timed('ngrams', () => readNgramsCacheFromIDB('ngrams:v200-1'));
    await timed('ruMorph', () => readRuMorphFromIDB('ru-morph:v104-1'));
    await timed('neuralLm', () => readNeuralLmFromIDB('neural-lm:v200-1'));
    await timed('indexSnapshot', () => readIndexSnapshotFromIDB('v100-2:ru=data/ru_dict.txt.gz|en=data/en_dict.txt.gz'));
    return out;
  });
}

async function readStorageLocalSummary(raw, extensionId, marker = '') {
  return evalWorker(raw, extensionId, (markerText) => {
    return new Promise((resolve) => {
      chrome.storage.local.get(null, (items) => {
        const lastError = chrome.runtime.lastError ? chrome.runtime.lastError.message : null;
        if (lastError) {
          resolve({ ok: false, error: lastError });
          return;
        }
        const json = JSON.stringify(items || {});
        resolve({
          ok: true,
          keys: Object.keys(items || {}).length,
          logicalBytes: new TextEncoder().encode(json).length,
          containsMarker: markerText ? json.includes(markerText) : null,
          autocorrectLogLength: Array.isArray(items.autocorrectLog) ? items.autocorrectLog.length : 0,
          userDictKeys: items.userDict && typeof items.userDict === 'object' ? Object.keys(items.userDict).length : 0,
          userBigramsLength: Array.isArray(items.userBigrams) ? items.userBigrams.length : 0,
          userTrigramsLength: Array.isArray(items.userTrigrams) ? items.userTrigrams.length : 0,
          storeOriginalWords: Object.prototype.hasOwnProperty.call(items, 'storeOriginalWords') ? items.storeOriginalWords : null
        });
      });
    });
  }, marker);
}

async function readQueryCacheStats(raw, extensionId) {
  return evalWorker(raw, extensionId, () => {
    if (typeof queryCache !== 'undefined' && queryCache && typeof queryCache.getStats === 'function') {
      return queryCache.getStats();
    }
    return null;
  });
}

function computeDirectorySize(dirPath) {
  let total = 0;
  let files = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
          files += 1;
        } catch (_) {}
      }
    }
  }
  return { bytes: total, files };
}

function getProfileStorageSizes(profileDir) {
  const result = {
    totalProfileBytes: 0,
    indexedDb: { bytes: 0, files: 0, dirs: [] },
    localExtensionSettings: { bytes: 0, files: 0, dirs: [] }
  };
  const roots = [profileDir];
  while (roots.length > 0) {
    const current = roots.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (!entry.isDirectory()) {
        try {
          result.totalProfileBytes += fs.statSync(full).size;
        } catch (_) {}
        continue;
      }
      if (entry.name === 'IndexedDB') {
        const size = computeDirectorySize(full);
        result.indexedDb.bytes += size.bytes;
        result.indexedDb.files += size.files;
        result.indexedDb.dirs.push(path.relative(profileDir, full));
        result.totalProfileBytes += size.bytes;
      } else if (entry.name === 'Local Extension Settings') {
        const size = computeDirectorySize(full);
        result.localExtensionSettings.bytes += size.bytes;
        result.localExtensionSettings.files += size.files;
        result.localExtensionSettings.dirs.push(path.relative(profileDir, full));
        result.totalProfileBytes += size.bytes;
      } else {
        roots.push(full);
      }
    }
  }
  return result;
}

function sampleProcessTree(profileDir) {
  const script = [
    "$ErrorActionPreference='Stop'",
    "$procs = Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Select-Object ProcessId,ParentProcessId,WorkingSetSize,PrivatePageCount,CommandLine",
    "$procs | ConvertTo-Json -Compress -Depth 3"
  ].join('; ');
  let raw = '';
  try {
    raw = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true
    }).trim();
  } catch (_) {
    return { available: false, rootFound: false, processCount: 0, rssBytes: 0, privateBytes: 0 };
  }
  if (!raw) return { available: true, rootFound: false, processCount: 0, rssBytes: 0, privateBytes: 0 };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    return { available: false, rootFound: false, processCount: 0, rssBytes: 0, privateBytes: 0 };
  }
  const procs = Array.isArray(parsed) ? parsed : [parsed];
  const profileLower = String(profileDir).toLowerCase();
  const baseLower = path.basename(profileDir).toLowerCase();
  const root = procs.find((p) => {
    const cmd = String(p.CommandLine || '').toLowerCase();
    return cmd.includes('--user-data-dir') && (cmd.includes(profileLower) || cmd.includes(baseLower));
  });
  if (!root) return { available: true, rootFound: false, processCount: 0, rssBytes: 0, privateBytes: 0 };
  const byParent = new Map();
  for (const p of procs) {
    const parent = Number(p.ParentProcessId) || 0;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(p);
  }
  const tree = [];
  const stack = [root];
  const seen = new Set();
  while (stack.length > 0) {
    const p = stack.pop();
    const pid = Number(p.ProcessId);
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    tree.push(p);
    for (const child of byParent.get(pid) || []) stack.push(child);
  }
  let rssBytes = 0;
  let privateBytes = 0;
  for (const p of tree) {
    rssBytes += Number(p.WorkingSetSize) || 0;
    privateBytes += Number(p.PrivatePageCount) || 0;
  }
  return {
    available: true,
    rootFound: true,
    rootPid: Number(root.ProcessId),
    processCount: tree.length,
    rssBytes,
    privateBytes
  };
}

async function sampleSystemLoad(durationMs = 1000) {
  const before = os.cpus();
  const start = performance.now();
  await sleep(durationMs);
  const after = os.cpus();
  const elapsed = performance.now() - start;
  let idleDelta = 0;
  let totalDelta = 0;
  const count = Math.min(before.length, after.length);
  for (let i = 0; i < count; i += 1) {
    const a = before[i].times;
    const b = after[i].times;
    const aTotal = a.user + a.nice + a.sys + a.idle + a.irq;
    const bTotal = b.user + b.nice + b.sys + b.idle + b.irq;
    idleDelta += b.idle - a.idle;
    totalDelta += bTotal - aTotal;
  }
  const busyPct = totalDelta > 0 ? Math.max(0, Math.min(100, 100 * (1 - idleDelta / totalDelta))) : null;
  return {
    sampleDurationMs: elapsed,
    busyPct,
    totalMemMiB: os.totalmem() / 1048576,
    freeMemMiB: os.freemem() / 1048576,
    nodeRssMiB: process.memoryUsage().rss / 1048576
  };
}

async function pageHeap(page, context) {
  try {
    const cdp = await context.newCDPSession(page);
    const heap = await cdp.send('Runtime.getHeapUsage');
    await cdp.detach().catch(() => {});
    return {
      usedSize: heap.usedSize,
      totalSize: heap.totalSize,
      embedderHeapUsedSize: heap.embedderHeapUsedSize,
      backingStorageSize: heap.backingStorageSize
    };
  } catch (_) {
    return null;
  }
}

async function targetHeap(raw, targetId) {
  const attached = await raw.send('Target.attachToTarget', { targetId, flatten: true });
  try {
    const heap = await raw.send('Runtime.getHeapUsage', {}, attached.sessionId);
    return {
      usedSize: heap.usedSize,
      totalSize: heap.totalSize,
      embedderHeapUsedSize: heap.embedderHeapUsedSize,
      backingStorageSize: heap.backingStorageSize
    };
  } catch (_) {
    return null;
  } finally {
    await raw.send('Target.detachFromTarget', { sessionId: attached.sessionId }).catch(() => {});
  }
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function runtimeInventory(extensionDir) {
  const relPaths = [
    'manifest.json',
    'background.js',
    'content.js',
    'engine.js',
    'options.js',
    'popup.js',
    'settings.js',
    'languages.js',
    'data/neural_lm.bin.gz',
    'data/ngrams.bin.gz',
    'data/ru_morph.bin.gz',
    'data/ru_dict.txt.gz',
    'data/en_dict.txt.gz'
  ];
  return relPaths.map((rel) => {
    const abs = path.join(extensionDir, rel);
    if (!fs.existsSync(abs)) return { path: rel, exists: false };
    const stat = fs.statSync(abs);
    return {
      path: rel,
      exists: true,
      bytes: stat.size,
      sha256: rel.endsWith('.gz') && stat.size > 5 * 1024 * 1024 ? null : sha256File(abs)
    };
  });
}

async function createFixtureServer() {
  const http = require('node:http');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/fixture') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      const id = url.searchParams.get('tab') || url.searchParams.get('frame') || 'x';
      res.end(`<!doctype html><meta charset="utf-8"><title>T9 synthetic fixture ${id}</title>
<style>body{margin:0;padding:8px;font:14px monospace}#editor{width:520px;height:120px}</style>
<textarea id="editor" data-fixture-id="${id}"></textarea>`);
      return;
    }
    if (url.pathname === '/frames') {
      const visible = Math.max(0, Number(url.searchParams.get('visible')) || 0);
      const tiny = Math.max(0, Number(url.searchParams.get('tiny')) || 0);
      const frames = [];
      for (let i = 0; i < visible; i += 1) {
        frames.push(`<iframe class="visible-frame" width="320" height="140" src="/fixture?frame=v${i}"></iframe>`);
      }
      for (let i = 0; i < tiny; i += 1) {
        frames.push(`<iframe class="tiny-frame" width="20" height="12" src="/fixture?frame=t${i}"></iframe>`);
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>T9 synthetic frames</title><body>${frames.join('')}</body>`);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  return {
    server,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve()))
  };
}

async function sleepSafe(ms) {
  await sleep(ms);
}

module.exports = {
  sleep,
  sleepSafe,
  waitFor,
  RawCDP,
  launchExtensionContext,
  closeContextSafe,
  waitFor,
  findServiceWorkerTarget,
  withServiceWorkerSession,
  evalWorker,
  evalPageTarget,
  evalTargetById,
  waitForPageTarget,
  enableIncognitoAccess,
  assertIncognitoAllowed,
  openSilentExtensionPage,
  sendBackgroundFromPage,
  installInstrumentation,
  snapshotInstrumentation,
  clearPerfBuffers,
  resetQueryCache,
  waitForBackgroundSettings,
  setNeuralSettingsFromPage,
  setStoreOriginalWordsFromPage,
  stopServiceWorkerWithEvents,
  waitForServiceWorkerRunning,
  waitForPendingIdbWrites,
  readWorkerStats,
  waitForSymSpellAndTiming,
  workerHeap,
  readIdbSummary,
  readDirectIdbProbe,
  readStorageLocalSummary,
  readQueryCacheStats,
  getProfileStorageSizes,
  sampleProcessTree,
  sampleSystemLoad,
  pageHeap,
  targetHeap,
  sha256File,
  runtimeInventory,
  createFixtureServer
};
