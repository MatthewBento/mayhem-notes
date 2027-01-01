const { before, test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { rolldown } = require("rolldown");
const {
  analyzeTeamComp,
  suggestGapFillers,
  classifyChampion,
  allyTeamPlayers,
} = require("../src/shared/teamComp");

let TeamCompSummary, ChampSelectTeamComp, PlayersView;

async function bundleDesktopViews() {
  const bundle = await rolldown({
    input: "src/renderer/desktop-app/App.jsx",
    platform: "node",
    external: [/^react($|\/)/, "lucide-react"],
    plugins: [{
      name: "expose-team-comp-views",
      transform(code, id) {
        if (id.endsWith("App.jsx")) {
          return code + "\nexport { TeamCompSummary, ChampSelectTeamComp, PlayersView };";
        }
      },
    }],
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
  const views = await bundleDesktopViews();
  TeamCompSummary = views.TeamCompSummary;
  ChampSelectTeamComp = views.ChampSelectTeamComp;
  PlayersView = views.PlayersView;
});

test("analyzeTeamComp computes balanced damage split, frontline, CC and healing", () => {
  const players = [
    { championId: "Jinx", championName: "Jinx" },
    { championId: "Ahri", championName: "Ahri" },
    { championId: "Amumu", championName: "Amumu" },
    { championId: "Caitlyn", championName: "Caitlyn" },
    { championId: "Soraka", championName: "Soraka" },
  ];
  const comp = analyzeTeamComp(players);
  assert.equal(comp.knownCount, 5);
  assert.equal(comp.adPct + comp.apPct, 100);
  assert.ok(comp.adPct >= 30 && comp.adPct <= 60, `expected mixed AD%, got ${comp.adPct}`);
  assert.ok(comp.frontline.includes("Amumu"));
  assert.ok(comp.hardCc.includes("Amumu"));
  assert.ok(comp.healing.includes("Soraka"));
  assert.equal(comp.needs.frontline, false);
  assert.equal(comp.needs.ad, false);
  assert.equal(comp.needs.ap, false);
  assert.ok(comp.callouts.some((c) => c.id === "balanced"));
});

test("analyzeTeamComp flags heavy AP and no frontline on an all-mage team", () => {
  const players = [
    { championId: "Lux", championName: "Lux" },
    { championId: "Ahri", championName: "Ahri" },
    { championId: "Brand", championName: "Brand" },
    { championId: "Velkoz", championName: "Vel'Koz" },
    { championId: "Xerath", championName: "Xerath" },
  ];
  const comp = analyzeTeamComp(players);
  assert.equal(comp.knownCount, 5);
  assert.equal(comp.apPct, 100);
  assert.equal(comp.adPct, 0);
  assert.equal(comp.frontline.length, 0);
  assert.equal(comp.needs.ad, true);
  assert.equal(comp.needs.frontline, true);
  assert.ok(comp.callouts.some((c) => c.id === "heavy-ap"));
  assert.ok(comp.callouts.some((c) => c.id === "no-frontline"));
  assert.ok(!comp.callouts.some((c) => c.id === "balanced"));
});

test("analyzeTeamComp flags heavy AD when 4+ champions are physical", () => {
  const players = [
    { championId: "Jinx", championName: "Jinx" },
    { championId: "Caitlyn", championName: "Caitlyn" },
    { championId: "Zed", championName: "Zed" },
    { championId: "LeeSin", championName: "Lee Sin" },
    { championId: "Sion", championName: "Sion" },
  ];
  const comp = analyzeTeamComp(players);
  assert.equal(comp.knownCount, 5);
  assert.ok(comp.adPct >= 75, `expected heavy AD, got ${comp.adPct}`);
  assert.equal(comp.needs.ap, true);
  assert.equal(comp.needs.frontline, false);
  assert.ok(comp.callouts.some((c) => c.id === "heavy-ad"));
});

test("analyzeTeamComp skips callouts when fewer than 3 champions are known", () => {
  const comp = analyzeTeamComp([
    { championId: "Lux", championName: "Lux" },
    { championId: "", championName: "" },
    { championId: "Ahri", championName: "Ahri" },
  ]);
  assert.equal(comp.knownCount, 2);
  assert.equal(comp.totalCount, 3);
  assert.equal(comp.callouts.length, 0);
  assert.equal(comp.needs.frontline, false);
});

test("classifyChampion resolves aliased and spaced names like Lee Sin and Vel'Koz", () => {
  const lee = classifyChampion({ championName: "Lee Sin" });
  const vel = classifyChampion({ championName: "Vel'Koz" });
  const wukong = classifyChampion({ championName: "Wukong" });
  assert.ok(lee && lee.damageKind === "ad");
  assert.ok(vel && vel.damageKind === "ap");
  assert.ok(wukong && wukong.damageKind === "ad");
});

test("suggestGapFillers prioritizes choices and multi-gap fillers while skipping current team", () => {
  const team = [
    { championId: "Lux", championName: "Lux" },
    { championId: "Ahri", championName: "Ahri" },
    { championId: "Brand", championName: "Brand" },
    { championId: "Velkoz", championName: "Vel'Koz" },
  ];
  const comp = analyzeTeamComp(team);
  const suggestions = suggestGapFillers(comp, {
    teamPlayers: team,
    offerChampions: [
      { championId: "Sion", name: "Sion" },
      { championId: "Xerath", name: "Xerath" },
    ],
    benchOptions: [
      { championId: "Jinx", championName: "Jinx", current: false },
      { championId: "Lux", championName: "Lux", current: true },
      { championId: "Amumu", championName: "Amumu", current: false },
    ],
  });
  assert.ok(suggestions.length >= 2);
  assert.equal(suggestions[0].name, "Sion");
  assert.equal(suggestions[0].source, "choice");
  assert.ok(suggestions[0].fills.includes("Frontline"));
  assert.ok(!suggestions.some((s) => s.name === "Lux"));
  assert.ok(!suggestions.some((s) => s.name === "Xerath"));
});

test("allyTeamPlayers picks the side containing you", () => {
  const roster = {
    blue: [{ championId: "Ahri", team: "blue", you: false }],
    red: [{ championId: "Jinx", team: "red", you: true }],
  };
  const allies = allyTeamPlayers(roster);
  assert.equal(allies.length, 1);
  assert.equal(allies[0].championId, "Jinx");
});

test("ChampSelectTeamComp renders damage split, callouts, and gap-filling choices/bench", () => {
  const roster = {
    champSelect: true,
    blue: [
      { championId: "Lux", championName: "Lux", team: "blue", you: true },
      { championId: "Ahri", championName: "Ahri", team: "blue" },
      { championId: "Brand", championName: "Brand", team: "blue" },
      { championId: "Velkoz", championName: "Vel'Koz", team: "blue" },
    ],
    red: [],
  };
  const html = renderToStaticMarkup(
    createElement(ChampSelectTeamComp, {
      roster,
      offer: { champions: [{ championId: "Sion", name: "Sion" }] },
      benchOptions: [{ championId: "Jinx", championName: "Jinx", current: false }],
    }),
  );
  assert.match(html, /Team composition/);
  assert.match(html, /AD 0%/);
  assert.match(html, /AP 100%/);
  assert.match(html, /Heavy AP/);
  assert.match(html, /No frontline/);
  assert.match(html, /Fill gaps/);
  assert.match(html, /Sion/);
  assert.match(html, /Choice/);
  assert.match(html, /Jinx/);
  assert.match(html, /Bench/);
});

test("ChampSelectTeamComp stays hidden outside champ select or with no known picks", () => {
  const notChampSelect = renderToStaticMarkup(
    createElement(ChampSelectTeamComp, {
      roster: { inGame: true, blue: [{ championId: "Lux", championName: "Lux", team: "blue", you: true }] },
    }),
  );
  assert.equal(notChampSelect, "");

  const emptyPicks = renderToStaticMarkup(
    createElement(ChampSelectTeamComp, {
      roster: { champSelect: true, blue: [{ championId: "", championName: "", team: "blue", you: true }] },
    }),
  );
  assert.equal(emptyPicks, "");
});

test("PlayersView renders TeamCompSummary strips for both Your team and Enemy team", () => {
  const roster = {
    inGame: true,
    blue: [
      { championId: "Jinx", championName: "Jinx", team: "blue", you: true, puuid: "p1", riotId: "You#NA1" },
      { championId: "Amumu", championName: "Amumu", team: "blue", puuid: "p2", riotId: "A#NA1" },
      { championId: "Ahri", championName: "Ahri", team: "blue", puuid: "p3", riotId: "B#NA1" },
    ],
    red: [
      { championId: "Lux", championName: "Lux", team: "red", puuid: "p4", riotId: "C#NA1" },
      { championId: "Brand", championName: "Brand", team: "red", puuid: "p5", riotId: "D#NA1" },
      { championId: "Xerath", championName: "Xerath", team: "red", puuid: "p6", riotId: "E#NA1" },
    ],
    scout: { duos: [] },
  };
  const html = renderToStaticMarkup(createElement(PlayersView, { roster }));
  const strips = html.match(/team-comp-strip/g) || [];
  assert.equal(strips.length, 2, "expected a composition strip for each team");
  assert.match(html, /Balanced comp/);
  assert.match(html, /Heavy AP/);
  assert.match(html, /No frontline/);
});

test("suggestGapFillers suppresses AD swap that replaces your own AD without improving damage split", () => {
  const team = [
    { championId: "Jinx", championName: "Jinx", you: true },
    { championId: "Lux", championName: "Lux" },
    { championId: "Ahri", championName: "Ahri" },
    { championId: "Brand", championName: "Brand" },
    { championId: "Velkoz", championName: "Vel'Koz" },
  ];
  const comp = analyzeTeamComp(team);
  assert.equal(comp.apPct, 80);
  assert.equal(comp.needs.ad, true);
  assert.equal(comp.needs.frontline, true);

  const suggestions = suggestGapFillers(comp, {
    teamPlayers: team,
    benchOptions: [
      { championId: "Caitlyn", championName: "Caitlyn", current: false },
      { championId: "Sion", championName: "Sion", current: false },
    ],
  });
  // Caitlyn replaces Jinx and leaves the team at 80% AP with no frontline -> suppressed
  assert.ok(!suggestions.some((s) => s.name === "Caitlyn"));
  // Sion replaces Jinx and adds frontline without worsening AP -> allowed for Frontline only
  const sion = suggestions.find((s) => s.name === "Sion");
  assert.ok(sion);
  assert.deepEqual(sion.fills, ["Frontline"]);
});

test("suggestGapFillers suppresses AP swap that drops the team's only frontline", () => {
  const team = [
    { championId: "Amumu", championName: "Amumu", you: true },
    { championId: "Jinx", championName: "Jinx" },
    { championId: "Caitlyn", championName: "Caitlyn" },
    { championId: "Zed", championName: "Zed" },
    { championId: "LeeSin", championName: "Lee Sin" },
  ];
  const comp = analyzeTeamComp(team);
  assert.equal(comp.adPct, 80);
  assert.equal(comp.needs.ap, true);
  assert.equal(comp.needs.frontline, false);

  const suggestions = suggestGapFillers(comp, {
    teamPlayers: team,
    benchOptions: [
      { championId: "Lux", championName: "Lux", current: false },
    ],
  });
  // Replacing Amumu with Lux keeps 80% AD AND removes the only frontline -> suppressed
  assert.equal(suggestions.length, 0);
});

test("suggestGapFillers rejects frontline swaps that worsen an existing damage imbalance", () => {
  const mages = ["Lux", "Ahri", "Brand", "Velkoz"].map((championId) => ({ championId }));
  const apTeam = [{ championId: "Jinx", you: true }, ...mages];
  const apComp = analyzeTeamComp(apTeam);
  assert.equal(apComp.apPct, 80);
  const apSuggestions = suggestGapFillers(apComp, {
    teamPlayers: apTeam,
    offerChampions: [{ championId: "Amumu" }],
    benchOptions: [{ championId: "Sion" }],
  });
  assert.ok(!apSuggestions.some((s) => s.championId === "Amumu"));
  assert.deepEqual(apSuggestions.map((s) => [s.championId, s.fills]), [["Sion", ["Frontline"]]]);

  const adTeam = [{ championId: "Lux", you: true }, ...["Jinx", "Caitlyn", "Zed", "LeeSin"].map((championId) => ({ championId }))];
  const adComp = analyzeTeamComp(adTeam);
  assert.equal(adComp.adPct, 80);
  const adSuggestions = suggestGapFillers(adComp, {
    teamPlayers: adTeam,
    benchOptions: [{ championId: "Sion" }, { championId: "Amumu" }],
  });
  assert.deepEqual(adSuggestions.map((s) => s.championId), ["Amumu"]);
});

test("classifyChampion resolves numeric roster IDs and replaces the Picking placeholder", () => {
  for (const entry of [
    { championNumericId: 222 },
    { championId: 222 },
    { numericId: 222 },
    { championId: "", championName: "Picking", championNumericId: 222 },
    { championNumericId: 222, name: "Picking" },
  ]) {
    const champion = classifyChampion(entry);
    assert.ok(champion, JSON.stringify(entry));
    assert.equal(champion.championId, "Jinx");
    assert.equal(champion.name, "Jinx");
    assert.equal(champion.damageKind, "ad");
  }
  const comp = analyzeTeamComp([
    { championId: "", championName: "Picking", championNumericId: 222 },
    { championId: "", championName: "Picking", championNumericId: 32 },
  ]);
  assert.equal(comp.knownCount, 2);
  assert.deepEqual(comp.frontline, ["Amumu"]);
  assert.equal(classifyChampion({ championId: "", championName: "Not picked", championNumericId: 0 }), null);
});

test("suggestGapFillers rejects swaps that remove the team's only hard CC", () => {
  const team = ["Ashe", "Ezreal", "Draven", "Graves", "Akshan"].map((championId, index) => ({
    championId,
    you: index === 0,
  }));
  const comp = analyzeTeamComp(team);
  assert.deepEqual(comp.hardCc, ["Ashe"]);
  assert.equal(comp.adPct, 100);
  const candidates = {
    teamPlayers: team,
    offerChampions: [{ championId: "Katarina" }],
    benchOptions: [{ championId: "Ahri" }],
  };
  assert.deepEqual(suggestGapFillers(comp, candidates).map((s) => s.championId), ["Ahri"]);

  const secondCc = team.map((player, index) => index === 1 ? { championId: "Sion" } : player);
  const withSecond = analyzeTeamComp(secondCc);
  assert.equal(withSecond.hardCc.length, 2);
  assert.ok(suggestGapFillers(withSecond, { ...candidates, teamPlayers: secondCc })
    .some((s) => s.championId === "Katarina"));
});

test("roster and team composition distinguish hover intents from confirmed picks", () => {
  const { interpretChampSelectRoster } = require("../src/shared/roster");
  const shop = require("../bundled/shop.json").championIds;
  const names = ["Jinx", "Ahri", "Lux", "Brand", "Amumu"];
  const champByNumeric = Object.fromEntries(names.map((name) => [
    shop[name], { championId: name, name, numericId: shop[name] },
  ]));
  const session = {
    localPlayerCellId: 0,
    myTeam: names.map((name, cellId) => ({ cellId, championId: 0, championPickIntent: shop[name] })),
    theirTeam: [{ cellId: 5, championId: 0, championPickIntent: shop.Lux }],
  };
  const render = (roster) => renderToStaticMarkup(createElement(ChampSelectTeamComp, { roster }));
  const text = (html) => html.replace(/<[^>]+>/g, "");

  const hoverRoster = interpretChampSelectRoster(session, { champByNumeric });
  assert.ok(hoverRoster.blue.every((player) => player.championHovering));
  assert.equal(hoverRoster.red[0].championHovering, true);
  const hoverComp = analyzeTeamComp(hoverRoster.blue);
  assert.equal(hoverComp.knownCount, 5);
  assert.equal(hoverComp.pickedCount, 0);
  assert.deepEqual(hoverComp.hoveringChampions.map((c) => c.name), names);
  const hoverHtml = render(hoverRoster);
  assert.match(text(hoverHtml), /0\/5 picked · 5 hovering/);
  assert.doesNotMatch(text(hoverHtml), /5\/5 picked/);
  assert.equal((hoverHtml.match(/class="team-comp-hovering-champ"/g) || []).length, 5);

  const hoverPlayers = renderToStaticMarkup(createElement(PlayersView, { roster: hoverRoster }));
  assert.equal((hoverPlayers.match(/class="scout-hovering-chip"/g) || []).length, 6);
  assert.match(text(hoverPlayers), /0\/5 picked · 5 hovering/);

  const mixed = {
    ...session,
    myTeam: [
      { cellId: 0, championId: shop.Jinx, championPickIntent: shop.Jinx },
      { cellId: 1, championId: shop.Ahri, championPickIntent: 0 },
      { cellId: 2, championId: 0, championPickIntent: shop.Lux },
      { cellId: 3, championId: 0, championPickIntent: 0 },
    ],
    theirTeam: [],
  };
  const mixedRoster = interpretChampSelectRoster(mixed, { champByNumeric });
  assert.deepEqual(mixedRoster.blue.map((p) => p.championHovering), [false, false, true, false]);
  const mixedComp = analyzeTeamComp(mixedRoster.blue);
  assert.equal(mixedComp.pickedCount, 2);
  assert.deepEqual(mixedComp.hoveringChampions.map((c) => c.name), ["Lux"]);
  assert.match(text(render(mixedRoster)), /2\/4 picked · 1 hovering/);

  const picked = {
    ...session,
    myTeam: session.myTeam.map((p) => ({ ...p, championId: p.championPickIntent })),
    theirTeam: [],
  };
  const pickedRoster = interpretChampSelectRoster(picked, { champByNumeric });
  const pickedHtml = render(pickedRoster);
  assert.match(text(pickedHtml), /5\/5 picked/);
  assert.doesNotMatch(pickedHtml, /team-comp-hovering/);
});
