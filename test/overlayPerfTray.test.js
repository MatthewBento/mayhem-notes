"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");

const {
  POLL_INTERVALS,
  nextPollDelayMs,
  shouldCheckProcessFallback,
  shouldPollLiveClientWhenIdle,
  shouldPollGameflowInGame,
} = require("../src/shared/pollSchedule");
const {
  shouldHideToTrayOnClose,
  defaultStartWithWindows,
  resolveStartWithWindows,
  shouldStartHidden,
  loginItemOptions,
} = require("../src/shared/trayBehavior");
const { normalizeSettings, publicSettings } = require("../src/shared/settings");
const {
  LCU_WS_TOPICS,
  computeAcceptKey,
  encodeWsFrame,
  parseWsFrames,
  parseLcuWsMessage,
  createLcuWsClient,
} = require("../src/main/lcuWs");
const { createLiveMatch } = require("../src/main/liveMatch");
const championPage = require("../src/main/championPage");
const grades = require("../src/main/grades");

function makeServerFrame(payload, opcode = 0x1, fin = true) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), "utf8");
  const first = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
  if (body.length < 126) {
    return Buffer.concat([Buffer.from([first, body.length]), body]);
  }
  const hdr = Buffer.alloc(4);
  hdr[0] = first;
  hdr[1] = 126;
  hdr.writeUInt16BE(body.length, 2);
  return Buffer.concat([hdr, body]);
}

test("adaptive poll schedule tightens in-game and relaxes when idle or WS-connected", () => {
  assert.equal(nextPollDelayMs({ clientConnected: true, wsConnected: true, phase: "InProgress", inGame: true }), POLL_INTERVALS.IN_GAME_MS);
  assert.equal(nextPollDelayMs({ clientConnected: true, wsConnected: false, phase: "InProgress", inGame: false }), POLL_INTERVALS.IN_GAME_MS);
  assert.equal(nextPollDelayMs({ clientConnected: true, wsConnected: true, phase: "ChampSelect", inGame: false }), POLL_INTERVALS.CHAMP_SELECT_WS_MS);
  assert.equal(nextPollDelayMs({ clientConnected: true, wsConnected: false, phase: "ChampSelect", inGame: false }), POLL_INTERVALS.CHAMP_SELECT_POLL_MS);
  assert.equal(nextPollDelayMs({ clientConnected: true, wsConnected: true, phase: "Lobby", inGame: false }), POLL_INTERVALS.CLIENT_IDLE_WS_MS);
  assert.equal(nextPollDelayMs({ clientConnected: false, wsConnected: false, phase: "", inGame: false }), POLL_INTERVALS.NO_CLIENT_MS);

  assert.equal(shouldCheckProcessFallback(0, 1000), true);
  assert.equal(shouldCheckProcessFallback(1000, 10000, 30000), false);
  assert.equal(shouldCheckProcessFallback(1000, 32000, 30000), true);

  assert.equal(shouldPollLiveClientWhenIdle(0, 1000), true);
  assert.equal(shouldPollLiveClientWhenIdle(1000, 4000, 6000), false);
  assert.equal(shouldPollLiveClientWhenIdle(1000, 7500, 6000), true);

  assert.equal(shouldPollGameflowInGame(false, 1000, 1100, 3000), true);
  assert.equal(shouldPollGameflowInGame(true, 1000, 2000, 3000), false);
  assert.equal(shouldPollGameflowInGame(true, 1000, 4500, 3000), true);
});

test("LCU WebSocket frame codec handles text, 16-bit extended length, and fragmentation", () => {
  const small = encodeWsFrame("hello");
  const parsedSmall = parseWsFrames(small);
  assert.equal(parsedSmall.frames.length, 1);
  assert.equal(parsedSmall.frames[0].payload.toString("utf8"), "hello");
  assert.equal(parsedSmall.remaining.length, 0);

  const largeText = "x".repeat(300);
  const largeFrame = makeServerFrame(largeText);
  const half = largeFrame.subarray(0, 100);
  const rest = largeFrame.subarray(100);
  const firstPass = parseWsFrames(half);
  assert.equal(firstPass.frames.length, 0);
  const secondPass = parseWsFrames(Buffer.concat([firstPass.remaining, rest]));
  assert.equal(secondPass.frames.length, 1);
  assert.equal(secondPass.frames[0].payload.toString("utf8"), largeText);

  const msg = parseLcuWsMessage(JSON.stringify([
    8,
    "OnJsonApiEvent_lol-champ-select_v1_session",
    { uri: "/lol-champ-select/v1/session", eventType: "Update", data: { localPlayerCellId: 2 } },
  ]));
  assert.equal(msg.uri, "/lol-champ-select/v1/session");
  assert.equal(msg.eventType, "Update");
  assert.equal(msg.data.localPlayerCellId, 2);
});

test("LCU WebSocket client upgrades, subscribes to topics, replies to ping, and dispatches events", () => {
  const writes = [];
  const events = [];
  const statuses = [];
  let sock;
  const client = createLcuWsClient({
    connectTls: () => {
      sock = new EventEmitter();
      sock.write = (data) => writes.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
      sock.destroy = () => { sock.destroyed = true; };
      return sock;
    },
    onEvent: (ev) => events.push(ev),
    onStatus: (up) => statuses.push(up),
  });

  client.syncAuth({ port: 54321, password: "secret" });
  sock.emit("secureConnect");
  const reqText = writes[0].toString("utf8");
  assert.ok(reqText.startsWith("GET / HTTP/1.1"));
  const keyLine = reqText.split("\r\n").find((l) => l.startsWith("Sec-WebSocket-Key:"));
  const keyMatch = keyLine ? [keyLine, keyLine.split(": ")[1]] : null;
  assert.ok(keyMatch);
  const accept = computeAcceptKey(keyMatch[1]);

  sock.emit(
    "data",
    Buffer.from(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    ),
  );
  assert.equal(client.isConnected(), true);
  assert.deepEqual(statuses, [true]);
  // One subscribe frame per topic
  const subFrames = parseWsFrames(Buffer.concat(writes.slice(1))).frames;
  assert.equal(subFrames.length, LCU_WS_TOPICS.length);

  // Send fragmented event + ping
  const payloadText = JSON.stringify([
    8,
    "OnJsonApiEvent_lol-gameflow_v1_gameflow-phase",
    { uri: "/lol-gameflow/v1/gameflow-phase", eventType: "Update", data: "ChampSelect" },
  ]);
  const f1 = makeServerFrame(payloadText.slice(0, 20), 0x1, false);
  const f2 = makeServerFrame(payloadText.slice(20), 0x0, true);
  const ping = makeServerFrame("hi", 0x9, true);
  sock.emit("data", Buffer.concat([f1, f2, ping]));

  assert.equal(events.length, 1);
  assert.equal(events[0].uri, "/lol-gameflow/v1/gameflow-phase");
  assert.equal(events[0].data, "ChampSelect");

  // Pong was written back
  const pongFrame = parseWsFrames(writes[writes.length - 1]).frames[0];
  assert.equal(pongFrame.opcode, 0xa);
  assert.equal(pongFrame.payload.toString("utf8"), "hi");

  client.syncAuth(null);
  assert.equal(client.isConnected(), false);
  assert.equal(sock.destroyed, true);
  client.close();
});

test("OCR scanRegions runs 3 card crops in parallel across worker pool and caches repeat hashes", async () => {
  const filename = require.resolve("../src/main/ocr.js");
  const context = {
    module: {},
    __dirname: path.dirname(filename),
    console,
    process,
    Buffer,
    Map,
    Set,
    Promise,
    Date,
    Math,
    require: (id) => {
      if (id === "electron") return { app: { isPackaged: false, getPath: () => os.tmpdir() }, desktopCapturer: {}, screen: {}, nativeImage: {} };
      if (id.startsWith(".")) return require(path.resolve(path.dirname(filename), id));
      return require(id);
    },
  };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), context, { filename });
  const ocr = context.module.exports;
  ocr.resetTitleHashCache();

  let active = 0;
  let maxConcurrent = 0;
  let calls = 0;
  const makeWorker = () => ({
    recognize: async (png) => {
      calls++;
      active++;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((r) => setTimeout(r, 45));
      active--;
      return { data: { text: png.toString("utf8"), confidence: 92 } };
    },
  });
  const image = {
    crop: (region) => ({
      resize: () => ({ toPNG: () => Buffer.from(region.label) }),
    }),
  };
  const regions = [{ label: "Infernal Conduit" }, { label: "Jeweled Gauntlet" }, { label: "Mystic Punch" }];
  const keys = ["1920x1080:111", "1920x1080:222", "1920x1080:333"];

  const t0 = Date.now();
  const res = await ocr.scanRegions([makeWorker(), makeWorker(), makeWorker()], image, regions, keys);
  const elapsed = Date.now() - t0;

  assert.equal(maxConcurrent, 3);
  assert.ok(elapsed < 120, `expected parallel 3-worker OCR < 120ms, got ${elapsed}ms`);
  assert.deepEqual(Array.from(res, (r) => r.text), ["Infernal Conduit", "Jeweled Gauntlet", "Mystic Punch"]);
  assert.equal(calls, 3);

  // Second scan with identical title hashes hits cache with zero Tesseract calls
  const t1 = Date.now();
  const cached = await ocr.scanRegions([makeWorker(), makeWorker(), makeWorker()], image, regions, keys);
  assert.equal(calls, 3);
  assert.ok(Date.now() - t1 < 10);
  assert.deepEqual(Array.from(cached, (r) => r.text), ["Infernal Conduit", "Jeweled Gauntlet", "Mystic Punch"]);
});

test("championPage and grades serve stale disk cache immediately and refresh in background", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-swr-"));
  const origFetch = global.fetch;
  try {
    championPage.clearCacheForTests();
    grades.clearCacheForTests();

    const champFile = path.join(tmpDir, "mayhem-data", "champion-pages", "jinx.json");
    fs.mkdirSync(path.dirname(champFile), { recursive: true });
    fs.writeFileSync(
      champFile,
      JSON.stringify({
        championId: "Jinx",
        patch: "26.23",
        slug: "jinx",
        fetchedAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
        ways: [{ name: "Old" }],
        skills: { order: ["Q", "W", "E"] },
      }),
    );

    const gradeDir = path.join(tmpDir, "mayhem-data", "aram-net");
    fs.mkdirSync(gradeDir, { recursive: true });
    fs.writeFileSync(path.join(gradeDir, "directory.json"), JSON.stringify({ time: Date.now(), value: { jinx: "222-jinx" } }));
    fs.writeFileSync(
      path.join(gradeDir, "jinx-26.24.json"),
      JSON.stringify({ time: Date.now() - 48 * 3600 * 1000, value: { oldaug: { name: "OldAug", grade: "A" } } }),
    );

    let fetchCount = 0;
    let refreshCompleted = false;
    global.fetch = async () => {
      fetchCount++;
      // Check ordering independently of disk latency or worker scheduling.
      await new Promise((resolve) => setImmediate(resolve));
      refreshCompleted = true;
      return { ok: false, status: 503, text: async () => "" };
    };

    const page = await championPage.loadChampionPage(tmpDir, { championId: "Jinx", slug: "jinx" });
    const g = await grades.loadGrades(tmpDir, "Jinx", "26.24");

    assert.equal(page.patch, "26.23");
    assert.equal(g.oldaug.grade, "A");
    assert.equal(refreshCompleted, false, "cache reads must not wait for refresh");
    assert.equal(fetchCount, 2, "both background refreshes should have started");
  } finally {
    global.fetch = origFetch;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("scoutWindow keeps BrowserWindow warm on close (hide) and destroys on explicit destroy", async () => {
  const filename = require.resolve("../src/main/scoutWindow.js");
  let created = 0;
  let panel;
  class BrowserWindow extends EventEmitter {
    constructor({ x, y, width, height }) {
      super();
      created++;
      panel = this;
      this.bounds = { x, y, width, height };
      this.visible = false;
      this.destroyed = false;
      this.webContents = { send: (_, model) => (this.model = model) };
    }
    loadFile() { return Promise.resolve(); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.visible = false; this.emit("closed"); }
    hide() { this.visible = false; }
    getBounds() { return { ...this.bounds }; }
    setBounds(rect) { this.bounds = { ...rect }; }
    isVisible() { return this.visible; }
    showInactive() { this.visible = true; }
    setIgnoreMouseEvents(ignore) { this.ignore = ignore; }
  }
  const display = () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } });
  const screen = { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: display, getDisplayMatching: display };
  const context = {
    module: {},
    __dirname: path.dirname(filename),
    setInterval: () => 1,
    clearInterval: () => {},
    require: (id) => ({
      electron: { BrowserWindow, screen },
      path,
      "../shared/scoutPanel": require("../src/shared/scoutPanel"),
      "./gameWindow": { scoutBounds: async () => null },
    })[id],
  };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), context, { filename });
  const scout = context.module.exports;

  const snap = {
    phase: "ChampSelect",
    roster: {
      blue: [{ team: "blue", championName: "Jinx", riotId: "A#NA1", solo: "Gold I", flex: "Unranked" }],
      champSelect: true,
      enemiesKnown: false,
    },
  };

  await scout.update(snap, true);
  assert.equal(created, 1);
  assert.equal(panel.visible, true);

  scout.close();
  assert.equal(panel.visible, false);
  assert.equal(panel.destroyed, false);

  await scout.update(snap, true);
  assert.equal(created, 1, "reuses warm BrowserWindow instead of recreating");
  assert.equal(panel.visible, true);

  scout.destroy();
  assert.equal(panel.destroyed, true);
});

test("tray behavior hides on close, defaults Start with Windows ON for setup installs only, and supports --tray", () => {
  assert.equal(shouldHideToTrayOnClose({ isQuitting: false, headless: false, simDesktop: false, screenshotPath: "" }), true);
  assert.equal(shouldHideToTrayOnClose({ isQuitting: true }), false);
  assert.equal(shouldHideToTrayOnClose({ headless: true }), false);
  assert.equal(shouldHideToTrayOnClose({ simDesktop: true }), false);

  assert.equal(defaultStartWithWindows("setup"), true);
  assert.equal(defaultStartWithWindows("portable"), false);
  assert.equal(defaultStartWithWindows("dev"), false);

  assert.equal(resolveStartWithWindows(null, "setup"), true);
  assert.equal(resolveStartWithWindows(false, "setup"), false);
  assert.equal(resolveStartWithWindows(true, "portable"), true);

  assert.equal(shouldStartHidden(["MayhemNotes.exe", "--tray"]), true);
  assert.equal(shouldStartHidden(["MayhemNotes.exe"]), false);

  assert.deepEqual(loginItemOptions(true), { openAtLogin: true, args: ["--tray"] });
  assert.deepEqual(loginItemOptions(false), { openAtLogin: false, args: [] });

  const norm = normalizeSettings({});
  assert.equal(norm.startWithWindows, null);
  assert.equal(publicSettings(norm, "setup").startWithWindows, true);
  assert.equal(publicSettings(norm, "portable").startWithWindows, false);
  assert.equal(publicSettings(normalizeSettings({ startWithWindows: false }), "setup").startWithWindows, false);
});

test("liveMatch fast in-game poll with WS connected skips redundant LCU HTTP calls", async () => {
  let regionCalls = 0;
  let gameflowCalls = 0;
  let champSelectCalls = 0;
  let liveCalls = 0;

  const match = createLiveMatch({
    catalog: { champions: [{ championId: "Jinx", name: { en: "Jinx" }, numericId: 222 }] },
    findClientAuth: async () => ({ port: 1234, password: "pw" }),
    readRegion: async () => {
      regionCalls++;
      return { region: "NA" };
    },
    readGameflow: async () => {
      gameflowCalls++;
      return { phase: "InProgress", gameData: { gameId: 99, queue: { id: 2400, gameMode: "KIWI", mapId: 12 } } };
    },
    readChampSelect: async () => {
      champSelectCalls++;
      return null;
    },
    fetchLivePayload: async () => {
      liveCalls++;
      return {
        gameData: { gameMode: "KIWI", gameTime: 120 },
        activePlayer: { summonerName: "Matt#NA1", level: 3, currentGold: 500, abilities: {} },
        allPlayers: [{ summonerName: "Matt#NA1", championName: "Jinx", team: "ORDER", items: [], scores: {} }],
      };
    },
  });

  // First poll fetches region + gameflow + live
  await match.poll({ wsConnected: true });
  assert.equal(regionCalls, 1);
  assert.equal(gameflowCalls, 1);
  assert.equal(liveCalls, 1);

  // Second poll within 3s while in-game with WS skips region, gameflow, and champSelect
  await match.poll({ wsConnected: true });
  assert.equal(regionCalls, 1);
  assert.equal(gameflowCalls, 1);
  assert.equal(champSelectCalls, 1);
  assert.equal(liveCalls, 2);
});
