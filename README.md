# Mayhem Notes

A Windows overlay for one ARAM: Mayhem game. While the three augment cards are up, a short note sits under each card: the tag arammayhem.com published for that champion, if it published one, the card's pick rate, and the game's own description of the effect.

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

## What a note means

- **god**, **strong**, **trap**, **blackTech**, **entertainment**, and **bug** are combo tags published by arammayhem.com for that champion. They are shown as published. This app does not turn them into S / A / B tiers.
- **No champion tag** means that site has no combo row for this champion and this augment. It is not a rating.
- **pick rate #N** is their overall pick-rate rank, across champions, not a power tier.
- **Effect** is Riot's description of the augment, from Community Dragon, with markup removed. A `…` is a number the game fills in that this app did not resolve. It is not a reason the card is good.
- Pick rate and the change since the previous patch are the published overall figures.

Per-champion S / A / B tiers are not in any source this build is allowed to reuse. See below.

The window also shows the skill ranks and items the live client reports for you. Those are what you have now, not a recommended build. The item file in the public dataset is a catalog of names and costs. It has no per-champion builds and no item win rates, so none are shown.

## Data

Checked at startup and again every 24 hours. Files are cached under `%APPDATA%\mayhem-notes\cache`. If a check fails, the last cache or the copy bundled with the app is used.

| Source | Used for | Why it's included |
| --- | --- | --- |
| [arammayhem.com/data](https://arammayhem.com/data/) | Pick rates, pick-rate change, combo tags, item catalog | CC BY 4.0. Free to use with the credit "Data: arammayhem.com". The dataset states that it does not include win rates or tiers. |
| [Community Dragon](https://raw.communitydragon.org/) `kiwi.bin.json` and the English string table | Augment names, effect text, icons | Riot's game files, mirrored. Text is the description of the effect, not a ranking. |
| [Data Dragon](https://ddragon.leagueoflegends.com/api/versions.json) versions | Whether a newer game patch is out | Public version list. |
| Live Client Data, `https://127.0.0.1:2999/liveclientdata/allgamedata` | Champion, level, items, skill ranks, game mode | Local API. The self-signed certificate is accepted only for `127.0.0.1`. |

arammayhem.com calls the current stats patch **26.24**. Data Dragon calls that same patch **16.24**. The app treats the second number as the patch. When that number moves ahead of the stats, the status line says the stats are still from the older release.

Credit in the app: **Data: arammayhem.com**, linking to https://arammayhem.com/data/. Descriptions are credited in the card window.

### Sources that were not used

- **LazyElo / ARAMKit** publish per-champion tiers. LazyElo says the tiers are ARAMKit's, used with permission. That is not a free reuse license, so those tiers are not shown.
- **aramgg.com** (`data.dtodo.cn`) publishes per-champion augment stats, tiers, and win rates, but the data endpoints need an API key from a signed-in account. Their terms also forbid bypassing access controls. This build does not ask for a key and does not ship their win rates. Riot's developer policy says products should not display win rates for augments.
- The tier letters on the arammayhem.com website are outside the CC BY download. The data page says tiers are left out of the reusable files on purpose. They are not scraped.

## Build from source

Node 22 and Python 3.

```bash
npm install
python3 scripts/build-descriptions.py
npm test
npm start
```

`npm run sim` opens the Jinx example with the bundled stats. `npm run dist:win` downloads English OCR data and writes `dist/MayhemNotes-Setup-0.1.0.exe` and `dist/MayhemNotes-Portable-0.1.0.exe`. On Linux that build needs Wine. The executables are about 109 MB, which is over GitHub's file limit, so they are not committed. A split copy can be joined with `scripts/join-installer.ps1` (run it in the folder that contains the `.part` files).

## Limits

- Screen reading has not been tried against the live League client. It looks for the three titles in fixed bands and can miss if the resolution or UI scale differs. Typing the names is the fallback.
- Augments you already took are only known if you mark them.
- There is no per-champion item build or skill-order recommendation in the data this app uses.
- Effect text drops numbers it cannot resolve instead of guessing them.
- The installer is unsigned.
- The app only recognizes ARAM: Mayhem when the live client reports game mode `KIWI`.
