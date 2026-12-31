"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { before, after } = require("node:test");
const { createElement } = require("react");
const { createRoot } = require("react-dom/client");
const { act } = require("react-dom/test-utils");
const { Window } = require("happy-dom");
const { rolldown } = require("rolldown");

let HistoryMatch;

const priorWindow = global.window;
const priorDocument = global.document;

before(async () => {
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
        damagePct: 100,
        items: [{ id: 3089 }],
        augments: [],
      }],
    },
    enemy: { win: false, players: [] },
    maxDamage: 18000,
  };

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

  await act(async () => {
    root.unmount();
  });
});