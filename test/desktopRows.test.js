const { before, test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { rolldown } = require("rolldown");

let App, BuildsView, SettingsView, filterMatches;
let LiveStart, Appearance, PlayersView, HistoryView, HistoryScoreboard, HistoryMatch, BuildCard, BenchStrip, ChampionOffer, canScoutPlayers;

async function bundleJsx(input, extraExport) {
  const bundle = await rolldown({
    input,
    platform: "node",
    external: [/^react($|\/)/, "lucide-react"],
    plugins: extraExport
      ? [{
          name: "expose-desktop-views",
          transform(code, id) {
            if (id.endsWith("App.jsx")) return code + `\nexport { ${extraExport} };`;
          },
        }]
      : [],
  });
  try {
    const { output } = await bundle.generate({ format: "cjs", exports: "named" });
    const mod = { exports: {} };
    new Function("module", "exports", "require", output[0].code)(mod, mod.exports, require);
    return mod.exports;
  } finally {
    await bundle.close();
  }
}

before(async () => {
  const app = await bundleJsx(
    "src/renderer/desktop-app/App.jsx",
    "BuildsView, SettingsView, filterMatches, LiveStart, Appearance, PlayersView, HistoryView, HistoryScoreboard, HistoryMatch, BuildCard, BenchStrip, ChampionOffer, canScoutPlayers",
  );
  ({
    default: App,
    BuildsView,
    SettingsView,
    filterMatches,
    LiveStart,
    Appearance,
    PlayersView,
    HistoryView,
    HistoryScoreboard,
    HistoryMatch,
    BuildCard,
    BenchStrip,
    ChampionOffer,
    canScoutPlayers,
  } = app);
});

function render(view, props) {
  return renderToStaticMarkup(createElement(view, props));
}

function scoutRowStructureFingerprint(inner) {
  const slots = ["scout-record-line", "scout-badge-line", "scout-form-recent", "scout-form-streak", "scout-form-kda"];
  const slotKey = slots.map((slot) => (inner.includes(slot) ? "1" : "0")).join("");
  const rankLines = (inner.match(/class="compact-rank /g) || []).length;
  return `${slotKey}:${rankLines}`;
}

function scoutRowFingerprints(html) {
  return [...html.matchAll(/<article class="[^"]*scout-row[^"]*"[^>]*>([\s\S]*?)<\/article>/g)].map(
    ([, inner]) => scoutRowStructureFingerprint(inner),
  );
}

test("sparse players show one compact rank without empty stat markers or partial Riot IDs", () => {
  const roster = {
    inGame: true,
    blue: [{ team: "blue", championName: "Mel", riotId: "#", scout: { status: "pending" } }],
    red: [{ team: "red", championName: "Lux", hidden: true, riotId: "Private#NA1" }],
  };
  const html = render(PlayersView, { roster });
  assert.match(html, /Mel.*Unknown.*Loading/);
  assert.match(html, /Lux.*Hidden.*Streamer Mode/);
  assert.doesNotMatch(html, /Private|>#<|scout-placeholder/);
  assert.doesNotMatch(html, /scout-rank-line|scout-rank-q/);
  assert.match(html, /title="Rank unavailable"/);
  assert.match(html, /title="Hidden"/);
  assert.deepEqual(scoutRowFingerprints(html), ["11111:1", "11111:1"]);
});

test("player signals appear inline with the champion", () => {
  const scout = { shared: ["Played together", "Faced before"], lastGame: { label: "Last: Lux" } };
  const html = render(PlayersView, { roster: {
    inGame: true,
    blue: [{ team: "blue", championName: "Mel", scout }],
    red: [],
  } });
  assert.match(html, /scout-champ-line.*scout-badge-line.*Last: Lux.*Played together.*Faced before.*scout-cell-rank/);
});

test("ally and enemy player rows share the same fixed slot layout regardless of badges", () => {
  const { attachLobbyScout } = require("../src/shared/lobbyScout");
  const { parseNormalizedHistory } = require("../src/shared/matchHistory");
  const highKdaGames = parseNormalizedHistory(
    Array.from({ length: 10 }, (_, i) => ({
      win: true,
      kills: 12,
      deaths: 1,
      assists: 8,
      championName: "Seraphine",
      queueId: 2400,
      gameMode: "KIWI",
    })),
  );
  const blue = [
    { championName: "Seraphine", team: "blue", puuid: "ally", riotId: "Ally#NA1" },
    { championName: "Darius", team: "blue", puuid: "duo", riotId: "Duo#NA1" },
  ];
  const red = [{ championName: "Lux", team: "red", puuid: "Lux", you: true, riotId: "You#NA1" }];
  const allyScout = attachLobbyScout({ blue, red, inGame: true }, { ally: highKdaGames, duo: highKdaGames, Lux: highKdaGames });
  const fingerprints = scoutRowFingerprints(render(PlayersView, { roster: allyScout }));
  assert.ok(fingerprints.length >= 2);
  const uniform = "11111:1";
  for (const fingerprint of fingerprints) assert.equal(fingerprint, uniform);
  assert.match(render(PlayersView, { roster: allyScout }), /high-kda|High KDA/);
  assert.match(render(PlayersView, { roster: allyScout }), /scout-form-streak.*scout-form-kda/);
});

test("live players show a likely duo under the correct team and keep streaks on rows", () => {
  const { attachLobbyScout } = require("../src/shared/lobbyScout");
  const blue = ["Darius", "Akshan"].map((championName) => ({ championName, team: "blue", puuid: championName }));
  const red = [{ team: "red", championName: "Lux", puuid: "Lux", you: true }];
  const games = Array.from({ length: 4 }, (_, i) => ({ gameId: i + 1, teamId: 100, win: false }));
  const roster = attachLobbyScout({ blue, red, inGame: true }, { Darius: games, Akshan: games, Lux: games });
  const html = render(PlayersView, { roster });
  assert.match(html, /Enemy Team[\s\S]*duo-group-chip[\s\S]*Likely Duo: Darius[^"]*Akshan[\s\S]*4g/);
  assert.match(html, /Your Team.*Enemy Team/);
  assert.match(html, /scout-grid-head/);
  assert.doesNotMatch(html, /has-duo|Likely 5-Stack/);
  assert.match(html, /form-streak loss-streak[^<]*4-game loss streak/);
  assert.doesNotMatch(html, /form-micro|shared games with|Match notes|Recent form is summarized/);
  assert.ok(canScoutPlayers(roster));
});

test("only ten distinct repeat pairs on the same five-player team suggest a five-stack", () => {
  const { attachLobbyScout } = require("../src/shared/lobbyScout");
  const red = ["Yuumi", "Yunara", "Zaahen", "Zilean", "KhaZix"].map((championName) => ({
    championName, team: "red", puuid: championName,
  }));
  const games = [1, 2, 3].map((gameId) => ({ gameId, teamId: 100, win: true }));
  const roster = attachLobbyScout(
    { blue: [{ team: "blue", you: true, puuid: "me" }], red, inGame: true },
    Object.fromEntries(red.map(({ puuid }) => [puuid, games])),
  );
  const html = render(PlayersView, { roster });
  assert.match(html, /Enemy Team[\s\S]*duo-group-chip[\s\S]*Likely 5-Stack/);
  for (const [row] of html.matchAll(/<article.*?<\/article>/g)) {
    assert.doesNotMatch(row, /duo-pair-mark|Duo:/);
  }

  const pairs = roster.scout.duos;
  const missing = pairs.pop();
  const other = pairs[0];
  pairs.push(
    { ...other, firstPuuid: other.secondPuuid, secondPuuid: other.firstPuuid },
    { ...missing, side: "blue" },
    { ...missing, firstPuuid: "me" },
    { ...missing, games: 2 },
  );
  const partial = render(PlayersView, { roster });
  assert.match(partial, /Enemy Team[\s\S]*Possible 4-Stack/);
  assert.doesNotMatch(partial, /Likely 5-Stack/);
});

test("team summaries separate groups and keep overlapping links as pair evidence", () => {
  const blue = ["Lux", "Garen", "Ashe", "Kindred", "Vex"].map((championName) => ({
    team: "blue", championName, puuid: championName,
  }));
  function summary(links) {
    const duos = links.map(([a, b, games = 3]) => ({
      side: "blue", games, first: blue[a].championName, second: blue[b].championName,
      firstPuuid: blue[a].puuid, secondPuuid: blue[b].puuid,
    }));
    const html = render(PlayersView, { roster: { blue, red: [], inGame: true, scout: { duos } } });
    return [...html.matchAll(/class="duo-group-chip"[^>]*title="([^"]+)"/g)].map(m => m[1]).join(" | ");
  }
  const trio = [[0, 1], [0, 2], [1, 2]];
  const split = summary([...trio, [3, 4, 6]]);
  assert.match(split, /Likely Trio: Lux \+ Garen \+ Ashe.*Likely Duo: Kindred \+ Vex/);
  assert.match(summary([...trio, [0, 3], [1, 3], [2, 3]]), /Likely 4-Stack: Lux \+ Garen \+ Ashe \+ Kindred/);
  assert.match(summary([[0, 1], [1, 2, 7]]), /Possible Duo: Garen \+ Ashe · 7 games together/);
  assert.equal(summary([[0, 1], [3, 4]]).match(/Likely Duo/g).length, 2);
  assert.match(summary([[0, 1], [1, 2, 9], [2, 3]]), /Possible Duo: Lux \+ Garen.*Possible Duo: Ashe \+ Kindred/);
});

test("live players show last-game rematch tags without breaking compact rows", () => {
  const { buildLastGameLookup } = require("../src/shared/lastGameLobby");
  const { attachLobbyScout } = require("../src/shared/lobbyScout");
  const lookup = buildLastGameLookup(
    {
      gameId: 910,
      gameCreation: 1,
      gameDuration: 1600,
      participantIdentities: [
        { participantId: 1, player: { puuid: "me" } },
        { participantId: 2, player: { puuid: "Akshan" } },
      ],
      participants: [
        { participantId: 1, teamId: 100, championId: 122, championName: "Darius", stats: { win: true } },
        { participantId: 2, teamId: 100, championId: 800, championName: "Akshan", stats: { win: true } },
      ],
    },
    { localPuuid: "me" },
  );
  const roster = attachLobbyScout(
    {
      inGame: true,
      blue: [
        { championName: "Darius", team: "blue", puuid: "me", you: true },
        { championName: "Akshan", team: "blue", puuid: "Akshan" },
      ],
      red: [{ team: "red", championName: "Lux", puuid: "Lux" }],
    },
    {},
    { lastGameLookup: lookup, localPuuid: "me" },
  );
  const html = render(PlayersView, { roster });
  assert.match(html, /tone-last-game[^>]*>Last: Akshan · ally</);
  assert.match(html, /scout-row/);
});

test("bench strip shows public win rates and personal records in ARAM champ select", () => {
  const { parseNormalizedHistory } = require("../src/shared/matchHistory");
  const { attachLobbyScout } = require("../src/shared/lobbyScout");
  const roster = attachLobbyScout(
    {
      champSelect: true,
      gameModeRaw: "KIWI",
      gameMode: "ARAM Mayhem",
      blue: [{ you: true, puuid: "you", championName: "Vel'Koz", championId: "Velkoz" }],
      red: [],
    },
    {
      you: {
        status: "ok",
        matches: parseNormalizedHistory([
          { win: true, championName: "Vel'Koz", championId: "Velkoz", queueId: 2400, gameMode: "KIWI" },
          { win: false, championName: "Vel'Koz", championId: "Velkoz", queueId: 2400, gameMode: "KIWI" },
        ]),
      },
    },
    { gameMode: "KIWI" },
  );
  const options = [
    {
      numericId: 161,
      championId: "Velkoz",
      championName: "Vel'Koz",
      current: true,
      winRateLabel: "50.45%",
      tierLabel: "C",
    },
    {
      numericId: 17,
      championId: "Teemo",
      championName: "Teemo",
      current: false,
      winRateLabel: "53.78%",
      tierLabel: "S+",
      best: true,
    },
  ];
  const html = render(BenchStrip, {
    roster,
    mode: { buildMode: "mayhem", isMayhem: true },
    options,
  });
  assert.match(html, /50\.45%/);
  assert.match(html, /bench-card-main/);
  assert.match(html, /You 1W-1L/);
  assert.match(html, /No recent games/);
  assert.doesNotMatch(html, /You 0W-0L/);

  const compact = render(BenchStrip, { roster, options, compact: true });
  for (const compactMode of [true, false]) {
    const interactive = render(BenchStrip, { roster, options, compact: compactMode, bench: { key: "bench", ids: [17] } });
    assert.equal(interactive.match(/<button/g)?.length, 1);
    assert.match(interactive, /aria-label="Swap to Teemo"/);
  }
  assert.doesNotMatch(compact, /<button/);
  assert.match(compact, /Bench \(1\)/);
  assert.match(compact, /bench-card current.*You 1W-1L.*50\.45%/);
  assert.match(compact, /Teemo.*53\.78%.*S\+/);
  assert.doesNotMatch(compact, /bench-strip-head|bench-you-record/);
});

test("champ select shows five allies with one composition summary and swap suggestions", () => {
  const red = ["Lux", "Ahri", "Brand", "Velkoz", "Annie"].map((championId, index) => ({
    championId, championName: championId, team: "red", you: index === 0,
  }));
  const html = render(PlayersView, {
    roster: { champSelect: true, blue: [], red },
    benchOptions: [{ championId: "Jinx", championName: "Jinx" }],
    offer: { champions: [{ championId: "Sion", name: "Sion" }] },
  });
  assert.equal(scoutRowFingerprints(html).length, 5);
  assert.equal((html.match(/Damage split:/g) || []).length, 1);
  assert.match(html, /Your Team.*5 players.*5\/5 picked.*Fill gaps/);
  assert.match(html, /Sion.*Choice/);
  assert.match(html, /Jinx.*Bench/);
  assert.doesNotMatch(html, /phase-badge|team-comp-card|team-comp-strip/);
});

test("Mayhem champion choice cards use equal-width grid and separate stat lines", () => {
  const { validateChampionOfferMarkup } = require("../src/shared/championOfferView");
  const base = (champions) => ({
    key: "k",
    champions: champions.map((row) => ({ ...row, numericId: row.numericId })),
  });
  for (const champions of [
    [
      { numericId: 86, championId: "Garen", name: "Garen", winRateLabel: "45.70%", tierLabel: "C" },
      { numericId: 99, championId: "Lux", name: "Lux", winRateLabel: "49.02%", tierLabel: "B" },
    ],
    [
      { numericId: 86, championId: "Garen", name: "Garen", winRateLabel: "45.70%", tierLabel: "C" },
      { numericId: 99, championId: "Lux", name: "Lux", winRateLabel: "49.02%", tierLabel: "B" },
      { numericId: 157, championId: "Yasuo", name: "Yasuo", winRateLabel: "47.10%", tierLabel: "B", best: true },
    ],
  ]) {
    const html = render(ChampionOffer, { offer: base(champions) });
    const check = validateChampionOfferMarkup(html);
    assert.equal(check.ok, true, check.issues.join(", "));
    assert.match(html, /mayhem-offer-grid--/);
    assert.match(html, /mayhem-offer-status[^>]*>[^<]*lock in through League/);
    assert.match(html, /mayhem-offer-wr-value[^>]*>45\.7%</);
    assert.match(html, /mayhem-offer-wr-suffix[^>]*> WR</);
    assert.doesNotMatch(html, /Click to pick/i);
    assert.equal((html.match(/mayhem-offer-card/g) || []).length, champions.length);
    assert.doesNotMatch(html, /bench-card-main/);
  }
});

test("live game source hides match notes and bench after champ select", () => {
  const source = [
    "src/renderer/desktop-app/App.jsx",
    "src/renderer/desktop-app/styles.css",
  ]
    .map((file) => require("fs").readFileSync(require("path").join(__dirname, "..", file), "utf8"))
    .join("\n");
  assert.doesNotMatch(source, /Match notes|import Companion|<Companion/);
  assert.match(source, /duo-callout-bar/);
  const bench = source.match(/function BenchStrip[\s\S]*?\n}/)?.[0];
  assert.match(bench, /isAramChampSelect\(roster, mode\)/);
  assert.doesNotMatch(bench, /!roster\.champSelect/);
  assert.match(source, /scout-grid-head/);
});

test("history separates performance, picks and review while keeping zero damage", () => {
  const match = {
    id: "one", championName: "Jinx", win: false, damage: 0, kills: 2, deaths: 3, assists: 4,
    augments: [{ name: "Example" }], items: [{ name: "Boots" }],
    review: [{ grade: "B", name: "Example", alternative: "Other", reason: "Timing" }],
  };
  const html = render(HistoryView, { matches: [match] });
  assert.doesNotMatch(html, /Personal results|personal-rates|67%/);
  assert.match(html, /<details.*<summary.*<\/summary>.*Augment review/);
  assert.match(html, /Loss.*<span class="history-summary-kda" aria-label="KDA 2 \/ 3 \/ 4"><span>2<\/span><span class="history-kda-sep" aria-hidden="true">\/<\/span><span class="history-kda-deaths">3<\/span>.*Damage <strong>0.*aria-label="Boots"/);
  assert.match(html, /<li><span class="history-aug-icon[^"]*" title="Example".*?>B<.*Passed on Other.*Timing/);
  assert.match(html, /aria-label="Boots"/);
  const sparse = render(HistoryView, { matches: [{ id: "two", championName: "Lux" }] });
  assert.match(sparse, /Finished.*<span class="history-summary-kda" aria-label="KDA unavailable"><span aria-hidden="true">—<\/span><\/span>/);
  assert.doesNotMatch(sparse, /<details|Damage|history-augments|history-items|history-reviews|personal-rates/);
});

test("history expands a timed match into team scoreboards with partial scores", () => {
  const html = render(HistoryView, { matches: [{
    id: "match", championName: "Lux", win: true, duration: 905.8, endedAt: 1700000000000,
    scoreboard: [
      { championName: "Lux", side: "ally", you: true, kills: 0, deaths: 1, assists: 9 },
      { championName: "Braum", side: "ally" },
      { championName: "Jinx", side: "enemy", kills: 4, deaths: 0, assists: 2 },
    ],
  }] });
  assert.match(html, /<summary[\s\S]*15:05[\s\S]*Your team[\s\S]*Lux[\s\S]*You[\s\S]*0<\/span>.*1<\/span>.*9[\s\S]*Braum[\s\S]*—[\s\S]*Enemies[\s\S]*Jinx[\s\S]*4<\/span>.*0<\/span>.*2/);
});

test("history rows with a game id stay expandable even without a saved scoreboard", () => {
  const html = render(HistoryView, { matches: [{
    id: "match", gameId: "44001", championName: "Lux", win: true, duration: 905.8, endedAt: 1700000000000,
    kills: 2, deaths: 1, assists: 7,
  }] });
  assert.match(html, /<details class="history-card win">[\s\S]*15:05[\s\S]*<time[\s\S]*<div class="history-details">/);
});

test("history scoreboard rendering includes riot ids damage bars and item icons", () => {
  const detail = {
    ally: {
      win: true,
      players: [{
        championId: "Lux",
        championName: "Lux",
        riotId: "Player#NA1",
        you: true,
        kills: 0,
        deaths: 1,
        assists: 9,
        damage: 18000,
        damagePct: 100,
        items: [{ id: 3089 }],
        augments: [{ name: "Mystic Punch" }],
      }],
    },
    enemy: {
      win: false,
      players: [{
        championId: "Jinx",
        championName: "Jinx",
        riotId: "Foe#NA1",
        kills: 4,
        deaths: 0,
        assists: 2,
        damage: 9000,
        damagePct: 50,
        items: [{ id: 3031 }],
        augments: [],
      }],
    },
    maxDamage: 18000,
  };
  const html = render(HistoryScoreboard, { detail });
  assert.match(html, /Player#NA1/);
  assert.match(html, /Mystic Punch/);
  assert.match(html, /0<\/span>.*1<\/span>.*9/);
  assert.match(html, /18\.0k/);
  assert.match(html, /Victory/);
  assert.match(html, /Foe#NA1/);
  assert.match(html, /4<\/span>.*0<\/span>.*2/);
  assert.match(html, /history-damage-bar/);
});

test("component order preserves purchase sequence and omits an empty disclosure", () => {
  const build = { title: "Example", items: [{ name: "Boots" }], plan: {} };
  assert.doesNotMatch(render(BuildCard, { build }), /View component order/);
  build.plan.steps = ["Sword ×2", "Boots → Upgrade"];
  const legacy = render(BuildCard, { build });
  assert.match(legacy, /component-step-label">Start<.*Sword x2.*component-step-label">1<.*Boots.*Upgrade.*<\/ol>/);
  build.plan.stepItems = [
    [{ id: 1055, gameItemId: "1055", name: "Doran's Blade", count: 1 }, { id: 2003, gameItemId: "2003", name: "Health Potion", count: 2 }],
    [{ id: 1036, gameItemId: "1036", name: "Long Sword", count: 1 }, { id: 3153, gameItemId: "3153", name: "Blade of the Ruined King", count: 1 }],
  ];
  const html = render(BuildCard, { build });
  assert.match(html, /component-step-label">Start</);
  assert.match(html, /component-step-label">1</);
  // Icons come from the same Data Dragon source as the final build, with hover names.
  assert.match(html, /class="component-icon" title="Health Potion x2" role="img" aria-label="Health Potion x2"><img[^>]*\/item\/2003\.png/);
  assert.match(html, /class="component-qty" aria-hidden="true">x2</);
  assert.match(html, /title="Blade of the Ruined King" role="img" aria-label="Blade of the Ruined King"><img[^>]*\/item\/3153\.png/);
  assert.equal((html.match(/component-chevron/g) || []).length, 2);
  assert.doesNotMatch(html, /Doran's Blade →|→/);
});

test("fun build plans expose structured component steps with item ids", () => {
  const { attachPlans } = require("../src/main/funPlan");
  const { indexFunBuilds, indexItems, championMeta } = require("../src/shared/funBuilds");
  const copy = indexFunBuilds(require("../bundled/fun-builds.json"), {
    itemsByName: indexItems(require("../bundled/arammayhem/items.json")),
    champions: championMeta(require("../bundled/arammayhem/champions.json")),
  });
  attachPlans(copy);
  const planned = Object.values(copy.byId).filter((b) => b.plan);
  assert.ok(planned.length > 0);
  for (const build of planned) {
    assert.equal(build.plan.stepItems.length, build.plan.steps.length);
    for (const step of build.plan.stepItems) for (const item of step) {
      assert.ok(Number(item.id) > 0);
      assert.ok(item.name && !/×/.test(item.name));
      assert.ok(item.count >= 1);
    }
  }
});

test("Live header keeps one fixed height on Build guide and Players", () => {
  const css = require("node:fs").readFileSync("src/renderer/desktop-app/styles.css", "utf8");
  assert.match(css, /\.live-hero, \.select-lobby \.live-hero \{[^}]*height: 92px;[^}]*padding-block: 16px;/);
  assert.doesNotMatch(css, /\.select-lobby \.live-hero \{ min-height: 72px/);
});

test("Skins fullscreen dialog is centered and animates open and close", () => {
  const fs = require("node:fs");
  const css = fs.readFileSync("src/renderer/desktop-app/skins.css", "utf8");
  assert.match(css, /\.art-dialog \{[^}]*position: fixed;[^}]*top: 50%;[^}]*left: 50%;/);
  assert.match(css, /@starting-style/);
  assert.match(css, /\.art-dialog\.is-closing/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.art-dialog/);
  const jsx = fs.readFileSync("src/renderer/desktop-app/Skins.jsx", "utf8");
  assert.match(jsx, /onCancel=/);
  assert.match(jsx, /is-closing/);
});

test("idle Live screen explains connection state and offers both shortcuts", () => {
  const idle = render(LiveStart, { connected: false });
  assert.match(idle, /Open League/);
  assert.match(idle, /Browse builds/);
  assert.match(idle, /Match history/);
  assert.match(render(LiveStart, { connected: true }), /Ready for champ select/);
});

test("appearance exposes independent palette and system mode choices", () => {
  const html = render(Appearance);
  for (const name of ["Classic", "Rift", "System", "Light", "Dark"]) assert.ok(html.includes(name));
  assert.equal(html.match(/aria-pressed="true"/g).length, 2);
  assert.equal(html.match(/aria-pressed="false"/g).length, 3);
});

test("desktop navigation includes Friends and one current page", () => {
  const html = render(App);
  assert.deepEqual([...html.matchAll(/data-tab="(\w+)"/g)].map(hit => hit[1]),
    ["live", "friends", "leaderboards", "builds", "skins", "history", "settings"]);
  assert.equal(html.match(/aria-current="page"/g).length, 1);
  assert.match(html, /aria-current="page" data-tab="live"/);
  assert.match(html, /aria-expanded="true" aria-label="Collapse sidebar"/);
});

test("Friends separates incoming consent, outgoing status and revocation", async () => {
  const { default: Friends } = await bundleJsx("src/renderer/desktop-app/Friends.jsx");
  const state = { signedIn: true, username: "Example", rows: [] };
  const emptyHtml = render(Friends, { state });
  assert.match(emptyHtml, /Sharing is off/);
  assert.match(emptyHtml, /No friends or requests yet/);
  state.rows = [
    { id: "a", username: "Ava", incoming: true, status: "pending" },
    { id: "b", username: "Bob", incoming: true, status: "ongoing" },
    { id: "c", username: "Cal", incoming: false, status: "once", started: true, live: { inGame: true, champion: "Lux" } },
  ];
  const html = render(Friends, { state });
  assert.match(html, /Ava.*One game.*Allow ongoing.*Deny.*Block/);
  assert.match(html, /Stop all sharing.*Bob.*Revoke/);
  assert.match(html, /Cal.*This game.*In game.*Lux.*Remove/);
  assert.match(html, /<img[^>]*class="friend-champ-icon"[^>]*alt="Lux"[^>]*title="Lux"/);
});

test("recent picks omit missing champions and keep the latest three named entries", () => {
  const matches = ["", "Lux", "Sona", "Ahri", "Braum"].map((championName, id) => ({ id, championName }));
  const html = render(LiveStart, { matches });
  assert.match(html, /Find builds for recent picks.*Lux.*Sona.*Ahri/);
  assert.doesNotMatch(html, /Braum/);
  assert.doesNotMatch(render(LiveStart, { matches: [{}] }), /recent-picks/);
});

test("history searches combine with outcomes and exclude unknown results from win rate", () => {
  const matches = [
    { id: 1, championName: "Lux", funBuildName: "Moonlight", win: true },
    { id: 2, championName: "Lux", gameMode: "ARAM", win: false },
    { id: 3, championName: "Lux" },
  ];
  assert.deepEqual(filterMatches(matches, " moon ", "Wins"), [matches[0]]);
  assert.deepEqual(filterMatches(matches, "aram", "Losses"), [matches[1]]);
  assert.deepEqual(filterMatches(matches, "lux", "Losses"), [matches[1]]);
  assert.deepEqual(filterMatches(matches, "lux", "All"), matches);
  assert.match(render(HistoryView, { matches }), /50% wins/);
  assert.match(render(HistoryView, { matches: [] }), /No games saved yet.*Go to Live Game/);
});

test("scoreboards sum known damage and leave incomplete totals out", () => {
  const ally = { players: [{ damage: 0 }, { damage: 121 }] };
  const enemy = { players: [{ damage: 80 }, {}] };
  const html = render(HistoryScoreboard, { detail: { ally, enemy } });
  assert.match(html, /121 damage/);
  assert.doesNotMatch(html, /class="team-damage">80/);
});

test("build search distinguishes loading, no results and the selected build", () => {
  const funBuilds = {
    champions: [{ name: "Lux", buildIds: ["a"], buildCount: 1 }],
    augments: [], byId: { a: { id: "a", title: "Moonlight" } },
  };
  assert.match(render(BuildsView, {}), /role="status">Loading/);
  const empty = render(BuildsView, { funBuilds, query: "absent" });
  assert.match(empty, /No champions found.*Clear search/);
  assert.doesNotMatch(empty, /Moonlight/);
  assert.match(render(BuildsView, { funBuilds, query: "lux" }), /1 champion<.*aria-pressed="true".*Moonlight/);
});

test("every settings shortcut targets a focusable section", () => {
  const html = render(SettingsView, { settings: {} });
  const links = html.match(/<nav class="settings-index".*?<\/nav>/)[0];
  const labels = [...links.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(match => match[1]);
  assert.equal(labels.length, 7);
  for (const label of labels) {
    assert.ok(html.includes('id="' + label.toLowerCase().replace(" ", "-") + '" tabindex="-1"'), label);
  }
});

test("navigation and theme changes survive sidebar toggles and tab switches", async () => {
  const { Window } = require("happy-dom");
  const { act } = require("react");
  const { createRoot } = require("react-dom/client");
  const view = new Window({ settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });
  const globals = { window: view, document: view.document, IS_REACT_ACT_ENVIRONMENT: true };
  const prior = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(global, key)]);
  Object.assign(global, globals);
  const container = view.document.createElement("div");
  view.document.body.append(container);
  const root = createRoot(container);
  const click = async selector => act(async () => container.querySelector(selector).click());
  try {
    await act(async () => root.render(createElement(App)));
    {
      const toggle = container.querySelector(".sidebar-toggle");
      assert.equal(toggle.textContent, "");
      assert.equal(toggle.querySelectorAll("svg").length, 1);
      assert.equal(toggle.querySelector("svg").getAttribute("aria-hidden"), "true");
      assert.equal(toggle.getAttribute("aria-label"), "Collapse sidebar");
      assert.equal(toggle.getAttribute("title"), "Collapse sidebar");
      assert.equal(toggle.getAttribute("aria-expanded"), "true");
    }
    await click(".sidebar-toggle");
    assert.equal(view.document.documentElement.dataset.sidebar, "collapsed");
    {
      const toggle = container.querySelector(".sidebar-toggle");
      assert.equal(toggle.textContent, "");
      assert.equal(toggle.querySelectorAll("svg").length, 1);
      assert.equal(toggle.querySelector("svg").getAttribute("aria-hidden"), "true");
      assert.equal(toggle.getAttribute("aria-label"), "Expand sidebar");
      assert.equal(toggle.getAttribute("title"), "Expand sidebar");
      assert.equal(toggle.getAttribute("aria-expanded"), "false");
    }
    assert.equal(container.querySelector(".brand").getAttribute("aria-label"), "Mayhem Notes");
    for (const tab of ["builds", "history", "live", "settings"]) {
      await click('[data-tab="' + tab + '"]');
      assert.equal(container.querySelectorAll('[aria-current="page"]').length, 1);
      assert.equal(container.querySelector('[aria-current="page"]').dataset.tab, tab);
      assert.ok(container.querySelector("main.view-" + tab));
      if (tab !== "live") assert.ok(container.querySelector(".page-heading h1")?.textContent);
    }
    await click(".theme-options button:last-child");
    await click(".appearance .seg-btn:last-child");
    assert.equal(view.localStorage.getItem("mayhem.appearance"), "rift/dark");
    await click(".sidebar-toggle");
    await click('[data-tab="history"]');
    await click('[data-tab="settings"]');
    assert.equal(view.document.documentElement.dataset.sidebar, "expanded");
    {
      const toggle = container.querySelector(".sidebar-toggle");
      assert.equal(toggle.textContent, "");
      assert.equal(toggle.querySelectorAll("svg").length, 1);
      assert.equal(toggle.querySelector("svg").getAttribute("aria-hidden"), "true");
      assert.equal(toggle.getAttribute("aria-label"), "Collapse sidebar");
      assert.equal(toggle.getAttribute("title"), "Collapse sidebar");
      assert.equal(toggle.getAttribute("aria-expanded"), "true");
    }
    assert.equal(container.querySelector('.theme-options [aria-pressed="true"]').textContent, "Rift");
    assert.match(container.querySelector('.appearance .seg [aria-pressed="true"]').textContent, /Dark/);
  } finally {
    await act(async () => root.unmount());
    await view.happyDOM.close();
    for (const [key, descriptor] of prior) {
      if (descriptor) Object.defineProperty(global, key, descriptor);
      else delete global[key];
    }
  }
});
