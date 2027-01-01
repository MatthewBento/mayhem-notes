"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const avoid = require("../src/shared/avoidList");
const store = require("../src/main/avoidListStore");

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-avoid-"));
}

const jinx = { puuid: "puuid-jinx", riotId: "Loose Cannon#BOOM", championName: "Jinx", team: "red" };
const brand = { puuid: "puuid-brand", riotId: "Brand Name#NA1", championName: "Brand", team: "blue" };

test("storage adds and removes avoided players in userData", () => {
  const dir = tmp();
  store.resetAvoidListCache();
  let list = store.readAvoidList(dir);
  assert.deepEqual(list, []);
  const added = avoid.addAvoided(list, jinx, { gameId: "555", note: "ints", addedAt: "2027-01-01T12:00:00.000Z" });
  assert.equal(added.added, true);
  store.writeAvoidList(dir, added.list);
  store.resetAvoidListCache();
  list = store.readAvoidList(dir);
  assert.equal(list.length, 1);
  assert.equal(list[0].puuid, "puuid-jinx");
  assert.equal(list[0].riotId, "Loose Cannon#BOOM");
  assert.equal(list[0].champion, "Jinx");
  assert.equal(list[0].gameId, "555");
  assert.equal(list[0].note, "ints");
  assert.ok(fs.existsSync(path.join(dir, "avoid-list.json")));
  const again = avoid.addAvoided(list, jinx);
  assert.equal(again.added, false);
  assert.equal(again.list.length, 1);
  const removed = avoid.removeAvoided(list, avoid.entryKey(list[0]));
  assert.equal(removed.removed, true);
  store.writeAvoidList(dir, removed.list);
  store.resetAvoidListCache();
  assert.deepEqual(store.readAvoidList(dir), []);
});

test("does not add yourself or hidden players", () => {
  assert.equal(avoid.addAvoided([], { ...jinx, you: true }).added, false);
  assert.equal(avoid.addAvoided([], { puuid: "", riotId: "", hidden: true }).added, false);
});

test("matches by PUUID first and falls back to Riot ID when a PUUID is missing", () => {
  const byPuuid = avoid.addAvoided([], jinx).list;
  assert.ok(avoid.findAvoided(byPuuid, { puuid: "puuid-jinx", riotId: "Renamed#NEW" }));
  assert.equal(avoid.findAvoided(byPuuid, { puuid: "someone-else", riotId: "Loose Cannon#BOOM" }), null);
  // Player has no PUUID (live client): fall back to Riot ID, case-insensitive.
  assert.ok(avoid.findAvoided(byPuuid, { riotId: "loose cannon#boom" }));
  // Stored entry has no PUUID: fall back to Riot ID.
  const byRiot = avoid.addAvoided([], { riotId: "Brand Name#NA1", championName: "Brand" }).list;
  assert.equal(byRiot[0].puuid, "");
  assert.ok(avoid.findAvoided(byRiot, brand));
  assert.equal(avoid.findAvoided(byRiot, { puuid: "x", riotId: "Other#NA1" }), null);
});

test("classifies avoided players as ON YOUR TEAM or OPPONENT in champ select and in game", () => {
  const list = [...avoid.addAvoided([], jinx).list, ...avoid.addAvoided([], brand).list];
  const champSelect = {
    champSelect: true,
    enemiesKnown: false,
    blue: [{ you: true, team: "blue", puuid: "me" }, brand],
    red: [],
  };
  let hits = avoid.classifyAvoided(list, champSelect);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].label, "ON YOUR TEAM");

  const inGame = {
    inGame: true,
    blue: [brand, { you: true, team: "blue", puuid: "me" }],
    red: [jinx, { puuid: "p3", riotId: "Ok#OK", team: "red" }],
  };
  hits = avoid.classifyAvoided(list, inGame);
  const labels = Object.fromEntries(hits.map((hit) => [hit.name, hit.label]));
  assert.equal(labels["Brand Name#NA1"], "ON YOUR TEAM");
  assert.equal(labels["Loose Cannon#BOOM"], "OPPONENT");

  // You are on red side in a live game.
  const redSide = {
    inGame: true,
    blue: [brand],
    red: [{ you: true, team: "red", puuid: "me" }, { ...jinx, team: "red" }],
  };
  hits = avoid.classifyAvoided(list, redSide);
  const redLabels = Object.fromEntries(hits.map((hit) => [hit.name, hit.label]));
  assert.equal(redLabels["Loose Cannon#BOOM"], "ON YOUR TEAM");
  assert.equal(redLabels["Brand Name#NA1"], "OPPONENT");
});

test("alerts once per game and again only for a newly seen avoided player", () => {
  const list = avoid.addAvoided([], brand, { note: "afk" }).list;
  const withJinx = avoid.addAvoided(list, jinx).list;
  let state = avoid.createAvoidAlertState();
  const select = { champSelect: true, blue: [{ you: true, team: "blue" }, brand], red: [] };
  state = avoid.updateAvoidAlert(state, { roster: select, list: withJinx, phase: "ChampSelect" });
  assert.equal(state.visible.length, 1);
  assert.equal(state.visible[0].note, "afk");
  const session = state.session;

  // Same roster again: still visible, not a new alert.
  state = avoid.updateAvoidAlert(state, { roster: select, list: withJinx, phase: "ChampSelect" });
  assert.equal(state.visible.length, 1);
  assert.equal(state.session, session);

  state = avoid.dismissAvoidAlert(state);
  assert.equal(state.visible.length, 0);
  state = avoid.updateAvoidAlert(state, { roster: select, list: withJinx, phase: "ChampSelect" });
  assert.equal(state.visible.length, 0, "dismissed alert stays dismissed");

  // Loading gap, then the game reveals the avoided opponent.
  state = avoid.updateAvoidAlert(state, { roster: { waiting: true }, list: withJinx, phase: "GameStart" });
  const game = { inGame: true, blue: [{ you: true, team: "blue" }, brand], red: [jinx] };
  state = avoid.updateAvoidAlert(state, { roster: game, list: withJinx, phase: "InProgress" });
  assert.equal(state.session, session, "champ select and game are one session");
  assert.equal(state.visible.length, 2, "new avoided opponent reopens the alert");
  assert.deepEqual(state.visible.map((hit) => hit.label).sort(), ["ON YOUR TEAM", "OPPONENT"]);

  state = avoid.dismissAvoidAlert(state);
  state = avoid.updateAvoidAlert(state, { roster: game, list: withJinx, phase: "InProgress" });
  assert.equal(state.visible.length, 0);

  // Game ends, next champ select is a new game: alert again.
  state = avoid.updateAvoidAlert(state, { roster: { waiting: true }, list: withJinx, phase: "EndOfGame" });
  state = avoid.updateAvoidAlert(state, { roster: select, list: withJinx, phase: "ChampSelect" });
  assert.equal(state.session, session + 1);
  assert.equal(state.visible.length, 1);
});

test("removing a player from the list clears them from the alert", () => {
  const list = avoid.addAvoided([], brand).list;
  let state = avoid.createAvoidAlertState();
  const select = { champSelect: true, blue: [{ you: true, team: "blue" }, brand], red: [] };
  state = avoid.updateAvoidAlert(state, { roster: select, list, phase: "ChampSelect" });
  assert.equal(state.visible.length, 1);
  state = avoid.updateAvoidAlert(state, { roster: select, list: [], phase: "ChampSelect" });
  assert.equal(state.visible.length, 0);
});
