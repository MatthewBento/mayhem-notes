const { before, test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { rolldown } = require("rolldown");

let PlayersView, HistoryView, BuildCard, Companion, canScoutPlayers, isInMatchScout;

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

// Compile the actual desktop JSX in memory without starting Electron or a dev server.
before(async () => {
  const app = await bundleJsx(
    "src/renderer/desktop-app/App.jsx",
    "PlayersView, HistoryView, BuildCard, canScoutPlayers, isInMatchScout",
  );
  ({ PlayersView, HistoryView, BuildCard, canScoutPlayers, isInMatchScout } = app);
  ({ default: Companion } = await bundleJsx("src/renderer/desktop-app/Companion.jsx"));
});

function render(view, props) {
  return renderToStaticMarkup(createElement(view, props));
}

test("live players show one team pair, one record per player and clear streaks", () => {
  const { attachLobbyScout } = require("../src/shared/lobbyScout");
  const blue = ["Darius", "Akshan"].map(championName => ({ championName, team: "blue", puuid: championName }));
  const red = [{ team: "red", championName: "Lux", puuid: "Lux", you: true }];
  const games = Array.from({ length: 4 }, (_, i) => ({ gameId: i + 1, teamId: 100, win: false }));
  const roster = attachLobbyScout({ blue, red, inGame: true }, { Darius: games, Akshan: games, Lux: games });
  const html = render(PlayersView, { roster });
  assert.match(html, /Likely duos.*Darius \+ Akshan.*4 games together/);
  assert.match(html, /Your Team.*Enemy Team/);
  assert.equal(html.match(/0W–4L/g).length, 3);
  assert.match(html, /form-streak loss-streak.*4-game loss streak/);
  assert.match(html, /scout-row-compact/);
  assert.doesNotMatch(html, /form-micro|shared games with|Match notes|companion-panel/);
  assert.ok(canScoutPlayers(roster));
  assert.ok(isInMatchScout(roster));
});

test("live game source hides match notes and bench after champ select", () => {
  const source = [
    "src/renderer/desktop-app/App.jsx",
    "src/renderer/desktop-app/styles.css",
  ]
    .map((file) => require("fs").readFileSync(require("path").join(__dirname, "..", file), "utf8"))
    .join("\n");
  assert.doesNotMatch(source, /Match notes|Companion/);
  assert.match(source, /duo-callout-bar/);
  assert.match(source, /!roster\.champSelect/);
});

test("live advice groups populated categories and hides inactive offer details", () => {
  const state = {
    coach: { metrics: { patch: "16.24" }, team: ["Need frontline"], shop: ["Buy boots"], reroll: true },
    notes: [{ name: "Example", base: "B", grade: "A", context: "Pairs well" }],
  };
  const hidden = render(Companion, { state, mode: "live" });
  assert.doesNotMatch(hidden, /<details[^>]* open/);
  assert.match(render(Companion, { state, mode: "live", expanded: true }), /<details[^>]* open/);
  assert.match(hidden, /<dt>Team<\/dt>.*Need frontline.*<dt>Shop<\/dt>.*Buy boots/);
  assert.doesNotMatch(hidden, /Quests|Augments|Example|reroll/);
  state.visible = true;
  assert.match(render(Companion, { state, mode: "live" }), /Augments.*Example.*B → A.*Pairs well.*reroll/);
  assert.equal(render(Companion, { state, mode: "history" }), "");
});

test("history separates performance, picks and review while keeping zero damage", () => {
  const match = {
    id: "one", championName: "Jinx", win: false, damage: 0, kills: 2, deaths: 3, assists: 4,
    augments: [{ name: "Example" }], items: [{ name: "Boots" }],
    review: [{ grade: "B", name: "Example", alternative: "Other", reason: "Timing" }],
  };
  const coach = { rates: [{ label: "Jinx", wins: 2, games: 3 }] };
  const html = render(HistoryView, { matches: [match], coach });
  assert.match(html, /<strong>67%<\/strong>.*2W · 1L/);
  assert.match(html, /Loss.*KDA <strong>2\/3\/4.*Damage <strong>0/);
  assert.match(html, /<li>Example<\/li>.*>B<.*Passed on Other.*Timing/);
  assert.match(html, /aria-label="Boots"/);
  const sparse = render(HistoryView, { matches: [{ id: "two", championName: "Lux" }] });
  assert.match(sparse, /Finished.*KDA <strong>—/);
  assert.doesNotMatch(sparse, /Damage|history-augments|history-items|history-reviews|personal-rates/);
});

test("component order preserves purchase sequence and omits an empty disclosure", () => {
  const build = { title: "Example", items: [{ name: "Boots" }], plan: {} };
  assert.doesNotMatch(render(BuildCard, { build }), /View component order/);
  build.plan.steps = ["Sword ×2", "Boots → Upgrade"];
  assert.match(render(BuildCard, { build }), /<ol>.*>Start<.*Sword ×2.*>1<.*Boots → Upgrade.*<\/ol>/);
});
