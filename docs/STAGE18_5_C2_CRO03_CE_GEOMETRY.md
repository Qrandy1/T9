# Stage 18.5-C2 / CRO-03: Chromium contenteditable Ghost alignment

Date: 2026-12-24. Runtime candidate `6cd999906db2d96218af733d7e5e5668f030fcc0` tree `a92a08aa82e2cf9d5e7621fde564d89524c52463`, plus prior test-only CRO-01/CRO-02 evidence. Working branch `test/dot-chromium-cro03` from `34efb118546ba8598f2782aa00eb100a2d6bc979`. No production code, model, privacy policy, manifest, version or release publication change. Synthetic fixtures, disposable profiles, bundled browser; no user account or real personal text.

## Reproduced discrepancy and independent reference

[Diagnostic Windows CI 51599070985](https://github.com/Qrandy1/T9/actions/runs/51599070985), job 159483031013 at `118d769c61ef935300e7449fd60ef7c0d76a9ebc` (tree `931be4870280415541c654c89c7f79f20fe8b825`), Chromium 161.0.8219.4, Firefox 162.0.1, Node 24.24.0. Original alignment assertions were untouched. Textarea six geometry stages passed; Chromium CE soft-wrap failed at precisely the previously reported `dx=4.015625, dy=0, width=36, overflow=162`. Firefox full ghost-only succeeded with the original oracle. Diagnostic `tests/e2e/cro03_geometry_diagnostic.js` observes numeric DOM geometry and CSS and the extension-origin renderer using the trusted driver; private candidate text is never transferred to the page world.

| Chromium CE soft-wrap observation | CSS pixels |
| --- | ---: |
| Field left | 52 |
| Padding + border | 9 |
| Detached canvas `measureText('прогр').width` | 43.984375 |
| Old test expected x | 104.984375 |
| Actual five-letter DOM Range left / right | 61 / 109.015625 |
| Actual five-letter DOM Range width | 48.015625 |
| Native collapsed caret x / centre y | 109 / 224.4375 |
| Public Ghost word box x / centre y | 109 / 224.4375 |
| Extension-origin suffix text range x / centre y | 109 / 224.4375 |

The test oracle assumed that detached Canvas text width equals laid-out contenteditable DOM glyph advance for generic `monospace`. On this Chromium runner it does not, despite identical computed font names. The candidate's actual Ghost origin is exactly aligned with the actual caret on both axes; last-glyph boundary differs by only 0.015625 px. Firefox measured 44 px in both Canvas and native DOM: its old test happened to work. This is a demonstrated **test oracle defect**, not evidence of an actual 4 px misplaced caret, nor a reason to increase tolerance. The diagnostic does not establish which exact OS/browser font resolution mechanism causes the discrepancy.

Separate observation: protected renderer span for the Chromium CE suffix had a 36 px clip (109–145), while its DOM text Range advance was 38.40625 px (109–147.40625), i.e. 2.40625 px of advance extended beyond the clip. This is a distinct width/possible visible glyph cropping issue; a Range rectangle includes advance, not necessarily visible ink pixels. The evidence does not establish a lost glyph or text corruption. Do not equate origin alignment with accurate full glyph-width rendering. `src/content/05_popup_ui.js:textWidth/measureProtectedLabels` estimates/coarsens widths with detached Canvas; `privacy-display.html` clips to those measurements. Investigate actual rendered pixels and consistent trusted font measurement separately; do not introduce page-provided custom fonts, leak plaintext/precise personal glyph measurements to the page, or change privacy guards. Mark as an open follow-up.

## Test-only repair

- `tests/e2e/ghost_geometry_oracle.js` derives the expected CE position independently from the DOM Range containing the final five synthetic letters, requires a collapsed native caret in that editor at the end of the fixture and confirms the caret agrees with the glyph boundary and the intended last line's left/bottom anchor. It verifies both the placeholder and the actual trusted extension-origin renderer start and centre, parent ACK/revision and per-slot rectangle location. The renderer read contains only numeric bounds/opaque slot IDs, no text. It preserves the `abs(dx) < 3` and `abs(dy) < 3` thresholds and structural width/overflow/inline checks. Textarea maintains its original unchanged canvas-based position criteria.
- `tests/e2e/ghost.js` uses the prior acknowledged-visible test helper before geometry/acceptance rather than the CRO-01 premature label read. Original native editing, focus, scroll/clip/undo, text content, synthetic input, typing and timeout expectations remain in place.
- `tests/test_ghost_geometry_oracle.js`: 23 pure positive/negative controls, including actual 4.015625 px horizontal/vertical displacement, 3.1 px both signs, exact 3 px boundary, wrong/missing/duplicate renderer slot, stale revision, hidden state, missing glyph, incorrect mode and missing overflow.

## Final verification

[Final Windows CI 51599800598](https://github.com/Qrandy1/T9/actions/runs/51599800598), job 159485498365 at exact `b03c738e3329ff58f8f85604e306aea4659ec5ab` (tree `52fba9955925ec3379318b8f58682782fdac4c58`):
- **Two fresh Chromium ghost-only profiles PASS**, exit zero both times, all 18 geometry stages/profile (textarea, CE, open Shadow DOM textarea, six stages each) plus other Ghost/native typing and layout burst checks.
- **Firefox 162.0.1 ghost-only PASS** (same 18 stages + native typing/burst/iframe checks).
- Full Chromium test passed the entire Ghost group again and registered **24 total measured CE stage checks** across the four runs. Maximum absolute native reference or renderer alignment error was **0.5 CSS px**, well within unchanged 3 px criterion. No threshold relaxation or production adjustment.
- 23/23 new controls; separate clean clone, `npm ci`, `node build.js check`, `node build.js all`, `node scripts/check_release_package.js` PASS. Both 26/26 files, Firefox 14,764,564 bytes / Chromium 14,764,399 bytes; same inventory hashes as 6cd9999. **44/44 Node suites PASS**, 162.41s, three registered model exceptions unchanged. Git diff runtime, all bundles, data, manifests, build and lockfile against 6cd9999 empty.
- **Full Chromium E2E overall FAIL** from a new, distinct downstream selection-toolbar issue (not CRO-03). After the full Ghost group, all 12 editor matrix cases (ProseMirror, Slate, React, Quill), B4 cache checks and both resized iframe cases passed. Reliability continued through other cases but reported exactly two failures: `A2 case/prosemirror` and `A2 fix/prosemirror`; `tests/e2e/reliability.js:80` locator clicks on `[data-action=case]` and `[data-action=fix]` timed out at 2000 ms. Layout shortcut on same complex selection passed; plain CE selection toolbar actions passed. Cause not proven: potentially correct fail-closed toolbar omission vs missing UI, needs separate verification on native ProseMirror selection including AllSelection/complex boundaries. No evidence of text loss from a failed click. Reliability aggregate assertion `reliability.js:150` stopped later fixture/profile suites from running, so full E2E remains open (separate prior C1–C5 proof still refers to unchanged payload). No test bypass or timeout increase.

No application release approval: C2 overall remains open for the newly observed ProseMirror selection case/fix timeout, possible renderer width clipping (separate evidence), full E2E, network and A3 Chromium private hostile-renderer probe. No changes to work, main, integration/stage-18 or the active research branch; do not merge the CI-only workflows into released code.
