# Mayhem Notes changelog

## Unreleased

- The Players tab scouts visible lobby members from local League client match history and ranked stats. Callouts show the exact streak, record, champion sample, or rank that triggered them. Remakes under 5 minutes are excluded, and Streamer Mode or anonymous champ-select names stay unavailable.

## 0.4.4

- Place compact grade pills above the three ARAM Mayhem augment cards, matching the in-game selection layout.
- Keep the overlay click-through: no mouse forwarding, no focus steal, and no repeated window moves when the game bounds have not changed.
- Pre-warm OCR and champion grade data at champ select, detect cards with a fast frame check, and skip repeat reads while the same offer stays on screen.

## 0.4.3

- Show a suggested first Legendary directly under Weapon of Destiny when offered. With eligible items equipped, show the predicted item and slot instead. The recommendation follows live inventory changes without requiring confirmation.

## 0.4.2 compared with 0.3.1

This comparison starts at [the original checkout, 2aad10c](https://github.com/MatthewBento/mayhem-notes/commit/2aad10c43ec10e2029b5531bbdf467c567ba6edf). It includes the local 0.4.0 and 0.4.1 changes.

### Live guide and search

- The desktop has a redesigned match header, sidebar and build controls. Ctrl+K opens build search. Champion and augment names rank ahead of mentions. Search accepts compact names and reordered terms, and clears outdated details when nothing matches.
- The live guide shows up to two matchup suggestions based on known enemy champions and owned items. These suggestions do not change item sets.
- The overlay identifies augments associated with the selected fun build. Skill advice accounts for points spent out of order and waits for complete ability ranks.

### Augment grades and OCR

- Version 0.3.1 could show a tier when a champion page listed the augment. The overlay now displays prominent S–D grades, their sources and a gold outline for a unique top choice when the three cards can be compared. A dash means no grade.
- Current-patch arammayhem.com champion tiers take priority. For missing grades, arammayhem.net champion tiers T1–T4 map to A–D, labeled with the source patch. The fallback accepts the same or immediately preceding patch within a season. Grades do not predict individual match outcomes.
- Two app-specific rules override published tiers. Brand gets S+ for Infernal Conduit. Karma gets Avoid for Back to Basics because it disables Mantra.
- OCR locates three card frames, retries alternate title positions and rejects duplicate readings and low-confidence fuzzy matches. The Windows package unpacks the OCR worker’s dependencies together to address the missing node-fetch error.

### Window and HUD alignment

- A Windows helper reports the foreground game window and client bounds. Capture uses the matching display. Skill markers scale uniformly from bottom center instead of stretching with the primary display.
- Automatic sizing uses visible level-up buttons when available, then an estimate from League settings, then the manual size. Manual positioning remains available. Borderless or windowed play on one monitor is recommended.

### Shop and stability

- Champion changes clear stale builds. Automatic shop sync tracks the item sets independently from rune and spell imports. It retries unconfirmed writes and shows save status. Client confirmation cannot guarantee that an already-open shop refreshed.
- Manual and automatic shop edits run sequentially. The app checks champion IDs, filters invalid items, skips empty blocks and reads sets back after writes. It preserves unrelated sets and blocks writes when the client returns an incomplete list.
- Startup validates champions, augments, combos and items as one release. A completed download replaces the previous snapshot atomically under mayhem-data/stats.json. Invalid snapshots fall back to a valid legacy cache or bundled data.
- Empty game responses stay in waiting mode, missing player rows are skipped, and patch comparisons account for season rollover.

### Build and verification

- Windows builds compile scripts/GameWindow.cs using the 64-bit .NET Framework compiler. The generated helper, OCR language data and portable executable are excluded from source control.
- The test suite grew from 34 to 69 tests. All 69 passed locally on Windows with OpenSSL available. The portable app recovered from a deliberately damaged cache and rendered a simulated live guide.
- Real-match HUD placement, actual League shop refreshes and interactions with other companion apps still need live verification. The local portable executable is unsigned.
