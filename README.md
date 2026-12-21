# Mayhem Notes

A Windows overlay for one ARAM: Mayhem game. While the three augment cards are up, a short note sits under each card: what the augment does, in the game's own words, and how often it is picked overall.

It does not rank cards. It does not show augment win rates. It does not click, buy, or type into League, and it does not read the game's memory.

## Install on Windows

1. Download `MayhemNotes-Setup-0.1.0.exe` (or `MayhemNotes-Portable-0.1.0.exe` if you don't want an installer).
2. Run it. Windows may say the publisher is unknown, because this build is not code-signed. Choose **More info**, then **Run anyway**.
3. The app opens a small window and sits in the tray. Leave it running, then start League.
4. In the League client, set the game to **Borderless** or **Windowed**. Exclusive fullscreen covers the overlay.

No Node install, no API key, and no account. Stats ship inside the app and refresh when the computer is online.

A friend can install the same file. Each copy talks only to that person's own League client and to the public data files.

## During a game

The notes appear only in an ARAM: Mayhem game (`KIWI` on the live client), and only when three card titles are read off the screen or you type them.

- **Ctrl+Shift+M** opens the card window. You can also click the tray icon.
- Type the three names, or pick them from the list, then **Show these notes**.
- **Took left / middle / right** records what you took, in the order you mark them. That record is yours. It is not detected from the game.
- **Up / Down / Left / Right** nudge the notes if they don't sit under the cards.
- **Hide notes** clears the offer.

Screen reading runs locally every few seconds during a Mayhem game once you are level 3 or higher. Screenshots are not saved. If a title is missed, type it. The first time you try this on your PC is the real test of screen reading. Card positions assume a 16:9 layout stretched to the monitor.

The dot next to the date is green after a successful check, gold when the live patch is newer than the stats, and red when the last check failed and the app is using its cache.

## What a note says

Each note is one or two sentences from the game's description of that augment, then one sentence for the overall pick rate published by arammayhem.com, including the change since the previous patch when they published one.

A number in the description is filled from that augment's own spell values. If a number cannot be filled without guessing, that sentence is left out. The note never shows a blank, a hash, or an ellipsis in place of a number.

The app does not show a tier. arammayhem.com's reusable download is pick rates only. Their data page says the download does not include win rates, tiers, or rankings, because Riot asks developers not to publish Mayhem augment win rates. The letters on the website's champion pages, and the overall letter from their chat tool, are outside that download. There is no other free source whose terms allow those tiers to be reused, so none are shown and none are calculated here.

The same limit applies to item builds and skill orders. The site and its chat tool do show a best build and a skill order for a champion, with pick and win rates. Those are not in the CC BY files. The item file in the download is a catalog of names and costs. This app shows the items and skill ranks the live client reports for the current game, and does not recommend a build.

## Data

Checked at startup and again every 24 hours. Files are cached under `%APPDATA%\mayhem-notes\cache`. If a check fails, the last cache or the copy bundled with the app is used.

| Source | Used for | Why it's included |
| --- | --- | --- |
| [arammayhem.com/data](https://arammayhem.com/data/) | Overall pick rates and the change since the previous patch | CC BY 4.0. Free to use with the credit "Data: arammayhem.com". The dataset states that it does not include win rates, tiers, or rankings. |
| [Community Dragon](https://raw.communitydragon.org/) `kiwi.bin.json` and the English string table | Augment names, effect text, icons | Riot's game files, mirrored. Text is the description of the effect, not a ranking. |
| [Data Dragon](https://ddragon.leagueoflegends.com/api/versions.json) versions | Whether a newer game patch is out | Public version list. |
| Live Client Data, `https://127.0.0.1:2999/liveclientdata/allgamedata` | Champion, level, items, skill ranks, game mode | Local API. The self-signed certificate is accepted only for `127.0.0.1`. |

arammayhem.com calls the current stats patch **26.24**. Data Dragon calls that same patch **16.24**. The app treats the second number as the patch. When that number moves ahead of the stats, the status line says the stats are still from the older release.

Credit in the app: **Data: arammayhem.com**, linking to https://arammayhem.com/data/. Descriptions are credited in the card window.

### Sources that were checked and not used

- **arammayhem.com champion pages** (for example `/build/jinx/`) render a letter and an appearance rate for each augment on that champion. Those letters are not in the CC BY JSON, and no public JSON URL for that page was found (`/build/jinx.json`, `/api/build/jinx/`, and `/data/v1/latest/builds.json` are not published files). The data page says tiers are left out of anything meant for reuse. The pages were not scraped.
- **arammayhem.com's public chat endpoint** (`https://arammayhem.com/mcp`, no key) can return an overall augment letter, editorial combo write-ups, and a champion's item build and skill order, including win rates. The site's instructions say to cite the page in a conversation. That is not a license to redistribute the data inside an app. The bridge code is MIT; the dataset is not. Nothing from that endpoint is stored or shown.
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

`npm run sim` opens the Jinx example with the bundled stats. `npm run dist:win` downloads English OCR data and writes `dist/MayhemNotes-Setup-0.1.0.exe` and `dist/MayhemNotes-Portable-0.1.0.exe`. On Linux that build needs Wine. Those two files are the single-file downloads for a later GitHub release. GitHub release assets can be up to 2 GB, so each exe can be attached as one file. They are not committed, because a git blob over 100 MB is rejected.

## Limits

- Screen reading has not been tried against the live League client. It looks for the three titles in fixed bands and can miss if the resolution or UI scale differs. Typing the names is the fallback.
- Augments you already took are only known if you mark them.
- There is no recommended item build or skill order. The sources that publish those are not licensed for reuse in this app.
- Effect text drops a sentence when its number cannot be filled, instead of guessing.
- The installer is unsigned.
- The app only recognizes ARAM: Mayhem when the live client reports game mode `KIWI`.
