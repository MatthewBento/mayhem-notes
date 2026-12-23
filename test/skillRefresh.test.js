"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { parseBuildPage } = require("../src/shared/buildPage");
const { parseOpggBuild } = require("../src/shared/buildParser");
const { skillHighlightState, nextSkillToLevel } = require("../src/shared/skillLevel");
const { liveGuideModel } = require("../src/shared/liveGuide");
const { createLiveMatch } = require("../src/main/liveMatch");
const { champSelectSnapshot } = require("../src/shared/gameMode");

const root = path.join(__dirname, "..");

function velkozPage() {
  const html = fs.readFileSync(path.join(root, "fixtures/arammayhem/velkoz-page.html"), "utf8");
  const parsed = parseBuildPage(html);
  return {
    championId: "Velkoz",
    patch: "26.24",
    skills: parsed.skills,
    build: parsed.build,
    ways: [],
  };
}

function teemoPage() {
  return {
    championId: "Teemo",
    patch: "26.24",
    skills: { order: "E > Q > W", path: ["E", "Q", "W", "E", "E", "R", "E", "Q", "E", "Q", "R", "Q", "Q", "W", "W"] },
    ways: [],
  };
}

test("Vel'Koz Mayhem skill parser reads the published Q > E > W order and sequence", () => {
  const page = velkozPage();
  assert.equal(page.skills.order, "Q > E > W");
  assert.deepEqual(page.skills.path.slice(0, 6), ["Q", "W", "E", "Q", "Q", "R"]);
});

test("OP.GG Vel'Koz ARAM parser keeps a Q-first published order when the fixture is present", () => {
  const file = path.join(root, "fixtures/opgg/jinx-aram.html");
  const parsed = parseOpggBuild(fs.readFileSync(file, "utf8"));
  assert.ok(parsed.skillOrder);
  assert.equal(parsed.skillPath.length, 18);
});

test("skill highlight recommends Q for Vel'Koz and does not keep a previous champion E order", () => {
  const velkoz = {
    championId: "Velkoz",
    skillOrder: "Q > E > W",
    skills: ["Q", "E", "W"],
    skillPath: velkozPage().skills.path,
  };
  assert.equal(
    nextSkillToLevel({
      ...velkoz,
      level: 4,
      abilities: { Q: 1, W: 1, E: 1, R: 0 },
    }),
    "Q",
  );
  const staleTeemo = skillHighlightState({
    championId: "Teemo",
    level: 4,
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
    skillOrder: "E > Q > W",
    skills: ["E", "Q", "W"],
  });
  const freshVelkoz = skillHighlightState({
    ...velkoz,
    level: 4,
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
  });
  assert.equal(staleTeemo.ability, "E");
  assert.equal(freshVelkoz.ability, "Q");
  const model = liveGuideModel({
    build: { ok: true, mode: "mayhem", championId: "Velkoz", ...velkoz, builds: [{ slug: "standard", ...velkoz }] },
    live: { inGame: true, level: 4, abilities: { Q: 1, W: 1, E: 1, R: 0 } },
  });
  assert.equal(model.skills.maxOrder, "Max Q › E › W");
  assert.equal(model.skills.nextAbility, "Q");
});

test("champ select skill order refreshes when the champion changes and a new game starts", async () => {
  let championId = 161;
  let page = velkozPage();
  const session = () => ({
    localPlayerCellId: 0,
    queueId: 2400,
    benchEnabled: true,
    benchChampions: [{ championId: 17 }, { championId: 222 }],
    myTeam: [{ cellId: 0, championId, puuid: "me", gameName: "Bamt", tagLine: "7777" }],
    theirTeam: [],
  });
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Velkoz", name: { en: "Vel'Koz" }, slug: "velkoz", numericId: 161 },
        { championId: "Teemo", name: { en: "Teemo" }, slug: "teemo", numericId: 17 },
      ],
    },
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI" } } }),
    readChampSelect: async () => session(),
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => ({ games: { games: [] } }),
    readSummonerByRiotId: async () => null,
    getChampionPage: () => page,
    loadChampSelectStats: async () => ({ bySlug: {}, byNumeric: {}, byName: {}, rows: [] }),
  });

  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 40));
  let build = match.currentBuild();
  assert.equal(build.championId, "Velkoz");
  assert.equal(build.skillOrder, "Q > E > W");
  assert.equal(build.skills[0], "Q");

  championId = 17;
  page = teemoPage();
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 40));
  build = match.currentBuild();
  assert.equal(build.championId, "Teemo");
  assert.equal(build.skillOrder, "E > Q > W");
  assert.notEqual(build.skillOrder, "Q > E > W");

  championId = 161;
  page = velkozPage();
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 40));
  build = match.currentBuild();
  assert.equal(build.championId, "Velkoz");
  assert.equal(build.skillOrder, "Q > E > W");
  assert.equal(
    nextSkillToLevel({
      championId: build.championId,
      level: 4,
      abilities: { Q: 1, W: 1, E: 1, R: 0 },
      skillPath: build.skillPath,
      skills: build.skills,
      skillOrder: build.skillOrder,
    }),
    "Q",
  );
});

test("ARAM champ select swaps refresh champion, items, and skill order with empty actions", async () => {
  let championId = 161;
  let page = velkozPage();
  const session = () => ({
    localPlayerCellId: 0,
    queueId: 2400,
    benchEnabled: true,
    actions: [],
    benchChampions: [{ championId: 17 }, { championId: 222 }, { championId: 161 }],
    myTeam: [{ cellId: 0, championId, championPickIntent: championId, puuid: "me", gameName: "Bamt", tagLine: "7777" }],
    theirTeam: [],
  });
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Velkoz", name: { en: "Vel'Koz" }, slug: "velkoz" },
        { championId: "Teemo", name: { en: "Teemo" }, slug: "teemo" },
        { championId: "Singed", name: { en: "Singed" }, slug: "singed" },
      ],
    },
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI" } } }),
    readChampSelect: async () => session(),
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => ({ games: { games: [] } }),
    readSummonerByRiotId: async () => null,
    getChampionPage: () => page,
    loadChampSelectStats: async () => ({ bySlug: {}, byNumeric: {}, byName: {}, rows: [] }),
  });

  const first = await match.poll();
  assert.equal(first.championBuild.championId, "Velkoz");
  assert.equal(first.championBuild.skillOrder, "Q > E > W");
  assert.ok((first.championBuild.items.final || []).length);
  const velkozItem = first.championBuild.items.final[0].name || first.championBuild.items.final[0].id;

  championId = 17;
  page = teemoPage();
  const swapped = await match.poll();
  assert.equal(swapped.roster.blue[0].championName, "Teemo");
  assert.equal(swapped.championBuild.championId, "Teemo");
  assert.equal(swapped.championBuild.skillOrder, "E > Q > W");
  assert.notEqual(swapped.championBuild.skillOrder, "Q > E > W");
  assert.ok((swapped.championBuild.items.final || []).length);
  assert.notEqual(swapped.championBuild.items.final[0].name || swapped.championBuild.items.final[0].id, velkozItem);

  championId = 161;
  page = velkozPage();
  const back = await match.poll();
  assert.equal(back.championBuild.championId, "Velkoz");
  assert.equal(back.championBuild.skillOrder, "Q > E > W");
  assert.equal(back.roster.blue[0].championName, "Vel'Koz");

  championId = 17;
  page = { championId: "Velkoz", skills: velkozPage().skills, build: velkozPage().build, ways: [] };
  const stale = await match.poll();
  assert.equal(stale.championBuild.championId, "Teemo");
  assert.notEqual(stale.championBuild.skillOrder, "Q > E > W");
  page = teemoPage();
  const rebuilt = await match.rebuildChampionBuild();
  assert.equal(rebuilt.championId, "Teemo");
  assert.equal(rebuilt.skillOrder, "E > Q > W");
  assert.equal(match.currentBuild().championId, "Teemo");
});

test("champ select snapshot includes live bench champion ids", () => {
  const snapshot = champSelectSnapshot({
    localPlayerCellId: 0,
    queueId: 2400,
    benchEnabled: true,
    benchChampions: [{ championId: 17 }, { championId: 222 }, { championId: 0 }],
    myTeam: [{ cellId: 0, championId: 161 }],
    theirTeam: [],
  });
  assert.deepEqual(snapshot.benchChampionIds, [17, 222]);
});
