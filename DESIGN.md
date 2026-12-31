# Mayhem Notes desktop design

## Desktop

The left rail keeps Live Game, Fun Builds, History, Year in LoL and Settings in the same order when collapsed. Ctrl K opens build search. Live Game shows the League connection and shortcuts between games. During play the champion, guide, players and import controls take priority.

The main content is a CSS size container. Guide columns and team tables respond to the space left after resizing the sidebar. Keep the team and history rows aligned when values are missing.

## Appearance

Settings → Appearance offers Classic (gold and charcoal) and Rift (violet and mint). Both default to System and support fixed Light and Dark modes. Classic with Dark is closest to the earlier palette. It retains the updated layout.

Use the shared color variables in `src/renderer/theme.css`. The game overlay applies the color scheme to notes and shop suggestions so the rest of the window stays transparent. The scout preload reads the same local preference while the scout document keeps scripts disabled.

The appearance choice lives in the renderer's `mayhem.appearance` storage entry. It requires no migration of notes, match history or account settings.

## Screen behavior

- Live Game links recent champions to build search. During selection, the offers retain direct picking and the bench pairs public stats with personal records. The guide groups final items and shows skill priority above the level grid.
- Players shows pending history checks and matching columns for both teams. The floating scout separates rank from LP and keeps team markers visible down the rows.
- Fun Builds keeps the selected champion or augment visible while reading longer guides. Clear search returns to the catalog after an empty result.
- History filters by champion, mode, build and outcome. The overall record excludes unknown outcomes. Expanded matches keep saved stats visible while retrying League and omit team damage totals when a value is missing.
- Year in LoL pairs the selected year with the account form. Settings shortcuts focus each section. Save account applies a complete Riot ID or clears the account when the field is empty.
- The picker labels cards by screen position. In-game notes keep the original anchors and use a highlighted grade for the top pick. The overlay remains click-through.

## Layout checks and rollback

Compare 1040 × 680 and 1360 × 880 with the sidebar expanded and collapsed. Check focus order, reduced motion, both palettes, the native recap bounds and the alignment of the notes above all three cards in borderless League.

To restore the previous interface, revert the single UI PR on main. Classic Dark keeps the new layouts. The earlier version ignores the appearance preference.

## Provenance

- Champion, item, and augment icons: Data Dragon and Community Dragon
- Splash art: Data Dragon `champion/splash/{id}_0.jpg`, with a dark fallback when offline
- Builds and Fun Builds: arammayhem.com and the existing OP.GG / U.GG loaders
- Lobby records: local League client match history and ranked stats only
