# T9 Firefox source build

**Packaging status: @PACKAGING_STATUS@.** The artifact is unsigned and has not
been submitted to or signed by Mozilla. A rehearsal must not be uploaded. Even
an approved packaging candidate requires separate store submission approval and
signing. The archive is a readable source snapshot for the exact shipped
runtime; no separate model training or corpus generation takes place.

Build with the project lockfile, tested Debian GNU/Linux 13 (trixie)
x86-64, Node.js 24.24.0, npm 11.21.3 and esbuild 0.25.12. This differs
from AMO’s default reviewer environment; other hosts/versions have not been
verified for byte-identical reproduction. Use a clean npm environment with dev and optional platform packages enabled.
The only dependency downloads are locked npm packages from registry.npmjs.org
(or matching cached packages). No Git checkout, credentials, training tools,
private inputs or owner record are needed for this reviewer build.

From a new directory extract this source ZIP at its root, then run:

```sh
set -eu
node --version
npm --version
npm ci --no-audit --no-fund
node build.js firefox
node build.js check
node scripts/check_release_preflight.js
node scripts/check_release_package.js --target firefox
```

The version checks include the Chrome source manifest solely for agreement
with the shared version fields. No Chrome artifact is produced. The four
generated root bundles are intentionally not in the source ZIP. The build
generates them from the readable modules; the exact locked packaged model and
dictionary resources are copied as-is, not retrained.

For a **strict owner-approved packaging candidate only**, its source ZIP
also contains the exact approved LICENSE and NOTICE. Copy these two files
into the final package root after the independent 26-file runtime check:

```sh
cp LICENSE NOTICE dist/firefox/
```

Do not substitute notices or insert any research data, tests, profiles or
credential files. The resulting directory must match every entry of the
unsigned XPI by SHA-256; the separate local RECEIPT.json records each entry,
commit and tree, and the complete archive SHA-256. A rehearsal does not
include unapproved notices and is not an upload-ready package.

Mozilla review information:
https://extensionworkshop.com/documentation/publish/source-code-submission/
and https://extensionworkshop.com/documentation/publish/submitting-an-add-on/.

## Source boundary and comparison

The source ZIP includes the readable src modules, standalone runtime files,
icons, nine data assets, both source manifests, build.js, package.json,
package-lock.json and the two JS preflight/package checks. The build joins
modules, embeds a resource fingerprint in background.js and uses esbuild
transformSync for content.js. Keep the exact paths and bytes. No node_modules,
dist, research tree, private corpus, checkpoints, logs or profiles are inputs.
Do not zip a development directory.

For an optional independent comparison on Linux set XPI to the absolute path
of the matching unsigned archive. After the applicable steps above run from
the extracted source root with unzip and GNU diff installed.

```sh
set -eu
comparison=$(mktemp -d)
unzip -q "${XPI:?}" -d "$comparison"
diff -qr dist/firefox "$comparison"
```

Expect no differences (26 runtime files plus LICENSE and NOTICE in strict
mode). Compare unsigned contents before Mozilla signing.
