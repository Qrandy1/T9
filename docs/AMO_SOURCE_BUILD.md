# T9 source build instructions (review rehearsal only)

**Status: unsigned local rehearsal, not approved for submission.** This archive is intended to test whether a reviewer can reproduce the shipped extension from the readable JavaScript modules. The version is read from the manifests and is not changed by the rehearsal. Licensing/provenance of resource data, notices, declarations, final consent and version synchronization must be resolved separately before actual submission. Do not upload this rehearsal.

## Build environment

Verified locally on Debian GNU/Linux 13.7 (trixie), x86_64, Node.js 24.24.0, npm 11.21.3, esbuild 0.25.12 (locked in package-lock.json). This differs from the AMO default Ubuntu/ARM64/Node/npm environment; cross-platform identity has not been verified. Use the exact Node version from https://nodejs.org/en/download and npm version above if reproducing the tested environment. Node and esbuild are open source; dependencies are fetched only by npm from its standard registry. No accounts, training, browser, Python, Colab, remote code generation or external services are needed to build the extension from this source package.

From an empty directory, extract this source archive at its root. It contains readable modules under `src/`, both manifest variants, independent runtime files, the immutable shipped resources, the build program and lockfile. The four assembled root bundles intentionally are **not included**; the following generates them.

```sh
node --version
npm --version
npm ci
node build.js all
node build.js check
node scripts/check_release_package.js
```

With npm 11 esbuild's optional install script may be reported as not yet approved; the lockfile includes the platform binary package, and the tested build succeeded without approving additional scripts. Do not run unrelated package installation commands or regenerate the lockfile.

- Firefox: `dist/firefox/` (manifest.json and complete runtime payload).
- Chromium: `dist/chrome/` (manifest.chrome.json copied as manifest.json by build.js).
- Compare **all extracted archive members** to the corresponding build directory, not just file sizes. The local rehearsal records SHA-256 per file in its separate REHEARSAL.json. For a release candidate packed from a clean Git checkout with `--require-git`, that external receipt also records its exact commit and tree. The standalone source ZIP does not contain .git and does not need it for this build. The two variants differ in manifest and otherwise share bytes.

`data/` contains the exact frozen resources used by the runtime. Building copies them as-is, so matching the package does not reproduce or validate training. Training datasets, research/holdout examples, caches, personal data and developer credentials are deliberately not included. The source of the runtime code is complete for this build; the rights and historical training lineage of these inputs remain separately unresolved.

## References (checked 24 December 2026)

- [Mozilla source submission](https://extensionworkshop.com/documentation/publish/source-code-submission/): readable source, environment and versioned build steps, reproducible matching files and lockfile, separate source archive.
- [Mozilla submission](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/): extension archive and separate source package, signing by Mozilla.
- [Chrome package preparation](https://developer.chrome.com/docs/webstore/prepare): ZIP with the manifest at its root.
