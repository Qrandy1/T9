# RU/EN T9 Autocomplete Privacy Policy — draft (EN)

**Not published.** Technical draft for the proposed v1.0, updated on 24 December 2026 for the 18.5-A+B candidate (`7fbb21a`) and 18.5-C1 work. Partial independent [C2 acceptance](STAGE18_5_C2_ACCEPTANCE.md) was run on candidate `e539b44`; Chromium coverage, comprehensive network observation, store requirements and final acceptance remain open. The operator, contact, public URL and effective date are not confirmed. See [RELEASE_PRIVACY_AUDIT.md](RELEASE_PRIVACY_AUDIT.md) and [STAGE18_5_INTEGRATION_REHEARSAL.md](STAGE18_5_INTEGRATION_REHEARSAL.md). This is not a statement of legal compliance or store approval.

- Extension operator/developer: **[confirmed name or legal entity]**
- Privacy contact: **[public support email or contact form URL]**
- Effective date: **[date of the approved policy's publication]**
- Policy page: **[public URL of the approved policy]**
- Extension version: **[final release candidate/version]**

## 1. Why data is processed

T9 is a browser extension for Russian and English typing assistance, spelling and keyboard-layout corrections, punctuation, transliteration, text snippets and typing statistics. It uses local dictionaries and a local model. No external API, analytics service or channel for sending user text to the developer was identified in the inspected code. Dictionaries and the model are loaded from the installed extension package.

## 2. Information processed by the extension

- **Input and context:** content of eligible text fields and editors, a word or prefix, nearby words, context around the caret and selected text, for suggestions, corrections, transliteration and positioning of the suggestion overlay. Processing occurs within the browser.
- **Page context:** when session vocabulary is enabled, T9 examines a bounded portion of the current page's DOM text and the active field, selecting significant words, names and frequencies for local suggestions. This feature is enabled by default in the inspected version. Collection excludes recognized hidden and sensitive branches, fields and extension UI; detection cannot guarantee recognition of all nonstandard hidden or sensitive content. The session vocabulary lives in temporary memory. The site or hostname may be used for local allow/block rules and style adaptation.
- **Personalization:** manually saved or learned words, unknown words and counters, suggestion acceptance frequency and timestamps, word pairs/triples, exclusions, suppressed corrections and dismissed suggestions. In the inspected version, learning, remembering undone corrections and adaptive corrections are separate settings enabled by default. These records may contain personal words from typed text. Snippets are user-defined text inserted through shortcuts.
- **Correction history:** up to 50 recent records with the original word, replacement, preceding word, timestamp and undo markers. Separate typing statistics contain numeric totals and up to 100 actual typo/replacement pairs with counters, and expected/typed characters used for the keyboard heatmap. Typing speed measurements are separate numeric totals; disabling speed measurements does not stop all history or statistical records.
- **Diagnostics:** local numeric aggregates for views, acceptances, undos, source categories and response timing. Stored `usageMetrics` do not contain original words. DEBUG is off by default; after A/B, inspected paths do not print query or correction text, and background query/typo diagnostics are numeric or boolean without original words. This does not guarantee that browser developer tools never contain other information; avoid sharing confidential screenshots or logs.
- **Settings and backups:** interface and language preferences, website lists. On explicit user request, a local unencrypted JSON file is created containing selected settings, personal dictionaries/N-grams, snippets, site lists, keyboard model and numeric diagnostics. Separately copying undone corrections places textual records with their context and timestamps on the system clipboard. A normal backup does not contain the full correction log or the full typing history. The separate word-storage preference is not exported or changed by import. Export of personal sections and copying textual correction records require a warning and a second confirmation.

## 3. Local storage and retention

Profile data is kept in the extension's local browser storage (`storage.local`), not `storage.sync`; the options page's simple/expert preference is stored in its `localStorage`. `IndexedDB` caches the packaged dictionaries, indexes and model. Temporary memory contains context, intermediate candidates, query caches and neural computation caches. The shared LRU cache is limited by entry count, not a strict time limit.

| Records | Retention/bound |
|---|---|
| Correction history | latest 50 records or until cleared |
| Word pairs/triples | normally up to 2,000 bigrams and 1,500 trigrams, or until removed/reset |
| Unknown words, suppressions/dismissals | normally up to 500 unknown words and 300 each of suppressions/dismissals, or until cleared |
| Typing statistics | up to 30 daily buckets, 100 typo pairs and 30 legacy speed samples; lifetime totals until reset |
| Personal dictionary, snippets, settings and aggregates | until the user removes/resets them or the browser clears storage; no fixed calendar expiry was established |
| Session context and caches | temporary memory with size bounds or rebuilding; individual entries are not guaranteed to be erased immediately when a tab closes |

The extension does not implement separate encryption of its profile records or exported JSON file. Device and browser-profile protection depends on the browser, operating system and user's configuration.

## 4. Information transfers and the website boundary

No mechanism for sending typed text, personalization records or diagnostic metrics to an external extension server was identified in the inspected code. A suggestion or correction accepted by the user becomes part of the content being edited on the website; subsequent handling of that content is governed by the website. Websites and the browser may have their own network operations, policies and permissions.

In the 18.5-A candidate, unaccepted personal suggestions are displayed in an extension-origin iframe, rather than as plaintext in the page-readable overlay. Synthetic Firefox checks across two origins, list and Ghost modes, and a private window verified that the page could not read the unaccepted marker, a forged channel was rejected, and the renderer cleared on blur or sensitive-field focus. A separate local probe observed no external HTTP/S requests in the exercised scenarios and APIs, not a comprehensive network monitor. Chromium and full acceptance remain open; this is not a guarantee against all side channels, screenshots or browser compromise. Accepted text becomes part of the website's content. Exports and clipboard actions are separate explicit actions, not automatic sends to the developer.

## 5. Sensitive fields and private browsing

T9 attempts to avoid password-type fields, known password, one-time code, payment/card and CAPTCHA attributes, numeric/telephone/decimal input modes and other marked sensitive fields. Users can disable it for websites, code editors and contenteditable editors. Detection is based on field types and attributes: a nonstandard website or a secret entered in an ordinary text field may not be recognized. For confidential information, we recommend disabling the extension on that website or using the allowlist.

Private/incognito mode is available only if permitted by the browser. Background code blocks routine automatic writes of learned words, correction history, typing statistics and diagnostics from private web tabs. In the verified candidate, private queries bypass ordinary caches even without overrides; temporary context caches are scoped, and temporary exceptions are scoped to private tabs and removed on closing them. The standard profile may be read to generate suggestions, but private tabs do not automatically modify it. Synthetic Firefox tests confirmed two-tab isolation, the ordinary cache remaining unaffected and absence of the private marker in persistent storage. This is not a guarantee of physical memory erasure. Explicit actions on the extension's own settings page may modify the profile.

## 6. Your controls and deletion

In settings, users can enable or disable T9, configure website lists, session vocabulary, automatic learning, remembering undone corrections, adaptive behavior, typing speed measurement and DEBUG; remove individual words/pairs, clear history and statistics, or reset the local profile. The separate **Store original words for personalization** control defaults to the previous behavior. When disabled and confirmed by the background service, new automatic lexical writes, textual correction history, undo learning and associated background context caching are blocked. Numeric aggregates and explicitly user-managed entries remain independent. Existing data are not automatically deleted and may continue to be used for suggestions; operations processed before the background observes the change may finish. Turning off storage does not stop processing current input or context. Use the separate deletion controls for previously retained data.

Full reset clears `storage.local`, the user profile and the background's IndexedDB cache, then restores defaults, **including enabling word storage**, as stated in the confirmation. The UI does not report a successful deletion unless the background verifies it. A failure may require checking the current state and retrying. Settings-only reset, presets and JSON import do not change the separate retention preference. The options page's simple/expert preference in `localStorage` and browser-managed permissions are outside the profile reset.

Reset does not delete previously downloaded JSON files, clipboard content, screenshots or data on visited websites. Manage those copies separately. Uninstalling the extension and clearing browser profile data use the browser's own procedures and capabilities; external copies are not automatically removed.

## 7. Contact and policy changes

For questions about how the extension works or handles data, use **[confirmed operator contact]**. Please do not send confidential records in logs or backups without reviewing them; an anonymized synthetic example is sufficient to explain a problem.

When data categories, permissions or processing mechanisms change, the current approved and dated policy will be published at **[public URL]**. The operator must confirm its notification process before publication.
