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
  const contribution = container.querySelector(".history-contribution");
  assert.match(contribution.textContent, /Kill participation50.0% · 9 of 18 team kills/);
  assert.match(contribution.textContent, /Champion damage share30.0%/);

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
