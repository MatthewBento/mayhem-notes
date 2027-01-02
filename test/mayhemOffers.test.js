"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createLiveMatch } = require("../src/main/liveMatch");
const { cardFrames } = require("../src/shared/cardFrames");
const { resolveScan } = require("../src/shared/offerScan");
const { gradeOffer } = require("../src/shared/augmentGrades");
const { adjust } = require("../src/main/companion");
const {
  readBench,
  readChampionOffer,
  createChampionPicker,
  pickChampionRequest,
} = require("../src/main/championOffer");
const {
  emptyChampOfferForegroundState,
  shouldForegroundChampOffer,
  markChampOfferForegrounded,
  resetChampOfferForegroundState,
} = require("../src/shared/champSelectOfferForeground");

test("a centered pair and a four-card row have separate, symmetric crops", () => {
  for (const count of [2, 4]) {
    const w = 1920, h = 1080;
    const bitmap = Buffer.alloc(w * h * 4);
    for (let i = 0; i < count; i++) {
      const x = w / 2 + (i - (count - 1) / 2) * 276;
      bitmap.fill(255, (101 * w + x - 114) * 4, (101 * w + x + 114) * 4);
    }
    const frame = cardFrames(bitmap, w, h);
    assert.equal(frame.regions.length, count);
    assert.ok(Math.abs(frame.center * w - w / 2) < 2);
  }
});

test("spell upgrade rims and titles match the offset Zilean layout", () => {
  const width = 2100, height = 1206;
  const bitmap = Buffer.alloc(width * height * 4);
  const centers = [605, 1095, 1585];
  for (const x of centers) {
    const mid = 168 * width + x;
    bitmap.fill(255, (mid - 190) * 4, (mid - 24) * 4);
    bitmap.fill(255, (mid + 24) * 4, (mid + 190) * 4);
  }
  const frame = cardFrames(bitmap, width, height);
  assert.equal(frame.regions.length, 3);
  frame.regions.forEach((r, i) => {
    assert.ok(Math.abs(r.x + r.width / 2 - centers[i]) < 3);
    assert.ok(r.y < 490 && r.y + r.height > 510);
  });
  const scan = names => resolveScan(names.map(text => ({ text, confidence: 98 })), []);
  assert.deepEqual(scan(["HEAVY", "POWER", "THRASH"]).slots.map(s => s.ability), ["Q", "W", "E"]);
  assert.equal(scan(["HEAVY", "", "THRASH"]).slots[1].augmentId, "");
  assert.equal(scan(["POWER", "THRASH", "HEAVY"]).confident, false);
});

test("a fourth graded choice can win, but a missing fourth grade prevents comparisons", () => {
  for (const tier of ["S", ""]) {
    const notes = ["C", "D", "B", tier].map((tier, i) => ({ name: "Card" + i, tier, found: true }));
    const graded = gradeOffer(notes, "Zilean");
    for (const result of [graded, adjust(graded)]) {
      assert.deepEqual(result.filter(n => n.best).map(n => n.name), tier ? ["Card3"] : []);
    }
  }
});

const flow = { phase: "ChampSelect", gameData: { gameId: 900, queue: { gameMode: "KIWI" } } };
function lobby() {
  return {
    localPlayerCellId: 2, myTeam: [{ cellId: 1 }, { cellId: 2 }],
    benchChampions: [{ championId: 81 }],
    actions: [[{ id: 4, type: "pick", actorCellId: 2, isInProgress: true, completed: false }]],
  };
}

test("two- and three-choice Mayhem offers are detected from session fields", async () => {
  const select = { ...lobby(), benchChampions: [], championChoices: [26, 202] };
  const read = (session, ids) =>
    readChampionOffer(flow, { ...session, championChoices: ids }, async () => ids);
  assert.deepEqual((await read(select, [26, 202])).ids, [26, 202]);
  assert.deepEqual((await read(select, [26, 202, 7])).ids, [26, 202, 7]);
});

test("pick request builder locks the champion through the active action", () => {
  const offer = { actionId: 4, ids: [26, 202, 81] };
  assert.deepEqual(pickChampionRequest(offer, 81), {
    method: "PATCH",
    path: "/lol-champ-select/v1/session/actions/4",
    body: { championId: 81, completed: true },
  });
  assert.equal(pickChampionRequest(offer, 7), null);
  assert.equal(pickChampionRequest(null, 26), null);
});

test("foregrounding runs once per champ-select lobby while choices are showing", () => {
  const state = emptyChampOfferForegroundState();
  const lobby = "0:abc|1:def";
  assert.equal(
    shouldForegroundChampOffer(state, { lobbyKey: lobby, hasOffer: true, enabled: true }),
    true,
  );
  markChampOfferForegrounded(state);
  assert.equal(
    shouldForegroundChampOffer(state, { lobbyKey: lobby, hasOffer: true, enabled: true }),
    false,
  );
  assert.equal(
    shouldForegroundChampOffer(state, { lobbyKey: lobby, hasOffer: true, enabled: false }),
    false,
  );
  resetChampOfferForegroundState(state, "0:xyz|1:def");
  assert.equal(
    shouldForegroundChampOffer(state, { lobbyKey: "0:xyz|1:def", hasOffer: true, enabled: true }),
    true,
  );
});

test("only the active local Mayhem action with a limited offer is eligible", async () => {
  const select = lobby();
  const read = (session, ids = [26, 202]) => readChampionOffer(flow, session, async (method, path) => {
    assert.equal(method, "GET");
    assert.equal(path, "/lol-champ-select/v1/pickable-champion-ids");
    return ids;
  });
  assert.deepEqual((await read(select)).ids, [26, 202]);
  for (const ids of [[81, 202], [26, 26], [26], [26, 202, 81, 7], [26, -1]]) {
    assert.equal(await read(select, ids), null);
  }
  assert.equal(await read({ ...select, localPlayerCellId: 1 }), null);
  assert.equal(await read({ ...select, gameId: 901 }), null);
  assert.equal(await readChampionOffer({ ...flow, phase: "GameStart" }, select), null);
  assert.equal(await readChampionOffer({ phase: "ChampSelect", gameData: { gameId: 900 } }, select), null);
  select.actions[0][0].completed = true;
  assert.equal(await read(select), null);
});

test("live poll exposes named options, locks through the client, and clears completed offers", async () => {
  const select = lobby();
  const writes = [];
  const match = createLiveMatch({
    findClientAuth: async () => ({}),
    readRegion: async () => ({}),
    readGameflow: async () => flow,
    readChampSelect: async () => select,
    fetchLivePayload: async () => null,
    readRankedStats: async () => null,
    readMatchHistory: async () => null,
    readSummonerByRiotId: async () => null,
    createShopSync: () => () => {},
    lcuRequest: async (_, method, path, body) => {
      if (method === "GET") return [26, 202];
      writes.push({ method, path, body });
      select.actions[0][0].completed = true;
    },
  });
  const { champSelect, roster } = await match.poll();
  assert.equal(roster.champSelect, true);
  assert.deepEqual(champSelect.offer.champions.map(c => c.name), ["Zilean", "Jhin"]);
  assert.equal((await match.pickChampion(champSelect.offer.key, 26)).ok, true);
  assert.deepEqual(writes, [{ method: "PATCH", path: "/lol-champ-select/v1/session/actions/4",
    body: { championId: 26, completed: true } }]);
  assert.equal((await match.poll()).champSelect.offer, undefined);
});

test("bench swaps recheck the exact lobby and shared pool before a single POST", async () => {
  const select = {
    ...lobby(), gameId: 900, benchEnabled: true,
    myTeam: [{ cellId: 2, championId: 26 }, { cellId: 1, championId: 7 }],
    timer: { phase: "FINALIZATION" },
    actions: [[{ actorCellId: 2, type: "pick", completed: true }]],
    benchChampions: [{ championId: 81 }, { championId: 26 }, { championId: 7 },
      { championId: 17, isPickable: false }, { championId: 0 }],
  };
  let fresh = select;
  const writes = [];
  const match = createLiveMatch({
    findClientAuth: async () => ({}),
    readRegion: async () => ({}),
    readGameflow: async () => flow,
    readChampSelect: async () => fresh,
    fetchLivePayload: async () => null,
    readRankedStats: async () => null,
    readMatchHistory: async () => null,
    readSummonerByRiotId: async () => null,
    createShopSync: () => () => {},
    lcuRequest: async (_, method, path, body) => {
      if (method !== "GET") writes.push({ method, path, body });
    },
  });
  const { bench } = (await match.poll()).champSelect;
  assert.deepEqual(bench.ids, [81]);
  const click = (id = 81) => match.pickChampion(bench.key, id);
  for (const id of [26, 7, 17, 0, "81"]) assert.equal((await click(id)).ok, false);
  for (const change of [
    { gameId: 901 }, { pickableChampionIds: [17] }, { benchEnabled: false }, { localPlayerCellId: 0 },
    { myTeam: [{ cellId: 2, championId: 99 }] }, { benchChampions: [{ championId: 17 }] },
    { actions: lobby().actions }, { timer: { phase: "GAME_STARTING" } },
  ]) {
    fresh = { ...select, ...change };
    assert.equal((await click()).ok, false);
  }
  fresh = select;
  assert.equal(readBench({ ...flow, phase: "InProgress" }, select), null);
  const queue = gameMode => ({ phase: "ChampSelect", gameData: { queue: { gameMode } } });
  assert.equal(readBench(queue("CLASSIC"), select), null);
  assert.deepEqual(readBench(queue("ARAM"), select).ids, [81]);
  const results = await Promise.all([click(), click()]);
  assert.deepEqual(results.map(r => r.ok), [true, false]);
  assert.deepEqual(writes, [{ method: "POST", path: "/lol-champ-select/v1/session/bench/swap/81", body: undefined }]);
});

test("click revalidates the live offer and submits one lock-in even on double click", async () => {
  const select = { ...lobby(), championChoices: [26, 202] };
  const initial = await readChampionOffer(flow, select);
  const view = { key: initial.key, champions: initial.ids.map(numericId => ({ numericId })) };
  const writes = [];
  const pick = createChampionPicker(() => view, async () => ({
    offer: await readChampionOffer(flow, select),
    request: async (...args) => writes.push(args),
  }));
  assert.equal((await pick(view.key, 81)).ok, false);
  select.championChoices = [26, 7];
  assert.equal((await pick(view.key, 26)).ok, false);
  select.championChoices = [26, 202];
  const results = await Promise.all([pick(view.key, 202), pick(view.key, 26)]);
  assert.deepEqual(results.map(r => r.ok), [true, false]);
  assert.equal((await pick(view.key, 26)).ok, false);
  assert.deepEqual(writes, [["PATCH", "/lol-champ-select/v1/session/actions/4", { championId: 202, completed: true }]]);
});

test("the local player's two options survive reordering and allow only one lock per action", async () => {
  const select = lobby();
  const player = select.myTeam[1];
  select.pickableChampionIds = [1, 2, 3, 4];
  player.pickableChampionIds = [26, 202];
  let offer = await readChampionOffer(flow, select);
  const view = () => ({ key: offer.key, champions: offer.ids.map(numericId => ({ numericId })) });
  let writes = 0;
  const pick = createChampionPicker(view, async () => ({
    offer: await readChampionOffer(flow, select),
    request: async () => { writes++; },
  }));
  player.pickableChampionIds.reverse();
  assert.equal((await pick(offer.key, 26)).ok, true);
  player.pickableChampionIds = [26, 7];
  offer = await readChampionOffer(flow, select);
  assert.equal((await pick(offer.key, 7)).ok, false);
  assert.equal(writes, 1);
});

test("Mayhem subset cards are read from the client and picked even when listed on the bench", async () => {
  for (const ids of [[105, 26], [875, 111, 266]]) {
    const select = {
      ...lobby(),
      allowSubsetChampionPicks: true,
      timer: { phase: "BAN_PICK" },
      benchEnabled: true,
      benchChampions: [{ championId: ids[0] }, { championId: 81 }],
      pickableChampionIds: [1, 2, 3, 4, 5],
      actions: [[{ id: 4, type: "pick", actorCellId: 2, completed: false }]],
    };
    const calls = [];
    const request = async (method, path) => {
      calls.push([method, path]);
      return ids;
    };
    const offer = await readChampionOffer(flow, select, request);
    assert.deepEqual(offer.ids, ids);
    assert.deepEqual(calls, [["GET", "/lol-lobby-team-builder/champ-select/v1/subset-champion-list"]]);
    assert.deepEqual(pickChampionRequest(offer, ids[0]).body, { championId: ids[0], completed: true });

    calls.length = 0;
    assert.equal(await readChampionOffer(flow, { ...select, timer: { phase: "FINALIZATION" } }, request), null);
    assert.equal(await readChampionOffer(flow, { ...select, timer: { phase: "PLANNING" } }, request), null);
    select.actions[0][0].completed = true;
    assert.equal(await readChampionOffer(flow, select, request), null);
    assert.deepEqual(calls, []);
  }
});

test("Mayhem subset cards never fall back to other champions when unavailable", async () => {
  const select = {
    ...lobby(),
    allowSubsetChampionPicks: true,
    timer: { phase: "BAN_PICK" },
    championChoices: [26, 202],
  };
  for (const value of [null, [], [26], [26, 26], [26, 202, 81, 7]]) {
    assert.equal(await readChampionOffer(flow, select, async () => value), null);
  }
  await assert.rejects(readChampionOffer(flow, select, async () => { throw new Error("unavailable"); }));
});

test("clicking a subset choice sends no write if the action becomes inactive", async () => {
  const select = {
    ...lobby(),
    allowSubsetChampionPicks: true,
    timer: { phase: "BAN_PICK" },
    benchChampions: [],
  };
  const writes = [];
  const request = async (method, path, body) => {
    if (method === "GET") return [26, 202];
    writes.push({ method, path, body });
  };
  const initial = await readChampionOffer(flow, select, request);
  const view = { key: initial.key, champions: initial.ids.map(numericId => ({ numericId })) };
  const pick = createChampionPicker(() => view, async () => ({
    offer: await readChampionOffer(flow, select, request),
    request,
  }));
  select.actions[0][0].isInProgress = false;
  assert.equal(await readChampionOffer(flow, select, request), null);
  assert.equal((await pick(view.key, 26)).ok, false);
  assert.deepEqual(writes, []);
  select.actions[0][0].isInProgress = true;
  assert.equal((await pick(view.key, 26)).ok, true);
  assert.equal(writes.length, 1);
});

test("forced live navigation returns to champion choices from manually opened tabs", () => {
  const { createUiState, applyDesktopPayload, bootDesktopPayload, liveDesktopPayload } = require("../src/shared/desktopState");
  for (const manualTab of ["settings", "history", "builds", "live"]) {
    let ui = applyDesktopPayload(createUiState(), bootDesktopPayload({ tab: "live" }));
    let renderedTab = manualTab;
    const receive = payload => {
      const current = ui;
      ui = applyDesktopPayload(current, payload);
      if (ui.tabChanged || (!current.booted && ui.tab)) renderedTab = ui.tab;
    };
    receive(liveDesktopPayload({}));
    assert.equal(renderedTab, manualTab);
    receive(bootDesktopPayload({ tab: "live", forceTab: true }));
    assert.equal(renderedTab, "live");
  }
});
