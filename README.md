# Mayhem Notes

A fast, lightweight Windows companion for **League of Legends**—built for **ARAM: Mayhem**, **ARAM**, and **Summoner's Rift**.

Zero ads. No account. No telemetry. Open source.

---

## Features

- **Mode-Scoped Live Game Guide** — Automatically detects champ select and live matches across Summoner's Rift, ARAM, and ARAM: Mayhem. Shows a clean 6-slot Final Build, starter items, runes, summoner spells, and 1–18 skill order tailored strictly to the mode you're playing.
- **Statistical Lobby Scouting** — In champ select and live games, the Players tab reads each visible player's recent matches from your League client and flags loss streaks, heaters, off-champion picks, specialists, and high-rank standouts with the exact records that triggered them. Hidden or anonymous names stay unavailable.
- **ARAM: Mayhem Augment Overlay** — Displays compact champion-specific **S–D** grade pills above the in-game augment cards, with pick rates and a gold top-pick highlight. Also flags matching **Fun Builds** and guides **Weapon of Destiny** item upgrades. The overlay stays click-through and never takes the mouse.
- **Curated Fun Builds** — Browse source-backed Patch 26.24 Fun Builds by champion or augment and push any build straight to your in-game shop as a compact `MN: <Build>` item set.
- **In-Game Skill Level-Up Hints** — Lightweight HUD indicator highlighting the next skill in your chosen path, with automatic League HUD scale detection and manual nudge controls.
- **Opt-In Client Imports** — Auto-importing runes, summoner spells, and item sets all start **off**. Your existing rune pages and item sets are never deleted. Champ select also has a one-click Import runes & spells action for the current champion and mode.
- **Match History** — Finished games stay on this PC with champion, mode, result, KDA, items, and any augments or Fun Build you used.
- **Updates** — Mayhem Notes checks GitHub Releases on launch and from Settings. Setup can install in place; Portable downloads the new file.

---

## Install on Windows

1. Open [Continuous builds](https://github.com/MatthewBento/mayhem-notes/releases/tag/continuous) and choose the latest **MayhemNotes-Setup** EXE. If you already use Portable, quit it from the system tray first.
2. Run Setup and follow the prompts. Launch **Mayhem Notes** from Start or the desktop. To uninstall, open **Settings > Apps > Installed apps** in Windows. These builds are unsigned, so Windows may show a SmartScreen warning.
3. Leave Mayhem Notes running in your system tray, start League, and set League's display mode to **Borderless** or **Windowed** (exclusive fullscreen hides desktop overlays).

Prefer to run without installing? Download **MayhemNotes-Portable** instead. Updating Portable keeps it portable.

No Node install, API key, or login required. Stats ship bundled and refresh automatically when you're online.

---

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + Shift + M` | Focus Mayhem Notes and open the Overlay tab |
| `Ctrl + K` | Quick-search champions and builds |
| **Tray Icon** | Open, hide, or quit the app |

---

## Transparency & Riot Safety

- **Read-only by default:** Uses League's official local Live Client API (`127.0.0.1:2999`) and local Lockfile. Never reads game memory, injects into the game, or automates picks, bans, ready checks, or purchases.
- **Local-only screen reading:** Augment card detection and HUD scale sampling run locally on your PC. Screenshots are never saved or uploaded.
- **Privacy first:** Streamer Mode names stay hidden, Ranked Solo/Duo anonymous champ-select aliases stay unavailable, and lobby match history is read from the local League client rather than a third-party player API.

---

## Data Sources

All builds, tiers, and augment stats come from public community sources—Mayhem Notes never invents rankings or builds. Data refreshes automatically every 24 hours and falls back to the local cache when offline.

| Source | Used For |
| --- | --- |
| [arammayhem.com](https://arammayhem.com/data/) | ARAM: Mayhem champion augment grades, combo notes, pick rates, and Standard builds (CC BY 4.0) |
| [arammayhem.net](https://www.arammayhem.net/champion-stats/) | Fallback augment grades when a champion page omits a card |
| [OP.GG](https://op.gg/) & [U.GG](https://u.gg/) | Summoner's Rift and standard ARAM builds, runes, spells, and skill orders |
| [Data Dragon](https://ddragon.leagueoflegends.com/) & [Community Dragon](https://raw.communitydragon.org/) | Patch versions, icons, and official augment descriptions |
| Local League Client & Live Client API | Active match state, champion, inventory, ranks, recent match history, and opt-in rune/spell/item-set writes |

---

## Build from Source

Requires **Node.js 22+**, **Python 3**, and (for Windows packaging) 64-bit Windows with the .NET Framework 4 compiler.

```bash
npm install
python3 scripts/build-descriptions.py
npm test
npm start
```

Useful scripts:
- `npm run sim` — Preview the overlay with bundled sample data
- `npm run sim:desktop` — Preview the desktop app with a sample live match
- `npm run sim:desktop -- --live-view players` — Open the sample match on the Players tab with lobby scout flags
- `electron . --sim-desktop champselect` — Preview champ-select scouting, including an anonymous teammate
- `electron . --sim-desktop mayhem-select` — Preview ARAM Mayhem champ select with current-champion and bench win rates
- `electron . --sim-desktop velkoz` — Preview the Vel'Koz Mayhem build guide and published Q-max skill order
- `electron . --sim-desktop import` — Preview champ-select rune and spell import
- `electron . --sim-desktop synergy` — Preview live augment synergy callouts
- `electron . --sim-desktop counters` — Preview enemy team counter callouts
- `electron . --sim-desktop history` — Preview local match history
- `electron . --sim-desktop update` — Preview the update banner and Settings check
- `npm run dist:win` — Build the Windows Setup installer and Portable `.exe` into `dist/`

---

## Credits & Legal

ARAM: Mayhem stats and augment data credited to **[arammayhem.com](https://arammayhem.com/data/)**.

*Mayhem Notes isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.*
