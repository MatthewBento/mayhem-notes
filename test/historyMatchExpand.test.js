"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { before, after } = require("node:test");
const { createElement, act } = require("react");
const { createRoot } = require("react-dom/client");
const { Window } = require("happy-dom");
const { rolldown } = require("rolldown");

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
      name: "expose-history-match",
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

function toggleDetails(window, details, open) {
  details.open = open;
  details.dispatchEvent(new window.Event("toggle", { bubbles: true }));
}

test("history row loads after open, ignores stale responses when closed, and retries on reopen", async () => {
  const window = new Window();
  global.window = window;
  global.document = window.document;

  let calls = 0;
  const gates = [];
  const detail = {
    ally: {
      win: true,
      players: [{
        championPortraitId: "Lux",
        championName: "Lux",
        riotId: "You#NA1",
        you: true,
        kills: 2,
        deaths: 1,
        assists: 7,
        damage: 18000,
        championDamage: 18000,
        damagePct: 100,
        items: [{ id: 3089 }],
        augments: [],
      }],
    },
    enemy: { win: false, players: [] },
    maxDamage: 18000,
  };

  for (let i = 0; i < 4; i++) {
    detail.ally.players.push({ ...detail.ally.players[0], you: false, kills: 4, championDamage: 10500 });
  }
  global.window.mayhem = {
    fetchHistoryGame: async () => {
      calls += 1;
      await new Promise((resolve) => gates.push(resolve));
      return { detail, source: "test" };
    },
  };

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const match = {
    id: "row-expand",
    gameId: "44001",
    championId: "Lux",
    championName: "Lux",
    win: true,
    kills: 2,
    deaths: 1,
    assists: 7,
  };

  await act(async () => {
    root.render(createElement(HistoryMatch, { match }));
  });

  const details = container.querySelector("details");
  assert.ok(details);

  await act(async () => {
    toggleDetails(window, details, true);
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  assert.match(container.textContent, /Loading match from League client/);
  assert.equal(calls, 1);

  await act(async () => {
    toggleDetails(window, details, false);
    gates[0]();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.doesNotMatch(container.textContent, /You#NA1/);

  await act(async () => {
    toggleDetails(window, details, true);
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  assert.equal(calls, 2);
  assert.match(container.textContent, /Loading match from League client/);

  await act(async () => {
    gates[1]();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.match(container.textContent, /You#NA1/);
  assert.equal(container.querySelector(".history-contribution"), null);
  assert.doesNotMatch(container.textContent, /Kill participation|Champion damage share/i);
  assert.equal(container.querySelectorAll(".history-board-row").length, 5);

  await act(async () => {
    root.unmount();
  });
});
test("history row retries partial snapshots on reopen and keeps the saved board meanwhile", async () => {
  const window = new Window();
  global.window = window;
  global.document = window.document;

  const player = (championName, riotId, you = false) => ({
    championPortraitId: championName,
    championName,
    riotId,
    you,
    kills: 2,
    deaths: 1,
    assists: 7,
    damage: 100,
    damagePct: 100,
    items: [],
    augments: [],
  });
  const partial = {
    partial: true,
    ally: { win: true, players: [player("Lux", "Saved#NA1", true)] },
    enemy: { win: false, players: [] },
  };
  const full = {
    ally: { win: true, players: [player("Lux", "Full#NA1", true)] },
    enemy: { win: false, players: [] },
  };
  const pending = [];
  global.window.mayhem = {
    fetchHistoryGame: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const match = {
    id: "row-partial",
    gameId: "44002",
    championId: "Lux",
    championName: "Lux",
    win: true,
    scoreboard: [{ championName: "Lux", riotId: "", side: "ally", you: true }],
  };
  const settle = async (fn) => {
    await act(async () => {
      if (fn) fn();
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
  };

  try {
    await act(async () => {
      root.render(createElement(HistoryMatch, { match }));
    });
    const details = container.querySelector("details");
    const toggle = (open) => settle(() => toggleDetails(window, details, open));

    await toggle(true);
    assert.equal(pending.length, 1);
    assert.ok(container.querySelector(".history-scoreboard"));
    await settle(() => pending[0].resolve({ detail: partial, source: "fallback" }));
    assert.match(container.textContent, /Saved#NA1/);
    assert.equal(pending.length, 1);

    await toggle(false);
    await toggle(true);
    assert.equal(pending.length, 2);
    assert.match(container.textContent, /Saved#NA1/);
    await settle(() => pending[1].reject(new Error("offline")));
    assert.match(container.textContent, /Saved#NA1/);
    assert.equal(pending.length, 2);

    await settle(() => container.querySelector(".history-retry").click());
    assert.equal(details.open, true);
    assert.equal(container.querySelector(".history-retry"), null);
    assert.equal(pending.length, 3);
    assert.match(container.textContent, /Saved#NA1/);
    await settle(() => pending[2].resolve({ detail: partial, source: "fallback" }));
    assert.equal(pending.length, 3);

    await toggle(false);
    await toggle(true);
    assert.equal(pending.length, 4);
    assert.match(container.textContent, /Saved#NA1/);
    await settle(() => pending[3].resolve({ detail: full, source: "lcu" }));
    assert.match(container.textContent, /Full#NA1/);
    assert.doesNotMatch(container.textContent, /Saved#NA1/);
    assert.equal(container.querySelector(".history-retry"), null);

    await toggle(false);
    await toggle(true);
    assert.equal(pending.length, 4);
    assert.match(container.textContent, /Full#NA1/);
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});

test("history header shows adjacent KDA and ratio, items, and no build name or contribution cards", async () => {
  const window = new Window();
  global.window = window;
  global.document = window.document;
  const players = Array.from({ length: 10 }, (_, i) => ({
    championName: i === 0 ? "Jinx" : "Lux",
    side: i < 5 ? "ally" : "enemy",
    you: i === 0,
    kills: 4,
    deaths: 2,
    assists: 6,
    damage: 1000,
    championDamage: 1000,
  }));
  const match = {
    id: "header",
    championId: "Jinx",
    championName: "Jinx",
    gameMode: "ARAM Mayhem",
    endedAt: 1700000000000,
    duration: 812,
    win: true,
    kills: 4,
    deaths: 2,
    assists: 6,
    damage: 1000,
    funBuildName: "AD · The Collector",
    items: [{ id: 6672, name: "Kraken Slayer" }, { id: 3031, name: "Infinity Edge" }],
    scoreboard: players,
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(HistoryMatch, { match })));
    const summary = container.querySelector("summary.history-row");
    assert.doesNotMatch(summary.textContent, /The Collector|AD ·/);
    assert.equal(summary.querySelector(".history-champion").textContent, "Jinx");
    assert.equal(summary.querySelector(".history-result").textContent, "Win");
    assert.match(summary.querySelector(".history-meta").textContent, /ARAM Mayhem.*13:32/);
    assert.ok(summary.querySelector("time.history-date"));

    const kda = summary.querySelector(".history-stats > .history-summary-kda");
    assert.equal(summary.querySelector(".history-summary-label"), null);
    assert.equal(kda.getAttribute("aria-label"), "KDA 4 / 2 / 6");
    assert.equal(kda.textContent, "4/2/6");
    assert.equal(kda.querySelector(".history-kda-deaths").textContent, "2");
    const items = summary.querySelector(".history-items");
    assert.ok(summary.querySelector(".history-stats").compareDocumentPosition(items) & 4, "KDA block comes before the items");
    assert.ok(summary.children[2].classList.contains("history-stats"));
    assert.equal(summary.children[3], items);
    assert.ok(summary.children[4].classList.contains("history-arrow"));
    const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "../src/renderer/desktop-app/styles.css"), "utf8");
    assert.match(css, /\.history-row\s*\{[^}]*grid-template-columns:\s*46px\s+minmax\(170px, 230px\)\s+188px\s+minmax\(0, 1fr\)\s+224px\s+16px;/);
    assert.match(css, /\.history-stats\s*\{[^}]*grid-column: 3;/);
    assert.match(css, /\.history-row \.history-items\s*\{[^}]*grid-column: 5;/);
    assert.match(css, /\.history-arrow\s*\{[^}]*grid-column: 6;/);
    assert.equal(summary.querySelector(".history-summary-ratio").textContent, "5.00 ratio");
    assert.equal(summary.querySelector(".history-summary-damage").textContent, "Damage 1,000");
    assert.deepEqual([...summary.querySelectorAll(".history-items [role='img']")].map(el => el.getAttribute("aria-label")), ["Kraken Slayer", "Infinity Edge"]);

    const details = container.querySelector("details");
    await act(async () => toggleDetails(window, details, true));
    assert.equal(container.querySelectorAll(".history-board-row").length, 10);
    assert.equal(container.querySelector(".history-contribution"), null);
    assert.doesNotMatch(container.textContent, /Kill participation|Champion damage share/i);

    await act(async () => root.render(createElement(HistoryMatch, { match: { ...match, scoreboard: [], augments: [], deaths: 0, damage: 0 } })));
    assert.equal(container.querySelector(".history-summary-ratio").textContent, "Perfect");
    assert.equal(container.querySelector(".history-summary-damage").textContent, "Damage 0");
    assert.doesNotMatch(container.textContent, /The Collector/);
  } finally {
    await act(async () => root.unmount());
    global.window = priorWindow;
    global.document = priorDocument;
  }
});
