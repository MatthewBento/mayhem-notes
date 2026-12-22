# Mayhem Notes

A Windows desktop companion for League of Legends. The main window shows the live match, source-backed fun builds, overlay controls, and a Settings tab. While the three augment cards are up in ARAM: Mayhem, a short note sits under each card: what the augment does, in the game's own words, and how often it is picked overall.

The overlay shows champion-specific S–D grades. A gold outline marks a unique top pick of B or better when all three options are graded and comparable. A dash means no published grade. These grades cannot account for every item, composition or previous augment.

**S+** marks Infernal Conduit on Brand. **Avoid** marks Back to Basics on Karma because it disables Mantra. These two app rules override published grades. They are the only special cases in this version.

 It does not show augment win rates. It does not pick, ban, lock in, or ready up, and it does not read the game's memory. League client writes for runes, summoner spells, and item sets stay off until you turn them on.

## Weapon of Destiny

When the offer is visible, **Build first** suggests a first Legendary for your champion if no eligible item is equipped. These are curated defaults for conventional builds, based on [upgradeable stats and inventory order](https://wasfun.lol/augments/weapon-of-destiny). Hybrid and off-meta builds may favor another choice.

**Upgrades** predicts the existing target from the first eligible item in inventory slots 1–6. Move your preferred eligible item ahead of the others before selecting the card and wait for the overlay to refresh. Uncertain inventory data shows a warning. The app never buys, moves or sells items.

## Install on Windows

1. Open the local `MayhemNotes-Portable-0.4.3.exe` after quitting older copies from the Windows tray.
2. Run it. Windows may say the publisher is unknown, because this build is not code-signed. Choose **More info**, then **Run anyway**.
3. The app opens the desktop window and sits in the tray. Leave it running, then start League.
4. In the League client, set the game to **Borderless** or **Windowed**. Exclusive fullscreen covers the overlay.

No Node install, no API key, and no account. Stats ship inside the app and refresh when the computer is online.

A friend can install the same file. Each copy talks only to that person's own League client and to the public data files.

## During a game

The notes appear only in an ARAM: Mayhem game (`KIWI` on the live client), and only when three card titles are read off the screen or you type them.

- **Ctrl+Shift+M** focuses the desktop window and opens the Overlay tab. You can also click the tray icon.
- **Live Game** opens on **Build Guide**. The lobby roster sits behind **Players (N)**. Streamer Mode names stay hidden. It works in champ select and in game for Summoner's Rift, custom Rift, ARAM, custom ARAM, and ARAM Mayhem. Summoner's Rift and Standard ARAM show only OP.GG / U.GG builds: start items, a 6-slot Final Build, runes, spells, and skill order. ARAM Mayhem shows the arammayhem.com Standard build plus researched Fun Builds for that champion, with augment notes and no Summoner's Rift rune page. Click a build tab to follow it for the match. **Add item set** writes a shop page named `Mayhem Notes: <Build Name>`.
- **Fun Builds** browses the bundled Patch 26.24 builds by champion or augment. Each card can add that build's items as a League item set.
- **Settings** shows whether the League client is connected. Auto-import runes, summoner spells, and item sets all start off. Your own rune pages and item sets are never deleted.
- Type the three names, or pick them from the list, then **Show these notes**.
- **Took left / middle / right** records what you took, in the order you mark them. That record is yours. It is not detected from the game.
- **Up / Down / Left / Right** nudge the notes if they don't sit under the cards.
- **Hide notes** clears the offer.

Screen reading runs locally every few seconds during a Mayhem game once you are level 3 or higher. Screenshots are not saved. If a title is missed, type it. The first time you try this on your PC is the real test of screen reading. Card positions assume a 16:9 layout stretched to the monitor.

The dot next to the date is green after a successful check, gold when the live patch is newer than the stats, and red when the last check failed and the app is using its cache.

## What a note says

Each note uses the letter arammayhem.com prints for that augment on that champion, when the champion page lists it. Under the letter is the site's combo write-up when it published one, or where that card sits among the champion's cards, then the overall pick rate. The game's own description is shown only when the page has neither a letter nor a write-up. The app does not invent a letter. When an offered augment is part of a researched Fun Build for the champion you are playing, the overlay card and the Overlay tab readout show a **Fun build** pill, the matching build title, and the short why copied from `bundled/fun-builds.json`.

## HUD placement and item sets

Use **Borderless** or **Windowed** mode on one display. The Windows helper checks the game client area, foreground window and DPI. The app samples visible level-up buttons while points are available. When it cannot measure two buttons it uses an estimate from League’s HUD setting, then the manual size. A measurement stays in effect until the game, window size or HUD settings change. Screen images are processed locally.

Check **Overlay → Detect League HUD size** for the source and scale. If the ring misses, choose a manual size and nudge the marker. The gold letter shows the next available skill in the selected path. The overlay never spends a point.

For shop sets, enable **Settings → Auto-add item sets** before champion select or choose **Add item set** on the live guide. Look for the save confirmation after a swap. In League’s shop, select a **Mayhem Notes** entry under **Item Sets**. Other apps’ entries remain available. Confirmation means the League client returned the saved set. The running shop may already have loaded its list. Try importing before the loading screen and check for other apps writing sets.

**Ctrl+K** opens build search. Name matches come first. Matchup hints use a short list of enemy champions and your inventory. They are suggestions and do not modify the selected item set.

A champion page is read once, then kept for a day. Playing another game the same day uses the saved copy.

## Data

Checked at startup and again every 24 hours. Files are cached under `%APPDATA%\mayhem-notes\mayhem-data\stats.json`. If a check fails, the last cache or the copy bundled with the app is used.

| Source | Used for | Why it's included |
| --- | --- | --- |
| [arammayhem.com champion pages](https://arammayhem.com/build/jinx/), such as `/build/jinx/` | The tier letter, rank, and appearance rate for augments that page lists, the combo write-up, the most common item build, and the skill order | Read when that champion comes up, then cached for 24 hours. Shown with the credit "Data: arammayhem.com". The letter is copied. It is not calculated. Cards missing here can use a fallback grade. |
| [ARAM Mayhem champion stats](https://www.arammayhem.net/champion-stats/) | Fallback grades labeled AM.net and patch | T1 through T4 map to A through D. Accepts the same or immediately preceding patch. The local cache under mayhem-data lasts one day before refresh. |
| [arammayhem.com/data](https://arammayhem.com/data/) | Overall pick rates and the change since the previous patch | CC BY 4.0. Free to use with the credit "Data: arammayhem.com". This download does not include the per-champion letters. |
| [Community Dragon](https://raw.communitydragon.org/) `kiwi.bin.json` and the English string table | Augment names, effect text, icons | Riot's game files, mirrored. Used when a card has no letter and no write-up. |
| [Data Dragon](https://ddragon.leagueoflegends.com/api/versions.json) versions | Whether a newer game patch is out | Public version list. |
| Live Client Data, `https://127.0.0.1:2999/liveclientdata/allgamedata` | Champion, level, items, skill ranks, game mode, all ten players and Riot IDs | Local API. The self-signed certificate is accepted only for `127.0.0.1`. |
| League Client lockfile | Region, match PUUIDs, Solo/Duo and Flex ranks, champ select, and optional rune / spell / item-set writes | Local client API. No Riot API key. Hidden or Streamer Mode players are not looked up. Writes stay off until Settings turns them on. |
| [OP.GG](https://op.gg/) champion build pages | Summoner's Rift and ARAM runes, spells, items, and skill order | Primary live build source. Shown with a clickable OP.GG link. |
| [U.GG](https://u.gg/) overview JSON | Same build fields when OP.GG cannot be read | Backup source. Perk IDs are put back into rune slot order before display or import. |
| Bundled `fun-builds.json` | Patch 26.24 fun builds and trap notes | Source-backed write-ups only. The app does not invent builds. |

arammayhem.com calls the current stats patch **26.24**. Data Dragon calls that same patch **16.24**. The app normalizes the season number before comparing patches, including the first patch of a new season.

Credit in the app: **Data: arammayhem.com**, linking to https://arammayhem.com/data/. Descriptions are credited in the card window.

### Sources that were checked and not used

- **arammayhem.com's public chat endpoint** (`https://arammayhem.com/mcp`) returns an overall augment letter and the same kind of build. The pages are what this app reads. The chat endpoint is not called.
- **LazyElo / ARAMKit** publish per-champion tiers. LazyElo says the tiers are ARAMKit's, used with permission. That is not a free reuse license, so those tiers are not shown.
- **aramgg.com** (`data.dtodo.cn`) publishes per-champion augment stats, tiers, and win rates, but the data endpoints need an API key from a signed-in account. Their terms also forbid bypassing access controls. This build does not ask for a key and does not ship their win rates.

## Build from source

Node 22 and Python 3.

```bash
npm install
python3 scripts/build-descriptions.py
npm test
npm start
```

`npm run sim` opens the Jinx example with the bundled stats. `npm run sim:desktop` opens the sample live match. `npm run dist:win` downloads English OCR data and writes `dist/MayhemNotes-Setup-0.4.3.exe` and `dist/MayhemNotes-Portable-0.4.3.exe`. Build on 64-bit Windows with the .NET Framework 4 compiler available. The prestart and predist scripts compile the window helper. Those two files are the single-file downloads for a later GitHub release. GitHub release assets can be up to 2 GB, so each exe can be attached as one file. They are not committed, because a git blob over 100 MB is rejected.

## Limits

- The champion page lists a letter for the augments it shows, which is a short list per rarity, not every augment. Anything missing from that list has no letter.
- The Final Build row is the top core items, boots, and 4th/5th/6th items from OP.GG or U.GG, in left-to-right order.
- Screen reading has not been tried against the live League client. It looks for the three titles in fixed bands and can miss if the resolution or UI scale differs. Typing the names is the fallback.
- Effect text drops a sentence when its number cannot be filled, instead of guessing.
- The installer is unsigned.
- The overlay notes still appear only when the live client reports ARAM: Mayhem (`KIWI`).
- Custom games are detected from the League client (`isCustomGame`, map 11 or 12, queues 3100 / 3110 / 3200), not from queue id 0.
- If OP.GG and U.GG cannot be read, the build card says it couldn't load a build. It does not fill in a guessed page.
