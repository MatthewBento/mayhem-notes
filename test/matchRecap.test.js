"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after } = require("node:test");
const { createElement, act } = require("react");
const { createRoot } = require("react-dom/client");
const { Window } = require("happy-dom");
const { rolldown } = require("rolldown");

const {
  isIgnoredRecapItem,
  diffItemSnapshots,
  createRecapTracker,
  normalizeRecapTimeline,
  formatGameTime,
} = require("../src/shared/matchRecap");
const { createMatchRecorder } = require("../src/main/matchRecorder");
const { normalizeLocalMatch } = require("../src/shared/localHistory");

let HistoryMatch;
const priorWindow = global.window;
const priorDocument = global.document;
const priorAct = global.IS_REACT_ACT_ENVIRONMENT;

before(async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const bundle = await rolldown({
    input: "src/renderer/desktop-app/App.jsx",
    platform: "node",
    external: [/^react($|\/)/, "lucide-react"],
    plugins: [{
      name: "expose-history-match-recap",
      transform(code, id) {
        if (id.endsWith("App.jsx")) return `${code}\nexport { HistoryMatch };`;
      },
    }],
  });
  const { output } = await bundle.generate({ format: "cjs", exports: "named" });
  const mod = { exports: {} };
  new Function("module", "exports", "require", output[0].code)(mod, mod.exports, require);
  HistoryMatch = mod.exports.HistoryMatch;
  await bundle.close();
});

after(() => {
  if (priorAct === undefined) delete global.IS_REACT_ACT_ENVIRONMENT;
  else global.IS_REACT_ACT_ENVIRONMENT = priorAct;
  if (priorWindow) global.window = priorWindow;
  else delete global.window;
  if (priorDocument) global.document = priorDocument;
  else delete global.document;
});

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-recap-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("ignores consumables, wards, and trinket slot while keeping real items", () => {
  assert.equal(isIgnoredRecapItem({ id: 2003, name: "Health Potion", slot: 0 }), true);
  assert.equal(isIgnoredRecapItem({ id: 2055, name: "Control Ward", slot: 1 }), true);
  assert.equal(isIgnoredRecapItem({ id: 2140, name: "Elixir of Wrath", slot: 2 }), true);
  assert.equal(isIgnoredRecapItem({ id: 2052, name: "Poro-Snax", slot: 6 }), true);
  assert.equal(isIgnoredRecapItem({ id: 3340, name: "Stealth Ward", slot: 6 }), true);
  assert.equal(isIgnoredRecapItem({ id: 9999, name: "Custom Trinket", slot: 6 }), true);
  assert.equal(isIgnoredRecapItem({ id: 9998, name: "Mystery Potion", slot: 0 }), true);

  assert.equal(isIgnoredRecapItem({ id: 3082, name: "Warden's Mail", slot: 0 }), false);
  assert.equal(isIgnoredRecapItem({ id: 2051, name: "Guardian's Horn", slot: 0 }), false);
  assert.equal(isIgnoredRecapItem({ id: 3089, name: "Rabadon's Deathcap", slot: 1 }), false);
});

test("diffItemSnapshots computes added and removed items and ignores consumables", () => {
  const prev = [
    { id: 1058, name: "Needlessly Large Rod", slot: 0, count: 1 },
    { id: 2003, name: "Health Potion", slot: 1, count: 2 },
  ];
  const same = [
    { id: 1058, name: "Needlessly Large Rod", slot: 0, count: 1 },
    { id: 2055, name: "Control Ward", slot: 2, count: 1 },
  ];
  assert.equal(diffItemSnapshots(prev, same), null);

  const upgraded = [
    { id: 3089, name: "Rabadon's Deathcap", slot: 0, count: 1 },
    { id: 3020, name: "Sorcerer's Shoes", slot: 1, count: 1 },
  ];
  assert.deepEqual(diffItemSnapshots(prev, upgraded), {
    added: [
      { id: 3020, name: "Sorcerer's Shoes" },
      { id: 3089, name: "Rabadon's Deathcap" },
    ],
    removed: [{ id: 1058, name: "Needlessly Large Rod" }],
  });
});

test("debounce suppresses brief inventory churn and coalesces rapid buys", () => {
  let clock = 1000;
  const tracker = createRecapTracker({ debounceMs: 2500, now: () => clock });

  // Initial empty poll
  tracker.observe({ items: [], inventoryKnown: true, taken: [], gameTime: 5 });

  // Buy then quickly undo within debounce window -> zero events
  clock += 350;
  tracker.observe({ items: [{ id: 1036, name: "Long Sword", slot: 0 }], inventoryKnown: true, taken: [], gameTime: 6 });
  clock += 700;
  tracker.observe({ items: [], inventoryKnown: true, taken: [], gameTime: 7 });
  clock += 3000;
  tracker.observe({ items: [], inventoryKnown: true, taken: [], gameTime: 10 });
  assert.deepEqual(tracker.snapshot(), []);

  // Rapid multi-buy coalesces into one build change once settled
  clock += 350;
  tracker.observe({ items: [{ id: 1036, name: "Long Sword", slot: 0 }], inventoryKnown: true, taken: [], gameTime: 12 });
  clock += 500;
  tracker.observe({
    items: [
      { id: 1036, name: "Long Sword", slot: 0 },
      { id: 1001, name: "Boots", slot: 1 },
    ],
    inventoryKnown: true,
    taken: [],
    gameTime: 13,
  });
  assert.deepEqual(tracker.snapshot(), []);
  clock += 2600;
  tracker.observe({
    items: [
      { id: 1036, name: "Long Sword", slot: 0 },
      { id: 1001, name: "Boots", slot: 1 },
    ],
    inventoryKnown: true,
    taken: [],
    gameTime: 16,
  });
  assert.deepEqual(tracker.snapshot(), [
    {
      kind: "build",
      gameTime: 13,
      added: [
        { id: 1001, name: "Boots" },
        { id: 1036, name: "Long Sword" },
      ],
      removed: [],
    },
  ]);

  // Unknown inventory poll does not look like selling all items
  clock += 3000;
  tracker.observe({ items: [], inventoryKnown: false, taken: [], gameTime: 19 });
  assert.equal(tracker.snapshot().length, 1);

  // Pending change at end of game is committed on flush()
  clock += 350;
  tracker.observe({
    items: [{ id: 3031, name: "Infinity Edge", slot: 0 }],
    inventoryKnown: true,
    taken: [],
    gameTime: 400,
  });
  const finalEvents = tracker.flush();
  assert.equal(finalEvents.length, 2);
  assert.deepEqual(finalEvents[1], {
    kind: "build",
    gameTime: 400,
    added: [{ id: 3031, name: "Infinity Edge" }],
    removed: [
      { id: 1001, name: "Boots" },
      { id: 1036, name: "Long Sword" },
    ],
  });
});

test("records augment picks in order interleaved with build changes and persists through matchRecorder", async (t) => {
  const userDataDir = tempDir(t);
  let clock = 0;
  const recorder = createMatchRecorder({
    userDataDir,
    recapDebounceMs: 2000,
    now: () => clock,
  });

  recorder.remember({
    gameId: "777001",
    gameMode: "ARAM Mayhem",
    taken: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }],
    live: {
      inGame: true,
      championName: "Jinx",
      gameTime: 35,
      inventoryKnown: true,
      items: [{ id: 3112, name: "Guardian's Orb", slot: 0 }],
      kills: 0,
      deaths: 0,
      assists: 0,
    },
  });

  clock = 2500;
  recorder.remember({
    gameId: "777001",
    gameMode: "ARAM Mayhem",
    taken: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }],
    live: {
      inGame: true,
      championName: "Jinx",
      gameTime: 38,
      inventoryKnown: true,
      items: [{ id: 3112, name: "Guardian's Orb", slot: 0 }],
      kills: 1,
      deaths: 0,
      assists: 2,
    },
  });

  clock = 5000;
  recorder.remember({
    gameId: "777001",
    gameMode: "ARAM Mayhem",
    taken: [
      { augmentId: "ethereal_weapon", name: "Ethereal Weapon" },
      { augmentId: "tap_dancer", name: "Tap Dancer" },
    ],
    live: {
      inGame: true,
      championName: "Jinx",
      gameTime: 310,
      inventoryKnown: true,
      items: [
        { id: 3112, name: "Guardian's Orb", slot: 0 },
        { id: 3031, name: "Infinity Edge", slot: 1 },
        { id: 2003, name: "Health Potion", slot: 2 },
      ],
      kills: 9,
      deaths: 3,
      assists: 12,
    },
  });

  await recorder.finish({ gameId: "777001", win: true });

  const reloaded = recorder.reload();
  assert.equal(reloaded.length, 1);
  assert.deepEqual(reloaded[0].recap, [
    { kind: "augment", gameTime: 35, augmentId: "ethereal_weapon", name: "Ethereal Weapon" },
    {
      kind: "build",
      gameTime: 35,
      added: [{ id: 3112, name: "Guardian's Orb" }],
      removed: [],
    },
    { kind: "augment", gameTime: 310, augmentId: "tap_dancer", name: "Tap Dancer" },
    {
      kind: "build",
      gameTime: 310,
      added: [{ id: 3031, name: "Infinity Edge" }],
      removed: [],
    },
  ]);

  const normalized = normalizeLocalMatch({ championName: "Jinx" });
  assert.deepEqual(normalized.recap, []);
  assert.equal(formatGameTime(310), "5:10");
  assert.deepEqual(normalizeRecapTimeline(null), []);
});

test("HistoryMatch renders compact Recap timeline when present and renders nothing when absent", async () => {
  const window = new Window();
  global.window = window;
  global.document = window.document;
  window.mayhem = { fetchHistoryGame: async () => null };

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  const matchWithRecap = {
    id: "game-1",
    championName: "Jinx",
    endedAt: Date.now(),
    duration: 940,
    win: true,
    kills: 12,
    deaths: 4,
    assists: 18,
    items: [{ id: 3031, name: "Infinity Edge" }],
    augments: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }],
    recap: [
      { kind: "augment", gameTime: 30, augmentId: "ethereal_weapon", name: "Ethereal Weapon" },
      { kind: "build", gameTime: 245, added: [{ id: 3031, name: "Infinity Edge" }], removed: [{ id: 1038, name: "B. F. Sword" }] },
      { kind: "augment", gameTime: 480, augmentId: "tap_dancer", name: "Tap Dancer" },
    ],
  };

  await act(async () => {
    root.render(createElement(HistoryMatch, { match: matchWithRecap }));
  });

  const recapEl = container.querySelector(".history-recap");
  assert.ok(recapEl, "expected .history-recap to render");
  assert.equal(recapEl.querySelector("h3").textContent, "Recap");
  const nodes = [...recapEl.querySelectorAll(".history-recap-node")];
  assert.equal(nodes.length, 3);
  assert.equal(nodes[0].classList.contains("is-augment"), true);
  assert.equal(nodes[0].querySelector(".history-recap-time").textContent, "0:30");
  assert.match(nodes[0].getAttribute("title"), /Ethereal Weapon/);
  assert.equal(nodes[1].classList.contains("is-build"), true);
  assert.equal(nodes[1].querySelector(".history-recap-time").textContent, "4:05");
  assert.equal(nodes[1].querySelectorAll(".history-recap-item.is-added").length, 1);
  assert.equal(nodes[1].querySelectorAll(".history-recap-item.is-removed").length, 1);
  assert.match(nodes[1].querySelector(".history-recap-item.is-added").getAttribute("title"), /Infinity Edge/);
  assert.match(nodes[1].querySelector(".history-recap-item.is-removed").getAttribute("title"), /B. F. Sword/);
  assert.equal(nodes[2].classList.contains("is-augment"), true);
  assert.equal(nodes[2].querySelector(".history-recap-time").textContent, "8:00");

  // Match without recap renders no .history-recap box at all
  const matchWithoutRecap = {
    id: "game-2",
    championName: "Lux",
    endedAt: Date.now(),
    duration: 720,
    win: false,
    kills: 4,
    deaths: 6,
    assists: 11,
    items: [{ id: 3089, name: "Rabadon's Deathcap" }],
    augments: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }],
    recap: [],
  };

  await act(async () => {
    root.render(createElement(HistoryMatch, { match: matchWithoutRecap }));
  });
  assert.equal(container.querySelector(".history-recap"), null);

  await act(async () => {
    root.unmount();
  });
});

test("commits an expired pending snapshot before recording the next build change across the 2.5s debounce boundary", () => {
  let clock = 0;
  const tracker = createRecapTracker({ debounceMs: 2500, now: () => clock });

  tracker.observe({ items: [], inventoryKnown: true, taken: [], gameTime: 28 });

  // Buy Long Sword at 0:29 (t=0) and hold for 2.8s at 350ms polling
  tracker.observe({ items: [{ id: 1036, name: "Long Sword", slot: 0 }], inventoryKnown: true, taken: [], gameTime: 29 });
  for (let i = 1; i <= 7; i += 1) {
    clock = i * 350; // up to 2450ms (still under 2500ms)
    tracker.observe({ items: [{ id: 1036, name: "Long Sword", slot: 0 }], inventoryKnown: true, taken: [], gameTime: 29 + Math.floor(clock / 1000) });
  }
  assert.deepEqual(tracker.snapshot(), []);

  // At 2800ms (past 2.5s boundary), next poll already has Boots added
  clock = 2800;
  tracker.observe({
    items: [
      { id: 1036, name: "Long Sword", slot: 0 },
      { id: 1001, name: "Boots", slot: 1 },
    ],
    inventoryKnown: true,
    taken: [],
    gameTime: 32,
  });

  // Long Sword at 0:29 must already be committed, and Boots at 0:32 commits on flush/next settle
  assert.deepEqual(tracker.snapshot(), [
    { kind: "build", gameTime: 29, added: [{ id: 1036, name: "Long Sword" }], removed: [] },
  ]);
  const all = tracker.flush();
  assert.deepEqual(all, [
    { kind: "build", gameTime: 29, added: [{ id: 1036, name: "Long Sword" }], removed: [] },
    { kind: "build", gameTime: 32, added: [{ id: 1001, name: "Boots" }], removed: [] },
  ]);
});

test("preserves recap timeline across temporary disconnect/reconnect for the same game ID and upserts final snapshot", async (t) => {
  const userDataDir = tempDir(t);
  let clock = 0;
  const recorder = createMatchRecorder({
    userDataDir,
    recapDebounceMs: 2500,
    now: () => clock,
  });

  // Early game up to 30s, then temporary disconnect triggers finish()
  recorder.remember({
    gameId: "888001",
    gameMode: "ARAM Mayhem",
    taken: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }],
    live: {
      inGame: true,
      championName: "Jinx",
      gameTime: 30,
      inventoryKnown: true,
      items: [{ id: 1036, name: "Long Sword", slot: 0 }],
      kills: 1,
      deaths: 0,
      assists: 0,
    },
  });
  await recorder.finish({ gameId: "888001", win: null });
  assert.equal(recorder.reload()[0].duration, 30);

  // Reconnect to the same game ID and play until 60s
  clock = 30000;
  recorder.remember({
    gameId: "888001",
    gameMode: "ARAM Mayhem",
    taken: [
      { augmentId: "ethereal_weapon", name: "Ethereal Weapon" },
      { augmentId: "tap_dancer", name: "Tap Dancer" },
    ],
    live: {
      inGame: true,
      championName: "Jinx",
      gameTime: 60,
      inventoryKnown: true,
      items: [
        { id: 1036, name: "Long Sword", slot: 0 },
        { id: 1001, name: "Boots", slot: 1 },
      ],
      kills: 4,
      deaths: 1,
      assists: 3,
    },
  });
  await recorder.finish({ gameId: "888001", win: true });

  const finalRows = recorder.reload();
  assert.equal(finalRows.length, 1);
  assert.equal(finalRows[0].duration, 60);
  assert.equal(finalRows[0].win, true);
  assert.equal(finalRows[0].kills, 4);
  assert.deepEqual(finalRows[0].recap, [
    { kind: "augment", gameTime: 30, augmentId: "ethereal_weapon", name: "Ethereal Weapon" },
    { kind: "build", gameTime: 30, added: [{ id: 1036, name: "Long Sword" }], removed: [] },
    { kind: "augment", gameTime: 60, augmentId: "tap_dancer", name: "Tap Dancer" },
    { kind: "build", gameTime: 60, added: [{ id: 1001, name: "Boots" }], removed: [] },
  ]);
});
