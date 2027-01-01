"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const { createPhaseNavigation } = require("../src/shared/phaseNavigation");
const { createUiState, applyDesktopPayload, bootDesktopPayload, liveDesktopPayload } = require("../src/shared/desktopState");
const { createLiveMatch } = require("../src/main/liveMatch");

const players = { tab: "live", liveView: "players" };
const phaseEvent = (data) => ({ uri: "/lol-gameflow/v1/gameflow-phase", eventType: "Update", data });

test("lobby and champ select each switch to Players once per phase entry", () => {
  const nav = createPhaseNavigation();
  assert.equal(nav.onPoll("None"), null);
  assert.deepEqual(nav.onEvent(phaseEvent("Lobby")), players);
  assert.equal(nav.onEvent({ uri: "/lol-gameflow/v1/session", data: { phase: "Lobby" } }), null);
  assert.equal(nav.onPoll("Lobby"), null);

  assert.equal(nav.onEvent(phaseEvent("Matchmaking")), null);
  assert.equal(nav.onEvent(phaseEvent("ReadyCheck")), null);
  assert.equal(nav.onEvent(phaseEvent("Lobby")), null, "cancelling queue stays in the same lobby");

  assert.equal(nav.onEvent(phaseEvent("Matchmaking")), null);
  assert.deepEqual(
    nav.onEvent({ uri: "/lol-champ-select/v1/session", eventType: "Update", data: { localPlayerCellId: 0 } }),
    players,
  );
  assert.equal(nav.onEvent(phaseEvent("ChampSelect")), null);
  assert.equal(nav.onPoll("ChampSelect"), null);
  assert.equal(nav.onPoll(""), null);
  assert.equal(nav.onPoll("ChampSelect"), null);

  assert.equal(nav.onEvent(phaseEvent("GameStart")), null);
  assert.equal(nav.onEvent({ uri: "/lol-champ-select/v1/session", eventType: "Update", data: {} }), null);
  assert.equal(nav.onEvent({ uri: "/lol-champ-select/v1/session", eventType: "Delete", data: null }), null);
  assert.equal(nav.onEvent(phaseEvent("InProgress")), null);
  assert.equal(nav.onEvent(phaseEvent("EndOfGame")), null);
  assert.deepEqual(nav.onPoll("Lobby"), players);
  assert.equal(nav.onPoll("Lobby"), null);

  // Leaving and joining another lobby, or dodging back from champ select, is a new entry.
  assert.equal(nav.onPoll("None"), null);
  assert.deepEqual(nav.onPoll("Lobby"), players);
  assert.deepEqual(nav.onPoll("ChampSelect"), players);
  assert.deepEqual(nav.onPoll("Lobby"), players);
});

test("starting in a lobby or champ select opens Players, and stale polls cannot undo websocket events", () => {
  assert.deepEqual(createPhaseNavigation().onPoll("Lobby"), players);
  assert.deepEqual(createPhaseNavigation().onPoll("ChampSelect"), players);
  assert.equal(createPhaseNavigation().onPoll("InProgress"), null);

  const nav = createPhaseNavigation();
  nav.onPoll("Lobby");
  const token = nav.beginPoll();
  assert.deepEqual(nav.onEvent(phaseEvent("ChampSelect")), players);
  assert.equal(nav.onPoll("Lobby", token), null);
  assert.equal(nav.onPoll("ChampSelect", nav.beginPoll()), null);
});

test("phase navigation forces Players even when the renderer tab is stale", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/main/main.js"), "utf8");
  const start = source.indexOf("function applyPhaseNavigation(target)");
  const end = source.indexOf("\nlet liveMatch = null;", start);
  assert.ok(start >= 0 && end > start);
  const fn = source.slice(start, end);
  assert.doesNotMatch(fn, /\.show\(|\.focus\(|createDesktop\(/);

  for (const hidden of [false, true]) {
    const sent = [];
    let recapVisible = true;
    const context = {
      desktopTab: "history",
      liveView: "guide",
      yearInLolView: { setVisible: (v) => { recapVisible = v; } },
      desktop: {
        isDestroyed: () => false,
        isVisible: () => !hidden,
        webContents: { send: (channel, payload) => sent.push([channel, payload]) },
      },
      desktopPayload: (kind) => bootDesktopPayload({ tab: context.desktopTab, liveView: context.liveView, forceTab: kind === "force" }),
    };
    vm.runInNewContext(fn + "\nthis.apply = applyPhaseNavigation;", context);
    const nav = createPhaseNavigation();
    context.apply(nav.onEvent(phaseEvent("Lobby")));
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], "desktop-state");
    assert.equal(recapVisible, false);

    // ui.tab can still say live while the user manually opened Settings or History.
    let ui = applyDesktopPayload(createUiState(), bootDesktopPayload({ tab: "live", liveView: "guide" }));
    ui = applyDesktopPayload(ui, sent[0][1]);
    assert.equal(ui.tab, "live");
    assert.equal(ui.tabChanged, true);
    assert.equal(ui.liveView, "players");

    ui = { ...ui, liveView: "guide" };
    context.apply(nav.onPoll("Lobby"));
    assert.equal(sent.length, 1);
    ui = applyDesktopPayload(ui, liveDesktopPayload({}));
    assert.equal(ui.tabChanged, false);
    assert.equal(ui.liveView, "guide");

    // Started minimized to tray: remember the view without creating a window.
    context.desktop = null;
    context.desktopTab = "settings";
    context.apply(nav.onEvent(phaseEvent("ChampSelect")));
    assert.equal(context.desktopTab, "live");
    assert.equal(context.liveView, "players");
    assert.equal(sent.length, 1);
  }
});

test("lobby phase loads lobby members and clears them after leaving", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-lobby-"));
  try {
    let phase = "Lobby";
    let lookups = 0;
    const match = createLiveMatch({
      userDataDir: dir,
      readLobby: true,
      catalog: { champions: [] },
      findClientAuth: async () => ({ port: 1234, password: "pw" }),
      readRegion: async () => ({ region: "NA" }),
      readGameflow: async () => ({ phase }),
      readChampSelect: async () => null,
      fetchLivePayload: async () => null,
      readRankedStats: async () => null,
      readMatchHistory: async () => ({ games: { games: [] } }),
      lcuRequest: async (_auth, _method, apiPath) => {
        if (apiPath === "/lol-lobby/v2/lobby") {
          return {
            localMember: { puuid: "me" },
            members: [{ puuid: "me", isLocalMember: true }, { puuid: "friend" }],
          };
        }
        if (apiPath.startsWith("/lol-summoner/v2/summoners/puuid/")) {
          lookups++;
          const id = apiPath.split("/").pop();
          return { puuid: id, gameName: id === "me" ? "Matt" : "Friend", tagLine: "NA1" };
        }
        return null;
      },
    });
    const lobby = await match.poll();
    assert.equal(lobby.roster.lobby, true);
    assert.equal(lobby.roster.champSelect, false);
    assert.equal(lobby.roster.inGame, false);
    assert.equal(lobby.roster.waiting, false);
    assert.deepEqual(lobby.roster.blue.map((p) => [p.riotId, p.you]), [["Matt#NA1", true], ["Friend#NA1", false]]);

    phase = "Matchmaking";
    const queued = await match.poll();
    assert.equal(queued.roster.blue.length, 2);
    assert.equal(lookups, 2);

    phase = "None";
    const left = await match.poll();
    assert.equal(left.roster.waiting, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
