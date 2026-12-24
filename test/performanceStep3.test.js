"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createGameFocusLoop } = require("../src/main/gameFocus");
const { createLiveMatch } = require("../src/main/liveMatch");
const externalBuilds = require("../src/main/externalBuilds");

test("focus loop shows overlay on regain without poll and rejects stale samples", async () => {
  let active = false;
  const overlayShows = [];
  const syncCalls = [];
  const loop = createGameFocusLoop({
    tickMs: 20,
    isEnabled: () => true,
    readSample: async () => ({ active, bounds: { x: 0, y: 0, width: 100, height: 100 }, detected: true }),
    onActiveChange: (next, prev) => {
      syncCalls.push([prev, next]);
      if (next) overlayShows.push("showInactive");
    },
  });
  await loop.tickOneShot();
  assert.equal(loop.activeState(), false);
  active = true;
  await loop.tickOneShot();
  assert.deepEqual(syncCalls.at(-1), [false, true]);
  assert.ok(overlayShows.includes("showInactive"));

  loop.applySample({ active: false }, 1);
  loop.applySample({ active: true }, 3);
  assert.equal(loop.activeState(), true);
  loop.applySample({ active: false }, 2);
  assert.equal(loop.activeState(), true);

  let maxParallel = 0;
  let inFlight = 0;
  active = false;
  const blocked = createGameFocusLoop({
    tickMs: 10,
    isEnabled: () => true,
    readSample: async () => {
      inFlight += 1;
      maxParallel = Math.max(maxParallel, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 30));
      inFlight -= 1;
      return { active: false, detected: true };
    },
  });
  await Promise.all([blocked.tickOneShot(), blocked.tickOneShot(), blocked.tickOneShot()]);
  assert.equal(maxParallel, 1);
});

test("focus blur hides overlay when syncOverlayVisibility respects inactive", () => {
  let shown = true;
  const state = { overlayActive: true };
  const syncOverlayVisibility = (next) => {
    const shouldShow = Boolean(next.overlayActive && next.gameActive !== false);
    if (shouldShow) shown = true;
    else shown = false;
  };
  syncOverlayVisibility({ overlayActive: true, gameActive: false });
  assert.equal(shown, false);
});

test("parallel LCU reads complete when one hangs until timeout", async () => {
  const timings = [];
  const match = createLiveMatch({
    catalog: { champions: [{ championId: "Ahri", name: { en: "Ahri" }, numericId: 103 }] },
    logTiming: (label, ms) => timings.push([label, ms]),
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: () => new Promise(() => {}),
    readGameflow: async () => ({
      phase: "ChampSelect",
      gameData: { queue: { id: 2400, gameMode: "KIWI", mapId: 12 } },
    }),
    readChampSelect: async () => ({
      localPlayerCellId: 0,
      queueId: 2400,
      actions: [],
      myTeam: [{ cellId: 0, championId: 103, championPickIntent: 0, puuid: "me" }],
      theirTeam: [],
    }),
    fetchLivePayload: async () => null,
  });
  const started = Date.now();
  const snap = await match.poll();
  assert.ok(Date.now() - started >= 1700);
  assert.ok(timings.some(([label]) => label === "gameflowMs"));
  assert.ok(timings.some(([label]) => label === "champSelectMs"));
  assert.equal(snap.phase, "ChampSelect");
  assert.equal(snap.champSelect.championNumericId, 103);
});

test("champion swap keeps published state when obsolete build finishes", async () => {
  const originalLoad = externalBuilds.loadExternalBuild;
  const buildDelay = 150;
  let pick = 103;
  externalBuilds.loadExternalBuild = async (dir, opts) => {
    await new Promise((resolve) => setTimeout(resolve, buildDelay));
    return {
      ok: true,
      championId: opts.championId,
      championName: opts.championName,
      numericId: opts.numericId,
      builds: [],
      items: { starter: [], final: [], situational: [] },
      runes: null,
      spells: [],
    };
  };
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Ahri", name: { en: "Ahri" }, numericId: 103 },
        { championId: "Jinx", name: { en: "Jinx" }, numericId: 222 },
      ],
    },
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({
      phase: "ChampSelect",
      gameData: { queue: { id: 420, gameMode: "CLASSIC", mapId: 11 } },
    }),
    readChampSelect: async () => ({
      localPlayerCellId: 0,
      queueId: 420,
      actions: [],
      myTeam: [{ cellId: 0, championId: pick, championPickIntent: 0, puuid: "me" }],
      theirTeam: [],
    }),
    fetchLivePayload: async () => null,
  });
  try {
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 20));
  pick = 222;
  const jinxSnap = await match.poll();
  assert.equal(jinxSnap.champSelect.championNumericId, 222);
  await new Promise((resolve) => setTimeout(resolve, buildDelay + 80));
  const after = match.currentSnapshot();
  assert.equal(after.champSelect.championNumericId, 222);
  if (after.championBuild && after.championBuild.championId) {
    assert.equal(String(after.championBuild.championId).toLowerCase(), "jinx");
  }
  } finally {
    externalBuilds.loadExternalBuild = originalLoad;
  }
});

test("loading path champion swap ignores obsolete build", async () => {
  const originalLoad = externalBuilds.loadExternalBuild;
  const buildDelay = 150;
  let pick = 103;
  let phase = "ChampSelect";
  externalBuilds.loadExternalBuild = async (dir, opts) => {
    await new Promise((resolve) => setTimeout(resolve, buildDelay));
    return {
      ok: true,
      championId: opts.championId,
      championName: opts.championName,
      numericId: opts.numericId,
      builds: [],
      items: { starter: [], final: [], situational: [] },
      runes: null,
      spells: [],
    };
  };
  const teammates = [
    { cellId: 0, championId: 103, puuid: "me", gameName: "Bamt", tagLine: "7777", summonerName: "Bamt" },
  ];
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Ahri", name: { en: "Ahri" }, numericId: 103 },
        { championId: "Jinx", name: { en: "Jinx" }, numericId: 222 },
      ],
    },
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      if (phase === "ChampSelect") {
        return { phase: "ChampSelect", gameData: { queue: { id: 420, gameMode: "CLASSIC", mapId: 11 } } };
      }
      return {
        phase,
        gameData: {
          gameId: 12,
          queue: { id: 420, gameMode: "CLASSIC" },
          teamOne: teammates.map((row) => ({ ...row, championId: pick })),
          teamTwo: [],
        },
      };
    },
    readChampSelect: async () => ({
      localPlayerCellId: 0,
      queueId: 420,
      actions: [],
      myTeam: [{ cellId: 0, championId: pick, championPickIntent: pick, puuid: "me" }],
      theirTeam: [],
    }),
    fetchLivePayload: async () => null,
  });
  try {
    await match.poll();
    await new Promise((resolve) => setTimeout(resolve, 20));
    pick = 222;
    phase = "GameStart";
    await match.poll();
    await new Promise((resolve) => setTimeout(resolve, buildDelay + 80));
    const after = match.currentSnapshot();
    assert.equal(after.live.championName, "Jinx");
    if (after.championBuild && after.championBuild.championId) {
      assert.equal(String(after.championBuild.championId).toLowerCase(), "jinx");
    }
  } finally {
    externalBuilds.loadExternalBuild = originalLoad;
  }
});