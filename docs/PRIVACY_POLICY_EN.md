# RU/EN T9 Autocomplete Privacy Policy — draft (EN)

**Not published.** Technical draft for the proposed v1.0, prepared on 23 December 2026 against `adb7e7a`. Before publishing, address the identified risks (particularly the open DOM containing personal suggestions and private RAM isolation), verify the final code, and confirm the operator, contact and dates. See [RELEASE_PRIVACY_AUDIT.md](RELEASE_PRIVACY_AUDIT.md). This is not a legal or store-compliance certification.

- Extension operator/developer: **[confirmed name or legal entity]**
- Privacy contact: **[public support email or contact form URL]**
- Effective date: **[date of the approved policy's publication]**
- Policy page: **[public URL of the approved policy]**
- Extension version: **[final release candidate/version]**

## 1. Why data is processed

T9 is a browser extension for Russian and English typing assistance, spelling and keyboard-layout corrections, punctuation, transliteration, text snippets and typing statistics. It uses local dictionaries and a local model. No external API, analytics service or channel for sending user text to the developer was identified in the inspected code. Dictionaries and the model are loaded from the installed extension package.

## 2. Information processed by the extension

- **Input and context:** content of eligible text fields and editors, a word or prefix, nearby words, context around the caret and selected text, for suggestions, corrections, transliteration and positioning of the suggestion overlay. Processing occurs within the browser.
- **Page context:** when session vocabulary is enabled, T9 examines a bounded portion of the current page's DOM text and the active field, selecting significant words, names and frequencies for local suggestions. This feature is enabled by default in the inspected version. Some elements are excluded based on tags and attributes; these filters do not guarantee detection of all hidden or sensitive content. The session vocabulary lives in temporary memory. The site or hostname may be used for local allow/block rules and style adaptation.
- **Personalization:** manually saved or learned words, unknown words and counters, suggestion acceptance frequency and timestamps, word pairs/triples, exclusions, suppressed corrections and dismissed suggestions. In the inspected version, learning, remembering undone corrections and adaptive corrections are separate settings enabled by default. These records may contain personal words from typed text. Snippets are user-defined text inserted through shortcuts.
- **Correction history:** up to 50 recent records with the original word, replacement, preceding word, timestamp and undo markers. Separate typing statistics contain numeric totals and up to 100 actual typo/replacement pairs with counters, and expected/typed characters used for the keyboard heatmap. Typing speed measurements are separate numeric totals; disabling speed measurements does not stop all history or statistical records.
- **Diagnostics:** local numeric aggregates for suggestion displays, acceptance, undo, source categories and response timing. Stored `usageMetrics` do not contain original words. DEBUG mode (off by default) in the inspected version may print original words, candidates and corrections in the developer console; T9 itself does not send these to the developer, but they may appear in local logs/screenshots. Avoid enabling DEBUG when using sensitive information.
- **Settings and backups:** interface and language preferences, website lists. On explicit user request, a local unencrypted JSON file is created containing selected settings, personal dictionaries/N-grams, snippets, site lists, keyboard model and numeric diagnostics. Separately copying undone corrections places textual records with their context and timestamps on the system clipboard. A normal backup does not contain the full correction log or the full typing history.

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

**Current inspected version caveat:** an unaccepted personal suggestion may be readable by the host page's scripts through the open suggestion-overlay DOM. We do not claim that a website cannot read any suggestion. This boundary must be corrected and retested before v1.0; this paragraph may then be updated only based on verified findings. Exporting JSON files, copying records or sharing those materials are separate explicit user actions, not automatic sends to the developer.

## 5. Sensitive fields and private browsing

T9 attempts to avoid password-type fields, known password, one-time code, payment/card and CAPTCHA attributes, numeric/telephone/decimal input modes and other marked sensitive fields. Users can disable it for websites, code editors and contenteditable editors. Detection is based on field types and attributes: a nonstandard website or a secret entered in an ordinary text field may not be recognized. For confidential information, we recommend disabling the extension on that website or using the allowlist.

Private/incognito mode is available only if permitted by the browser. The inspected background code blocks routine automatic writes of learned words, correction history, typing statistics and diagnostics from private web tabs; explicit local exclusions stay temporarily in private-tab memory. The standard profile may be read to generate suggestions, and some private queries without overrides in the current version use a shared RAM cache. Closing a private tab does not guarantee immediate removal of all such data from memory. Synthetic private text was not shown to persist to the ordinary profile in the test. User actions on the extension's own settings page may modify the profile. Full isolation is not promised before fixes and tests are completed.

## 6. Your controls and deletion

In settings, users can enable or disable T9, configure website lists, session vocabulary, automatic learning, remembering undone corrections, adaptive behavior, typing speed measurement and DEBUG; remove individual words/pairs, clear history and statistics, or reset the local profile. Turning off one control does not delete already stored data or disable all independent forms of recording. Full reset clears `storage.local`, the user profile and the background's IndexedDB cache, then initializes default settings; before the final version is verified we do not promise to erase every local variable or record outside that storage. For example, the simple/expert interface preference in `localStorage` is retained in the inspected version.

Reset does not delete previously downloaded JSON files, clipboard content, screenshots or data on visited websites. Manage those copies separately. Uninstalling the extension and clearing browser profile data use the browser's own procedures and capabilities; external copies are not automatically removed.

## 7. Contact and policy changes

For questions about how the extension works or handles data, use **[confirmed operator contact]**. Please do not send confidential records in logs or backups without reviewing them; an anonymized synthetic example is sufficient to explain a problem.

When data categories, permissions or processing mechanisms change, the current approved and dated policy will be published at **[public URL]**. The operator must confirm its notification process before publication.
