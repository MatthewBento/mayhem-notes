# Mayhem Notes changelog

## Unreleased

## 0.6.7

- Overhaul the Live Game Players/Lobby UI: full-width scouting rows, tier-colored rank badges, visual W/L form strips, horizontal OP.GG/U.GG/LoG links, and an upgraded ARAM Mayhem bench bar ([#36](https://github.com/MatthewBento/mayhem-notes/pull/36)).

## 0.6.6

- Performance: recheck game focus every 200 ms with a persistent window helper so the overlay returns faster after clicking back into League ([#35](https://github.com/MatthewBento/mayhem-notes/pull/35)).
- Performance: read region, gameflow, and champ select in parallel, and show the champion lobby before slow build and grade fetches finish ([#35](https://github.com/MatthewBento/mayhem-notes/pull/35)).
- Add debug timing logs for focus recovery, client reads, lobby publish, builds, and grades ([#35](https://github.com/MatthewBento/mayhem-notes/pull/35)).
- Add a Year in LoL sidebar tab that shows yearly recaps for the configured Riot ID, with 2021-2026 year switching ([#31](https://github.com/MatthewBento/mayhem-notes/pull/31)).
- Polish the Year in LoL tab layout and fix setup, duplicate loads, error states, and scrolling ([#32](https://github.com/MatthewBento/mayhem-notes/pull/32), [#34](https://github.com/MatthewBento/mayhem-notes/pull/34)).
- Fix the Live Game lobby mismatch when gameflow reads time out or champ select is active ([#30](https://github.com/MatthewBento/mayhem-notes/pull/30)).
- Desktop UI cleanup: remove the Overlay tab, add a collapsible icon sidebar, reformat Lobby, make Match History full page, and simplify copy ([#30](https://github.com/MatthewBento/mayhem-notes/pull/30)).
- Save pending personal notes to the original champion and mode on swaps. Late loads and save confirmations no longer replace newer typing. Show a warning if saving fails in the active editor. ([#33](https://github.com/MatthewBento/mayhem-notes/pull/33))

## 0.6.5

- Fix Live Game lobby mismatch during champ select — ignore stale Riot Live Client Data (port 2999) during pre-game LCU phases and reset cached champ-select rosters/ranks/scout history on dodge or new lobby ([#28](https://github.com/MatthewBento/mayhem-notes/pull/28)).

## 0.6.4

- Add local per-champion, per-mode personal notes in desktop champ select, shown beside the guide ([#26](https://github.com/MatthewBento/mayhem-notes/pull/26)).
- Restore the original shop items when switching back to a saved build while League is still saving another build ([#25](https://github.com/MatthewBento/mayhem-notes/pull/25)).

## 0.6.3

- Fix stale `MN:` shop item sets when ARAM bench swaps happen faster than League confirms writes. Superseded champion syncs no longer `PUT` after a newer pick.
- Keep champion select and loading-screen sync aligned during rapid bench swaps, including timed-out champ-select reads and stale async build refreshes ([#22](https://github.com/MatthewBento/mayhem-notes/pull/22)).
- Fix the desktop live game **Players** toggle snapping back to **Build** on every roster poll ([#20](https://github.com/MatthewBento/mayhem-notes/pull/20)).

## 0.6.2

- Fix the desktop live game **Players** toggle snapping back to **Build** on every roster poll.

## 0.6.1 (local test build)

- Show Solo/Duo and Flex ranks with LP for both teams during loading. Use Blue and Red labels while League resolves the local player's team. Keep anonymous ranks hidden.

## 0.6.0 (local test build, based on 0.4.10)

- Adjust published grades for selected build, inventory, listed pairings and personal outcomes. S++ requires a top-tier pairing. F marks kit conflicts. Three distinct graded C-or-lower offers trigger a reroll hint.
- Display team gaps, bench options, defensive purchase trends and quest item checklists under Match notes. Death shopping shows individually affordable alternatives from the selected build. It cannot verify free inventory slots or shop availability.
- Add recent champion records, repeated teammate signals and prior encounters when League supplies match and team IDs. Shared games do not confirm a premade group.
- History summarizes known outcomes from the last 40 local matches by champion, selected build and augment. Six known outcomes are needed for a personal grade adjustment. Reviews depend on complete recognized offers and recorded picks. Damage depends on client availability.
- Overlay includes two calibration previews, title size, opacity, accent, compact layout, patch and cache status, process metrics and OCR counts. Ctrl+Shift+F9 saves a local diagnostic report without uploading it.
- Portable updates test a separate profile first. A startup monitor attempts to reopen the previous portable executable after 90 seconds if the new desktop never confirms readiness and the single-instance lock is available. No installer downgrade or data rollback.
- Tested with unit tests and simulated screens. Live League behavior and an actual release upgrade still need testing.

## 0.4.10 (local integration)

- Show team-aware rank and recent form during champion select and loading.

## 0.4.9 (local test build)

- Show a click-through reminder during ARAM and Mayhem champion select when a tank is missing Flash or Mark. Accept either order and dismiss on correction, swap or lobby exit. No spell changes are made by the reminder.

## 0.4.8 (local test build)

- Use the gold M and teal diamond for the tray, taskbar and Windows executable.
- Add Settings → Remove Blitz sets for one-time cleanup of account and local Recommended item sets. Back up before removal and match Blitz as a separate word.

- Hold the measured suggestion layout through small hover animations and keep the box height fixed.
- Monitor title lettering while cards are visible. A change schedules a quick scan of the affected slots, with periodic fallback if the Windows helper is unavailable.
- Retry unreadable titles and tolerate one missed frame while the independent dismissal watcher is active.

## 0.4.7 (local test build)

- Recheck HUD alignment for each available point and use a static outline without the extra badge over League’s level-up arrow.
- Route both manual and automatic Mayhem Fun Builds through the same component and six-item shop layout. Complete partial suggestions from champion builds and mark the result as suggested. Keep the first original UID to update older sets and disambiguate duplicate names.
- Show Wooglet’s quest purchases before the combined reward. Test all bundled variants and the Corki HUD geometry.

## Unreleased

- Fun Builds uses a full-height split pane: the champion list and build detail scroll independently, and each card shows the arammayhem.com rating, a readable write-up, augment tiles, and a Core Items grid.
- Champ select to live game keeps already-fetched teammate ranks and match history, then fills all 10 players from LCU gameflow PUUIDs. Loading-screen polls no longer wipe the lobby back to Waiting, and later Live Client polls do not blank resolved ranks or recent games.
- ARAM and ARAM Mayhem champ select swaps, including bench swaps with empty `actions`, immediately refresh the champion header, build tabs, items, Fun Builds, and skill order.
- Skill orders now come from the published champion page or OP.GG / U.GG path for the active mode. Hardcoded Mayhem priorities are gone, so Vel'Koz follows the published Q max instead of a leftover E max. Champ select swaps and new games clear the previous champion's skill order in the desktop guide and the in-game level-up cue.
- ARAM and ARAM Mayhem champ select show win rate and tier for the current champion and every bench option, using mode-separated public stats. Missing values stay as —.
- Tightened the 2-column Players rows so the LoG profile link stays fully visible at standard desktop widths.
- Rebuilt the desktop companion in the approved Obsidian Pro Companion layout, with a wider unclipped sidebar and the same real Data Dragon / arammayhem.com sources.
- Shortened shop item set titles to `MN: <Build>`.
- Players tab scouting now times out stuck League client requests, fills wins and losses progressively, and no longer freezes on `Loading recent games` after champ select becomes a live game.
- Champ select hides the Enemy Team panel until enemy players are actually revealed.
- Off-champion warnings use spoken wording and stay off in ARAM and ARAM Mayhem.

## 0.4.7

- Checks GitHub Releases on launch and from Settings, then shows a quiet update banner. Setup builds can download and install; Portable builds download the new file and open it.
- Champ select has a one-click Import runes & spells action for the current champion and mode, plus an optional auto-import toggle. League refusals show inline, including a full rune page list or a locked spell phase.
- During ARAM Mayhem, mark the augments you already took to see remaining pairings from published combos and Fun Builds. Nothing here invents rankings or win rates.
- Finished games save locally with champion, mode, result, KDA, items, and any augments or Fun Build used. Match History shows recent games and which of those actually won.
- When the enemy team is known, compact callouts flag heavy healing, magic damage, physical damage, tanks, and hard crowd control from champion kits and Data Dragon traits.

## 0.4.6

- Added 534 six-item options across all 173 champions from arammayhem.com patch 26.24. Refresh from the active champion page and use the bundled snapshot offline. Of these, 442 match a published three-item core. Other purchase orders are estimates.
- Added champion priorities and build overrides for different playstyles. These are local recommendations, not per-build skill statistics. Account for free starting ultimates and alternate leveling on Jayce, Aphelios and Udyr.
- Show starting components and potion counts in the guide. Add the champion and variant to shop set titles. Reproduce the desktop preview with `--sim-desktop roster`.
- The in-game skill level-up ring and badge keep their placement and gain a short gold sheen plus a soft breathing glow while the cue is visible.

- The Players tab scouts visible lobby members from local League client match history and ranked stats. Callouts show the exact streak, record, champion sample, or rank that triggered them. Remakes under 5 minutes are excluded, and Streamer Mode or anonymous champ-select names stay unavailable.

## 0.4.5

Changes since 0.4.4 (PR #8)

- Standard Mayhem sets now include a 1,400 gold start, ordered recipes, final build, situational swaps and boots. Mana users starting Shadowflame see Lost Chapter and four potions as a separate opener. Recipes and prices use Riot Data Dragon 16.24.1. Regenerate with `node scripts/shop-data.js item.json champion.json` using matching en_US files.
- Added four curated Miss Fortune choices. AP maximizes E first. Lethality, crit and sustained AD maximize Q. Other champions use available build paths, selected variant rules or the champion order when no specific plan exists.
- Check live ranks before recommending a point. Prioritize conventional ultimate ranks at 6, 11 and 16, recover missed skills and project remaining levels in the desktop guide.
- Locate skill icons from the level-up chevrons, keep manual offsets, and hide the skill cue while choosing an augment. The Windows helper checks a small strip of card borders every 45 ms while grades are visible. Two misses dismiss them independently of OCR. No mouse hooks or game memory access.
- Retained PR #8's above-card grades and native click-through. No changes to lobby scouting.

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
