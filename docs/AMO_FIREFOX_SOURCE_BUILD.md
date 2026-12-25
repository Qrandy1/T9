# RU/EN T9 Autocomplete 1.0.0 · Firefox source build

**Packaging status — @PACKAGING_STATUS@**

This source ZIP reproduces the matching unsigned Firefox Desktop XPI. A
`NO_GO_REHEARSAL_ONLY` archive is for local checks only. The release packager
does not upload or sign the extension.

## Environment

The Firefox packaging chain was tested on Debian GNU/Linux 13 (trixie),
x86-64, Node.js 24.24.0, npm 11.21.3 and locked esbuild 0.25.12. Use these
versions for comparison. Other platforms may yield different bytes. Enable
development dependencies and optional platform packages. npm needs access
to registry.npmjs.org or a complete matching cache.

Extract the supplied source ZIP into an empty directory. Run the following
from the directory containing this README, package-lock.json and build.js.
No Git checkout, owner credentials, GPU or external language data are needed.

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

The expected result is a verified 26-file runtime under `dist/firefox/`.
Stop on any failed command. The Chrome source manifest participates only
in version checks. The Firefox manifest supplies the Gecko ID
`ru-t9@dev.local` and minimum version `153.9.0`.

## What the commands build

The source ZIP contains the readable modules in src/, standalone extension
files, icons, both source manifests, npm metadata, the build and two JS
checks. build.js assembles background.js, content.js, engine.js and options.js.
It embeds the resource fingerprint in background.js and transforms content.js
with esbuild. The four generated root bundles are omitted from the source ZIP.

The nine files below are packaged data inputs. The build copies their exact
bytes. It does not regenerate word lists, train or export models, or fetch a
corpus. Keep compressed files intact. Source and transformation credits for
the approved inputs are in the release NOTICE.

| Under data/ | Contents |
|---|---|
| ru_dict.txt.gz, en_dict.txt.gz | Russian and English dictionaries |
| ru_morph.bin.gz | Russian morphology |
| bigrams.json, starter_trigrams.json | Starter contexts and successors |
| modern_dict.json, slang_dict.json | Additional vocabulary and register labels |
| ngrams.bin.gz | Binary N-grams and Russian verb-object associations |
| neural_lm.bin.gz | Local Neural V2 model and vocabulary |

## Artwork in the release source ZIP

The release ZIP includes the geometric mark (mark.svg), bilingual symbol
associations (words.txt) and the original Python generator (build.py) under
artwork/firefox/. Only the supplied icons and readable emoji.js are runtime
inputs. The packager pins the original three sources and all three outputs.
The source ZIP has 70 members in release mode. Rehearsals omit the three
artwork sources and both notices.

For an optional source check on Linux, run in a separate scratch directory
so the reviewed inputs stay unchanged. Python 3.12 with the standard library
is sufficient to regenerate the word mapping and compare the rendered pixels.

```sh
set -eu
art=$(mktemp -d)
cp artwork/firefox/mark.svg artwork/firefox/words.txt artwork/firefox/build.py "$art/"
python3 -B "$art/build.py"
cmp emoji.js "$art/emoji.js"
python3 - "$art" <<'PY'
import sys, zlib
from pathlib import Path

def pixels(png):
    # This generator writes IHDR, one IDAT and IEND with unfiltered RGBA rows.
    if png[37:41] != b"IDAT" or int.from_bytes(png[33:37], "big") != len(png) - 57:
        raise ValueError("Unexpected PNG layout")
    return png[:33], zlib.decompress(png[41:-16]), png[-12:]

for size in (48, 128):
    name = f"icon-{size}.png"
    supplied = (Path("icons") / name).read_bytes()
    local = (Path(sys.argv[1]) / name).read_bytes()
    if pixels(supplied) != pixels(local):
        raise SystemExit("Different image in " + name)
    print(name, "same pixels", "same bytes" if supplied == local else "different compression")
PY
```

The original PNGs were encoded on Windows with CPython 3.14.3 and
zlib 1.3.1.zlib-ng. On Linux with zlib 1.3.2, the regenerated 128 px
icon has identical pixels and a different compressed stream. Always use
the supplied files for byte comparison with the unsigned XPI.

## Compare with the unsigned XPI

Only for an `OWNER_APPROVED_RIGHTS_GATE_PASS_UNSIGNED_SUBMISSION_CANDIDATE`,
both LICENSE and NOTICE must be at the source root. After all runtime checks
above, add these two files exactly as supplied.

```sh
set -eu
test -s LICENSE
test -s NOTICE
cp LICENSE NOTICE dist/firefox/
```

A rehearsal omits both files. Skip the copy for that mode. With Python 3
available, set XPI to the absolute path of the matching **unsigned** XPI.
Run from the same source root. This compares member paths and SHA-256 of
every file, including both notices in release mode, without extracting the XPI.

```sh
python3 - "${XPI:?Set XPI to the matching unsigned archive}" <<'PY'
from hashlib import sha256
from pathlib import Path
from sys import argv
from zipfile import ZipFile

root = Path("dist/firefox")
files = {p.relative_to(root).as_posix(): p for p in root.rglob("*") if p.is_file()}
status = next(line for line in Path("README.md").read_text(encoding="utf-8").splitlines()
              if line.startswith("**Packaging status"))
expected = {
    "**Packaging status — NO_GO_REHEARSAL_ONLY**": 26,
    "**Packaging status — OWNER_APPROVED_RIGHTS_GATE_PASS_UNSIGNED_SUBMISSION_CANDIDATE**": 28,
}[status]
with ZipFile(argv[1]) as xpi:
    if len(files) != expected or sorted(xpi.namelist()) != sorted(files):
        raise SystemExit("Unexpected member count, duplicate or path mismatch")
    for name, path in files.items():
        if sha256(path.read_bytes()).digest() != sha256(xpi.read(name)).digest():
            raise SystemExit("Different bytes in " + name)
print("Matched", expected, "unsigned XPI members")
PY
```

Mozilla documents the [source review process](https://extensionworkshop.com/documentation/publish/source-code-submission/).
