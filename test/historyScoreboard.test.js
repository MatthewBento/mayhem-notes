const { before, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { rolldown } = require("rolldown");
const board = require("../src/shared/historyScoreboard");
const detailApi = require("../src/shared/historyGameDetail");
const { createHistoryGameService } = require("../src/main/historyGameService");

let HistoryScoreboard;

before(async () => {
  const bundle = await rolldown({
    input: "src/renderer/desktop-app/App.jsx",
    platform: "node",
    external: [/^react($|\/)/, "lucide-react"],
    plugins: [{
      name: "expose-history-scoreboard",
      transform(code, id) {
        if (id.endsWith("App.jsx")) return code + "\nexport { HistoryScoreboard };";
      },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: "cjs", exports: "named" });
    const mod = { exports: {} };
    new Function("module", "exports", "require", output[0].code)(mod, mod.exports, require);
    HistoryScoreboard = mod.exports.HistoryScoreboard;
  } finally {
    await bundle.close();
  }
});

const render = (detail) => renderToStaticMarkup(createElement(HistoryScoreboard, { detail }));
const textOf = (html) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

function sampleDetail() {
  return {
    maxDamage: 40000,
    ally: {
      win: false,
      players: [{
        championId: "Akshan", championName: "Akshan", riotId: "Bamto#7777", you: true,
        kills: 10, deaths: 12, assists: 11, damage: 17938,
        itemSlots: [{ id: 3153 }, null, { id: 3071 }, null, null, null, { id: 3364 }],
        augments: [{ augmentId: "1007", name: "1007" }, { augmentId: "1071", name: "1071" }, { augmentId: "999999", name: "999999" }],
        rank: { solo: "Gold II 40 LP", soloTier: "gold", flex: "Unranked", flexTier: "" },
      }],
    },
    enemy: {
      win: true,
      players: [{
        championId: "Sona", championName: "Sona", riotId: "QDSNN#NA1",
        kills: 9, deaths: 0, assists: 41, damage: 40000,
        items: [{ id: 3089 }],
        augments: [{ augmentId: "3116" }],
        rank: { solo: "Unranked", soloTier: "", flex: "Platinum IV 10 LP", flexTier: "platinum" },
      }],
    },
  };
}

test("numeric augment ids resolve to names and icons, never raw numbers", () => {
  const blunt = board.resolveAugment({ augmentId: "1007", name: "1007" });
  assert.equal(blunt.name, "Blunt Force");
  assert.match(blunt.icon, /^https:\/\/raw\.communitydragon\.org\/.+\.png$/);
  const html = render(sampleDetail());
  assert.match(html, /title="Blunt Force"/);
  assert.match(html, /title="Scopier Weapons"/);
  assert.match(html, /title="Take/);
  const augBlocks = [...html.matchAll(/<div class="history-board-augments"[\s\S]*?<\/div>/g)].map((m) => m[0]);
  assert.equal(augBlocks.length, 2);
  for (const block of augBlocks) assert.doesNotMatch(textOf(block), /\b\d{3,}\b/);
  assert.doesNotMatch(html, /history-aug-pill/);
  const unknown = board.resolveAugment({ augmentId: "999999", name: "999999" });
  assert.equal(unknown.name, "");
  assert.match(html, /history-aug-icon is-empty" title="Unknown augment"/);
});

test("item slots keep a fixed single row of six plus trinket with gaps preserved", () => {
  const slots = board.itemSlotsFor({ itemSlots: [{ id: 3153 }, null, { id: 3071 }, null, null, null, { id: 3364 }] });
  assert.equal(slots.length, 7);
  assert.equal(slots[1], null);
  assert.equal(slots[6].id, 3364);
  const html = render(sampleDetail());
  const groups = [...html.matchAll(/<div class="history-board-items"[\s\S]*?<\/div>/g)].map((m) => m[0]);
  for (const group of groups) {
    assert.equal((group.match(/history-item-slot/g) || []).length, 7);
    assert.equal((group.match(/is-trinket/g) || []).length, 1);
    assert.doesNotMatch(textOf(group), /\d/);
  }
  assert.match(html, /title="Blade of The Ruined King"/);
  assert.match(html, /title="Oracle Lens"/);
  const css = fs.readFileSync("src/renderer/desktop-app/styles.css", "utf8");
  const rule = css.match(/\.history-board-items \{[^}]*\}/)[0];
  assert.match(rule, /display: grid/);
  assert.match(rule, /repeat\(6, 22px\) 22px/);
  assert.doesNotMatch(rule, /flex-wrap: wrap/);
});

test("detail shaping keeps item slot positions and trinket slot", () => {
  const slots = detailApi.itemSlotsFromStats({ item0: 3153, item1: 0, item2: 3071, item6: 3364 });
  assert.deepEqual(slots.map((slot) => (slot ? slot.id : null)), [3153, null, 3071, null, null, null, 3364]);
  assert.deepEqual(detailApi.itemSlotsFromStats({}), []);
});

test("KDA is formatted with spaced separators, deaths marked, and a ratio line", () => {
  const html = render(sampleDetail());
  assert.match(html, /<span>10<\/span><span class="history-kda-sep">\/<\/span><span class="history-kda-deaths">12<\/span><span class="history-kda-sep">\/<\/span><span>11<\/span>/);
  assert.match(html, /history-kda-ratio low">1\.75 KDA/);
  assert.doesNotMatch(html, />10\/12\/11</);
  const perfect = board.kdaParts({ kills: 9, deaths: 0, assists: 41 });
  assert.equal(perfect.ratioLabel, "Perfect");
  assert.equal(perfect.tone, "good");
  assert.equal(board.kdaParts({ kills: 1 }), null);
});

test("damage scales to the game top damage and formats compactly", () => {
  assert.equal(board.damagePercent(40000, 40000), 100);
  assert.equal(board.damagePercent(20000, 40000), 50);
  assert.equal(board.damagePercent(0, 40000), 0);
  assert.equal(board.damagePercent(null, 40000), 0);
  assert.equal(board.formatDamage(17938), "17.9k");
  assert.equal(board.formatDamage(980), "980");
  assert.equal(board.formatDamage(null), "\u2014");
  const html = render(sampleDetail());
  assert.match(html, /width:45%/);
  assert.match(html, /width:100%/);
  assert.match(html, /history-board-damage-value">17\.9k/);
});

test("rank label prefers solo/duo, falls back to flex, and degrades gracefully", () => {
  assert.equal(board.historyRankLabel({ solo: "Gold II 40 LP", soloTier: "gold", flex: "Silver I 5 LP" }).label, "Gold II");
  const flex = board.historyRankLabel({ solo: "Unranked", flex: "Platinum IV 10 LP", flexTier: "platinum" });
  assert.equal(flex.label, "Platinum IV (Flex)");
  assert.equal(flex.tier, "platinum");
  assert.equal(board.historyRankLabel({ solo: "Unranked", flex: "Unranked" }).label, "Unranked");
  assert.equal(board.historyRankLabel(undefined).label, "\u2014");
  assert.equal(board.historyRankLabel({ solo: "Master 120 LP", soloTier: "master" }).label, "Master");
  const html = render(sampleDetail());
  assert.match(html, /compact-rank scout-rank-value tier-gold history-board-rank" title="Solo\/Duo: Gold II/);
  assert.match(html, /Solo\/Duo: Unranked\nFlex: Platinum IV 10 LP/);
});

test("history detail carries puuids and the service attaches ranks without leaking puuids", async () => {
  const game = JSON.parse(fs.readFileSync("fixtures/lcu/match-history-game-rich.json", "utf8"));
  const shaped = detailApi.shapeMatchHistoryGame(game, { gameId: "991001", localHint: { puuid: "sim-local" } });
  const all = [...shaped.ally.players, ...shaped.enemy.players];
  assert.ok(all.some((player) => player.puuid === "sim-local"));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-ranks-"));
  let calls = 0;
  const service = createHistoryGameService({
    userDataDir: dir,
    simDesktop: "history",
    readAuth: async () => ({ port: 1 }),
    readLocalPuuid: async () => "sim-local",
    readRankedStats: async (_auth, puuid) => {
      calls += 1;
      if (puuid === "sim-local") {
        return { queueMap: { RANKED_SOLO_5x5: { tier: "GOLD", division: "II", leaguePoints: 40 } } };
      }
      return { queueMap: {} };
    },
  });
  const result = await service.fetchGameDetail({ gameId: "991001", match: {} });
  assert.ok(result.detail);
  const players = [...result.detail.ally.players, ...result.detail.enemy.players];
  const you = players.find((player) => player.you);
  assert.equal(you.rank.solo, "Gold II 40 LP");
  for (const player of players) assert.equal(player.puuid, undefined);
  const before = calls;
  await service.fetchGameDetail({ gameId: "991001", match: {} });
  assert.equal(calls, before, "ranks are cached");
  assert.ok(fs.existsSync(path.join(dir, "history-rank-cache.json")));
});

test("ranks fall back to cache or stay unknown when the League client is offline", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-ranks-offline-"));
  const online = createHistoryGameService({
    userDataDir: dir,
    simDesktop: "history",
    readAuth: async () => ({ port: 1 }),
    readLocalPuuid: async () => "sim-local",
    readRankedStats: async () => ({ queueMap: { RANKED_SOLO_5x5: { tier: "SILVER", division: "I" } } }),
  });
  await online.fetchGameDetail({ gameId: "991001", match: {} });
  const offline = createHistoryGameService({
    userDataDir: dir,
    simDesktop: "history",
    readAuth: async () => null,
    readLocalPuuid: async () => "sim-local",
    readRankedStats: async () => { throw new Error("offline"); },
  });
  const cached = await offline.fetchGameDetail({ gameId: "991001", match: {} });
  const cachedYou = [...cached.detail.ally.players, ...cached.detail.enemy.players].find((p) => p.you);
  assert.equal(cachedYou.rank.solo, "Silver I");

  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "history-ranks-none-"));
  const cold = createHistoryGameService({ userDataDir: empty, simDesktop: "history", readAuth: async () => null, readLocalPuuid: async () => "sim-local" });
  const result = await cold.fetchGameDetail({ gameId: "991001", match: {} });
  assert.ok(result.detail);
  for (const player of [...result.detail.ally.players, ...result.detail.enemy.players]) {
    assert.equal(player.rank, undefined);
    assert.equal(player.puuid, undefined);
  }
});

test("team headers separate team name, result and total damage", () => {
  const { Window } = require("happy-dom");
  const window = new Window();
  window.document.body.innerHTML = render(sampleDetail());
  const headers = [...window.document.querySelectorAll(".history-board-team-head")];
  assert.equal(headers.length, 2);
  const clean = (node) => node.textContent.replace(/\s+/g, " ").trim();
  assert.deepEqual([...headers[0].children].map((node) => node.tagName), ["H3", "SPAN"]);
  assert.equal(clean(headers[0].querySelector("h3")), "Your team · Defeat");
  assert.equal(clean(headers[1].querySelector("h3")), "Enemies · Victory");
  assert.equal(headers[0].querySelector(".history-board-result").className, "history-board-result loss");
  assert.equal(headers[1].querySelector(".history-board-result").className, "history-board-result win");
  assert.equal(clean(headers[0].querySelector(".team-damage")), "17.9k total damage");
  assert.equal(clean(headers[1].querySelector(".team-damage")), "40.0k total damage");

  const partial = sampleDetail();
  partial.enemy.win = null;
  partial.enemy.players[0].damage = null;
  window.document.body.innerHTML = render(partial);
  const partialHeader = window.document.querySelector(".history-board-team.enemy .history-board-team-head");
  assert.equal(clean(partialHeader), "Enemies");

  const css = fs.readFileSync("src/renderer/desktop-app/styles.css", "utf8");
  const rule = (selector) => {
    const at = css.lastIndexOf("\n" + selector + " {");
    assert.ok(at >= 0, selector + " is styled");
    return css.slice(at, css.indexOf("}", at));
  };
  const head = rule(".history-board-team-head");
  assert.match(head, /display: flex/);
  assert.match(head, /justify-content: space-between/);
  assert.match(head, /gap: [^;]+/);
  assert.match(rule(".history-board-team-head h3"), /gap: \d+px/);
  assert.match(rule(".history-board-team-head .team-damage"), /color: var\(--secondary\)/);
  assert.match(rule(".history-board-result.win"), /color: var\(--positive\)/);
  assert.match(rule(".history-board-result.loss"), /color: var\(--negative\)/);
  assert.match(rule(".history-board-team"), /background: var\(--surface\)/);
  assert.match(rule(".history-board-riot"), /text-overflow: ellipsis/);
  window.close?.();
});
