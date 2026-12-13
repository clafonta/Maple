# Mochi — Anki Interoperability

Version 0.2 (draft) · 2026-12-11

Implement from the published file formats and observed behavior. Do not copy Anki source code (AGPL-3.0). Items marked **[verify]** must be confirmed against real files exported from the current Anki desktop release before implementation. Items marked **[proposed]** are defaults that still need sign-off; they are collected in §11. References to ARCHITECTURE and N-005 point to documents that are not in this repo yet.

---

## 1. Scope

| Direction | Format | Milestone |
|---|---|---|
| Import | `.apkg` (deck package) | M1 |
| Import | `.colpkg` (whole collection, §10) | M4 (SHOULD) |
| Import | CSV/TSV text (§9) | M1 |
| Export | `.apkg` | M4 |
| Export | CSV (§9) | M1 |

## 2. `.apkg` structure (import)

An `.apkg` is a ZIP archive. Expected contents **[verify each against current exports]**:

- A SQLite collection database, one of:
  - `collection.anki2` — legacy schema.
  - `collection.anki21` — later legacy schema variant.
  - `collection.anki21b` — newer format: zstd-compressed SQLite **with a different schema** (§2.1).
  - Packages may contain more than one. Use the newest present and **never fall back to an older one**: new-format packages can include a stub `collection.anki2` whose only content is a note asking the user to update Anki. If the newest database can't be read, stop with an error that suggests re-exporting with Anki's "Support older Anki versions" option **[verify option label]**.
- `media` — mapping of numbered archive entries to original filenames. Legacy: JSON object. Newer: zstd-compressed protobuf **[verify; protobuf field layout must be determined from format documentation or reverse-engineered from sample files, not copied from AGPL source]**.
- Numbered files `0`, `1`, `2`, … — media payloads (possibly zstd-compressed in newer packages **[verify]**).
- Possibly a `meta` file describing package version **[verify]**.

Libraries: ZIP via a streaming unzip library; SQLite via the platform adapter or SQLite WASM in the worker; zstd via a JS/WASM decoder (e.g., fzstd). The SQLite WASM build must support registering custom collations (§2.1).

### 2.1 Schema differences

The importer needs two readers that produce one intermediate model. Everything after that point is format-independent.

| | Legacy (`anki2`, `anki21`) | Newer (`anki21b`) **[verify all]** |
|---|---|---|
| Note types, fields, templates | JSON in the `col` table | Separate tables, with protobuf config blobs |
| Decks and deck options | JSON in the `col` table | Separate tables, with protobuf config blobs |
| Deck name separator | `::` | `\x1f` in storage; normalize to `::` |
| Notes, cards, revlog | Tables | Tables, largely the same columns |

- Some newer tables use Anki's custom `unicase` collation. Register a case-insensitive Unicode collation under that name before querying, or queries can fail with `no such collation sequence: unicase`.
- Determine protobuf field layouts independently, as for `media`. Do not copy or generate code from Anki's `.proto` files.

## 3. Mapping to the Mochi model

| Anki | Mochi | Notes |
|---|---|---|
| Note type (model) | `card_style` | Standard "Basic", "Basic (and reversed card)", "Basic (optional reversed card)", "Basic (type in the answer)" and "Cloze" map to built-in kinds when fields/templates match; "Image Occlusion" per §4; otherwise `custom` |
| Note | `note` | Fields kept as HTML; tags → `tags_json` |
| Card | `card` | `template_index` = Anki template ordinal (cloze: cloze number − 1) |
| Deck | Course, Deck and tags | See §3.1 |
| Review log (revlog) | `review_log` | See §3.2 |
| Card scheduling state | not imported directly | Recomputed by replaying eligible review logs through FSRS (ARCHITECTURE §5.2); seeded when there are none (§3.3) |
| Suspended / buried flags | `card.suspended` / `buried_until` | |
| Deck options (presets) | Course settings | Map desired retention and new/day if present; ignore the rest with a summary shown to user |
| Media files | `media` (content-addressed) | Rewrite `src="file.jpg"` / `[sound:file.mp3]` references to app media URLs |

### 3.1 Deck mapping

Anki assigns decks **per card**, but tags belong to **notes**, so sibling cards can sit in different decks.

| Anki deck | Course | Deck | Tag added to the note |
|---|---|---|---|
| `A` | `A` | `A` | none |
| `A::B` | `A` | `B` | none |
| `A::B::C` | `A` | `B` | `C` |
| `A::B::C::D` | `A` | `B` | `C::D` |

- Course and Deck are resolved per card. This requires `card`, not `note`, to carry the deck reference **[confirm against ARCHITECTURE]**.
- Cards directly in `A` use the first row even when `A::B` also exists. If `A::A` exists too, name the first deck `A (top level)`.
- When siblings resolve to different deeper levels, the note gets the union of their tags. The preview shows how many notes are affected.
- Replace whitespace in deck-derived tags with `_`, since Anki tags can't contain spaces.
- For a card in a filtered deck, use its original (home) deck.
- The mapping preview also offers "one course, keep full path as deck name", which keeps the hierarchy per card and adds no tags.

### 3.2 Review log mapping

Map ease 1–4 → Again/Hard/Good/Easy; keep timestamps and durations. Not every row is a real review **[verify type and ease values]**:

| Row | Import | Replay through FSRS |
|---|---|---|
| Learn, review, relearn with ease 1–4 | Yes | Yes |
| Filtered-deck review that didn't affect scheduling | Yes, flagged | No |
| Manual or automatic reschedule (ease 0) | Yes, flagged | No |
| Reset to new ("Forget") | Yes, flagged | No; replay starts after the latest reset |

**Re-import:** store the Anki revlog ID as `review_log.source_ref`, unique per card, and skip rows that already exist. After adding rows, replay the card in timestamp order together with reviews made in Mochi. "Import as copy" creates new cards, so its logs are separate.

### 3.3 Seeding FSRS state without logs **[proposed]**

Cards exported without scheduling normally arrive as new **[verify]** and need no seeding. For a card that has scheduling state but no eligible logs:

1. If the card stores FSRS stability and difficulty, use them **[verify location and format]**.
2. Otherwise, if it is a review card:
   - `stability = max(interval_days, 1)`, since FSRS stability is the interval at 90% retention.
   - `difficulty = clamp(5 + (2500 − ease_factor) / 240, 1, 10)`, where Anki's default ease factor of 2500 maps to 5 and its minimum of 1300 maps to 10.
   - `last_review = due − interval`, converting Anki's day number using the collection creation date.
3. Otherwise (new, or still learning), import it as new.

Mark seeded state so the first real reviews can be evaluated separately.

## 4. Supported template subset

Must render:

- `{{Field}}`, `{{FrontSide}}`, `{{#Field}}…{{/Field}}`, `{{^Field}}…{{/Field}}`
- `{{cloze:Field}}` with `{{c1::text}}` and `{{c1::text::hint}}`, multiple cloze numbers per note
- `{{type:Field}}` and `{{type:cloze:Field}}`
- `{{hint:Field}}`, `{{text:Field}}`
- `[sound:file]` → audio player
- MathJax-style `\( \)` and `\[ \]` → rendered with KaTeX (unsupported macros fall back to raw text with a warning)
- Card CSS, including `.card`, `.nightMode` / night-mode classes **[verify current class names]**

**Image Occlusion:** Anki's template depends on its own JavaScript, so it can't run as a normal template. In M1, import the notes, media and masks without loss, and list them as "not yet reviewable" instead of showing the image with its answers visible. Native rendering is planned for a later milestone **[proposed]**.

Not supported in v1 (shown as raw text with a one-time notice listing affected styles): add-on-specific filters, `{{tts …}}` (SHOULD in later milestone using platform TTS), arbitrary JavaScript (unless the user opts in per ARCHITECTURE §7).

## 5. Security on import

- Treat all imported HTML/CSS as untrusted (N-005).
- **Sanitize with an allowlist** (e.g., DOMPurify) of elements, attributes and URL schemes; drop everything else. This must cover:
  - `<script>`, event-handler attributes, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<base>` and `<meta>`.
  - `javascript:` URLs, and `data:` URLs other than raster images.
  - Inline SVG scripts and `foreignObject`. SVG media files are shown only through `<img>`.
  - CSS `@import`, and `url()` values that don't resolve to imported media.
- Sanitize the final HTML **after** template rendering, since separate fields can combine into unsafe markup.
- **Isolate cards from the app:** render each card in a sandboxed `<iframe>` without `allow-same-origin`, so card CSS can't restyle or cover the app UI and card code can't reach app storage or sessions.
- If the user opts in to JavaScript for a style (ARCHITECTURE §7), add only `allow-scripts` to that sandbox. Never combine it with `allow-same-origin`.
- Block remote URLs by default with a Content Security Policy on the card frame; show "This card loads images from the internet — allow?" per style.
- Reject ZIP entries with absolute paths, `..` segments or links. Treat media filenames as untrusted text.
- Enforce limits on **actual decompressed bytes**, for both ZIP and zstd, not on sizes declared in headers. Configurable defaults **[proposed; tune with device testing]**:

| Limit | Desktop browser | Mobile browser |
|---|---|---|
| Collection database, decompressed (held in WASM memory) | 256 MB | 100 MB |
| Total media, decompressed (streamed, one file at a time) | 2 GB | 500 MB |
| File count | 100,000 | 25,000 |
| Compression ratio, for entries over 10 MB decompressed | 200:1 | 200:1 |

Check available browser storage before starting, and name the limit that was exceeded in the error.

## 6. Import UX

1. User picks file → app reads metadata only and shows: number of notes/cards, decks and proposed Course/Deck mapping, number of media files, whether review history is included, any unsupported features.
2. User confirms → import runs in background with progress; app stays usable.
3. Re-importing the same deck updates existing notes (matched by Anki note GUID stored in `note.source_ref`) instead of duplicating; user chooses "update content, keep my progress" (default) or "import as copy".
4. Result screen: counts imported/updated/skipped, with a downloadable log of anything skipped.

## 7. Export to `.apkg`

- Write the **legacy schema** (`collection.anki2` + JSON `media` map), which is the most widely importable form **[verify current Anki desktop, AnkiMobile and AnkiDroid all import it]**. Reference for the legacy schema behavior: the MIT-licensed `genanki` Python library documents and generates it; read it for format understanding.
- Export built-in styles as standard Anki note types with the standard field names, so the result looks native in Anki.
- Include review history (revlog) so the user's progress carries over; cards' Anki scheduling fields are derived from FSRS state as the inverse of §3.3 **[proposed]**:
  - Interval = days from last review to due date, minimum 1; due = that date as an Anki day number.
  - Ease factor = `max(1300, round(2500 − (difficulty − 5) × 240))`.
  - Repetitions and lapses are counted from the review log. New cards export as new.
- Preserve the original Anki note GUID for notes that were imported, so round-tripping doesn't duplicate.

## 8. Test corpus

Build `packages/interop/fixtures/` from decks created by the team in current Anki desktop (no third-party copyrighted decks in the repo), covering: each standard note type, cloze with hints, nested decks, images, audio, LaTeX, custom CSS, suspended cards, and decks exported both with and without scheduling.

Also cover the cases that are easy to get wrong:

- The same deck in legacy and newer formats, which must import identically.
- A newer-format package whose `anki21b` is corrupt, which must fail rather than import the stub.
- Single-level decks, sibling cards in different decks, and cards in filtered decks.
- Manual reschedules, "Forget", filtered-deck reviews, and importing the same file twice.
- Optional reversed cards and Image Occlusion.
- Hand-built hostile files: path traversal, ZIP and zstd bombs, and each item in the §5 sanitizer list.
- CSV with each delimiter, quoted line breaks, a BOM, invalid UTF-8 and Anki header lines.

Round-trip test (M4): import → export → import into Anki → compare note/card counts and field contents.

## 9. CSV/TSV

### Import (M1)

- **Encoding:** UTF-8, with or without a BOM. If decoding fails, ask the user to choose an encoding; never silently replace characters.
- **Delimiter:** detect comma, tab or semicolon and let the user override it. Follow RFC 4180 quoting, including line breaks inside quoted fields.
- **Anki header lines:** honor `#separator`, `#html`, `#columns`, `#notetype`, `#deck`, `#tags` and the matching `... column` forms, including `#guid column` **[verify current list]**.
- **Mapping:** show the first rows, then let the user choose the card style, target deck, and which column feeds each field, tags or nothing. Offer "first row is a header".
- **HTML:** off by default, so content is escaped and imported as text. When enabled, §5 applies.
- **Duplicates:** match on GUID when present; otherwise on the first field within the same card style. The user chooses update (default), skip or import anyway.
- **Errors:** skip malformed rows, continue, and list them by line number in the §6 result log.

### Export (M1)

- UTF-8, comma-delimited, RFC 4180 quoting, one row per note: GUID, card style, deck, tags, then fields. If a note's cards are in different decks, use the first card's deck.
- Include Anki header lines by default, with an option to leave them out.
- Review history, scheduling and media files are not included; say so in the export dialog.
- Spreadsheets can run cells starting with `=`, `+`, `-` or `@` as formulas. Export content unchanged so it round-trips, and offer a "safe for spreadsheets" option that prefixes those cells with `'`.

## 10. `.colpkg` (M4)

Uses the same readers, mapping and security rules as `.apkg`, with these differences:

- In Anki, importing a `.colpkg` replaces the whole collection. In Mochi it **always merges** and never deletes existing data; state this before the user confirms.
- It covers every deck, so the preview lets the user choose which top-level decks to import.
- Expect larger files; §5 limits apply.

## 11. Open decisions

| # | Decision | Needed by |
|---|---|---|
| 1 | Product name: an existing flashcard app, mochi.cards, is already called Mochi and imports Anki decks | Before public launch |
| 2 | Deck reference on `card` rather than `note` (§3.1) | M1 |
| 3 | FSRS seeding rule (§3.3) | M1 |
| 4 | Import limits per platform (§5) | M1 |
| 5 | Milestone for native Image Occlusion (§4) | M1 |
| 6 | Export scheduling mapping (§7) | M4 |
