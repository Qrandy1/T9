# Native Firefox WebDriver BiDi fallback

This is a test-only fallback for environments where Playwright browser downloads are unavailable. It does **not** substitute a DOM simulation for actual browser behavior. It uses stock Firefox ESR, a disposable browser profile, native WebDriver BiDi key/pointer actions, a temporary installation of the assembled T9 extension, and the same local fixture and matrix assertions as `run.js`.

## Reproduction on a Debian 13 amd64 test host

First use the ordinary package manager to install a compatible contemporary Firefox ESR if permitted. Alternatively download the official Debian browser package into a disposable directory and extract it without changing installed system files. Tested exact package and binary:

```sh
# In a separate writable test directory, outside the T9 checkout.
mkdir -p firefox-audit-runtime && cd firefox-audit-runtime
curl -fL -o firefox-esr.deb \
  'https://deb.debian.org/debian/pool/main/f/firefox-esr/firefox-esr_153.8.0esr-1~deb13u1_amd64.deb'
echo '617eb4cb88a9b9cdb4960de96ef6312cfe8bb79c634ac4cc6b5ee89e5c1079cb  firefox-esr.deb' | sha256sum -c -
dpkg-deb -x firefox-esr.deb local
export T9_FIREFOX_ESR_PATH="$PWD/local/usr/lib/firefox-esr/firefox-esr"
"$T9_FIREFOX_ESR_PATH" --version
# Return to the requested integration-based test worktree.
cd /path/to/T9-dot-editor
npm ci
node research/editor-compatibility/firefox-bidi-run.js --suite all --out /tmp/firefox-bidi-results.json
# If the local extension and e2e fixture bundles were already built:
node research/editor-compatibility/firefox-bidi-run.js --no-build --suite native --out /tmp/native-results.json
node research/editor-compatibility/firefox-bidi-run.js --no-build --suite framework --out /tmp/framework-results.json
# Optional control: select native scenarios with T9_NATIVE_EDITOR/T9_NATIVE_CASE.
```

The exact package above was available on the test date. If it has been rotated, use a supported Debian ESR package rather than a random binary; report the actual version. The runner sets the executable directory as `LD_LIBRARY_PATH` because the Debian package ships its own NSS libraries. System library checks without that path can misleadingly report missing NSS versions.

The adapter launches `firefox-esr --headless --profile <unique temporary directory> --remote-debugging-port=<available loopback port> about:blank`, connects to the browser's `/session` WebSocket, subscribes to uncaught JavaScript console errors, intercepts non-loopback HTTP(S) requests, and uses `webExtension.install` to install a temporary copy of `dist/firefox`. Temporary settings are applied to the disposable copy after the installation bootstrap; actual `browser.storage.local` and active background settings readback are verified through a nonce-scoped loopback endpoint returning only the requested synthetic settings and dictionary count. The current runner also awaits the actual `ensureReady()` index and `symSpellPromise` before fixture tests. This avoids an onInstalled/settings merge race. The original distribution and production files are untouched. It closes the browser and removes both temporary directories. Browser version and installed extension ID are recorded in result metadata.

## Verified infrastructure and limitations

- Managed `/usr/bin/chromium` existed but was a broken wrapper: `/usr/lib/chromium -> /opt/codex/browsers/chromium`, binary missing. Global Playwright was installed but Chromium/Firefox downloaded binaries were absent. Request to the Playwright CDN returned HTTP 403 with `x-openai-site-blocked: true`; no attempt to bypass that restriction was made.
- Stock Debian Chromium 156.0.8078.129 was available from the official Debian package mirror. Binary launch is **BLOCKED** in this environment, even with sandbox approval for local testing, immediately at `chrome/browser/process_singleton_posix.cc:297` (`socket() failed: Operation not permitted (1)`, then SIGABRT). No extension was loaded; no Chromium editor scenario is scored as a pass. Browser package extraction itself succeeded. Chromium package SHA-256 `768bbed221cd6ae24879eb1cae3a131be216e14f66413db97bb15bf77e73adc5`, matching chromium-common `e6f04d70c96c6ed5c7addf57322cb336b4051ca917137658d3f0c27257cabc3c`.
- Stock Firefox ESR 153.8.0 successfully launched. `session.new` reported Firefox `153.8.0` and `moz:headless=true`; `webExtension.install` returned `ru-t9@dev.local`. In a minimal local smoke test, real WebDriver key input `првиет` + Space produced `привет ` and exact selection start/end 7/7. This establishes that the real T9 extension executed; it does not alone establish the rest of the matrix.
- The adapter intentionally defines `keyboard.insertText` as consecutive **trusted keyboard keyDown/keyUp** actions, rather than Playwright's bulk text insertion. Matrix rows exercised via this method are real browser key editing, not trusted paste/IME or exact Playwright insertion parity. Slow/fast actions use the indicated delay. Paste is scored only if the suite detects a trusted paste event and exact contents; unsupported clipboard controls are SKIP. Native Chromium CDP IME is unavailable in Firefox BiDi and marked SKIP; explicitly synthetic composition-event checks remain synthetic (not OS IME).
- The fixture pages intentionally use only controlled localhost synthetic text; the adapter rejects other navigation hosts. BiDi logs cover JavaScript error events for the monitored browsing context; browser errors outside it are not a full browser-console audit. No personal accounts are accessed.
- For a baseline control of browser-native editor behavior without T9, the runner accepts `--baseline --include "<framework scenario regex>"`; the adapter's exported `launchFirefoxBiDi({executable,extensionDir:null,settings:{}})` is also available. Such a baseline is not an extension test and must be separately labeled.

Use `T9_NATIVE_CASE_REGEX` and `T9_NATIVE_EDITOR_REGEX` to select native rows and `T9_NATIVE_WARMUP_MS=4500` to reproduce warm retries. The no-extension controls are independently runnable: `node research/editor-compatibility/firefox-bidi-controls.js /tmp/native-controls.json`. `FAIL` exits 1, missing coverage (`SKIP`/`BLOCKED`) without assertions failing exits 2, and nonapplicable rows (`N/A`) do not alone cause failure.
