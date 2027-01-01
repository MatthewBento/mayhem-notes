const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement, act } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { rolldown } = require("rolldown");
const { Window } = require("happy-dom");
const { compactRank } = require("../src/shared/rankDisplay");

let window, root, container, Leaderboards, App;

async function bundle(input) {
  const b = await rolldown({
    input,
    platform: "node",
    external: [/^react($|\/)/, "lucide-react"],
    plugins: [{
      name: "expose-players",
      transform(code, id) {
        if (id.replace(/\\/g, "/").endsWith("/App.jsx")) return code + "\nexport { PlayersView };";
      },
    }],
  });
  try {
    const { output } = await b.generate({ format: "cjs", exports: "named" });
    const mod = { exports: {} };
    new Function("module", "exports", "require", output[0].code)(mod, mod.exports, require);
    return mod.exports;
  } finally {
    await b.close();
  }
}

const data = { patch: "26.24", sources: ["test"] };
for (const tab of ["champions", "augments", "items", "builds"]) {
  data[tab] = Array.from({ length: 5 }, (_, i) => ({
    slug: tab + i,
    id: tab + i,
    gameItemId: String(i + 1),
    name: tab + " entry " + (i + 1),
    championName: tab + " entry " + (i + 1),
    rank: i + 1,
    tier: i < 3 ? "S" : "A",
    role: "Mage",
    rarity: "gold",
    category: "Legendary",
    buildType: "AP",
    cost: 3000 + i,
    winRate: tab === "augments" ? null : [54, 55, 48, 52, null][i],
    pickRate: 10 - i,
    games: i === 1 ? null : 1000 * (i + 1),
    topChampions: [{ slug: "lux", name: "Lux", iconUrl: "https://example.com/lux.png" }],
    items: [{ gameItemId: "1", name: "Core item", iconUrl: "https://example.com/item.png" }],
  }));
}

before(async () => {
  [App, { default: Leaderboards }] = await Promise.all([
    bundle(require.resolve("../src/renderer/desktop-app/App.jsx")),
    bundle(require.resolve("../src/renderer/desktop-app/Leaderboards.jsx")),
  ]);
  window = new Window({ url: "http://localhost/" });
  for (const key of ["window", "document", "navigator", "HTMLElement", "Node", "Event", "MouseEvent", "requestAnimationFrame", "cancelAnimationFrame"]) {
    Object.defineProperty(global, key, {
      configurable: true,
      writable: true,
      value: key === "window" ? window : window[key],
    });
  }
  global.IS_REACT_ACT_ENVIRONMENT = true;
  for (const key of ["requestAnimationFrame", "cancelAnimationFrame"]) {
    if (typeof window[key] === "function") global[key] = window[key].bind(window);
  }
  window.mayhem = {
    loadLeaderboards: async () => data,
    refreshLeaderboards: async () => data,
    onLeaderboardsUpdate: () => () => {},
  };
  container = window.document.createElement("div");
  window.document.body.appendChild(container);
  const { createRoot } = require("react-dom/client");
  root = createRoot(container);
});

after(async () => {
  if (root) await act(async () => root.unmount());
  if (window) await window.happyDOM.close();
});

test("compact ranks prefer Solo, fall back to Flex, and preserve both queues in the tooltip", () => {
  const solo = compactRank({ solo: "Platinum III 97 LP", flex: "Diamond IV 53 LP", soloWins: 42, soloLosses: 35 });
  assert.equal(solo.label, "P3 97 LP");
  assert.equal(solo.tier, "platinum");
  assert.equal(solo.title, "Solo/Duo: Platinum III 97 LP (42W–35L)\nFlex: Diamond IV 53 LP");
  const flex = compactRank({ solo: "Unranked", flex: "Gold II 18 LP" });
  assert.equal(flex.label, "G2 18 LP");
  assert.equal(flex.queue, "Flex");
  assert.equal(compactRank({ solo: "Unranked", flex: "Unranked" }).label, "Unranked");
  assert.equal(compactRank({}).label, "—");
  assert.equal(compactRank({ solo: "Master 128 LP" }).label, "Master");
  assert.equal(compactRank({ solo: "Grandmaster 300 LP" }).label, "GM");
  assert.equal(compactRank({ solo: "Challenger 500 LP" }).label, "Challenger");
});

test("compact ranks never reveal hidden or anonymous players", () => {
  for (const flags of [{ hidden: true }, { anonymous: true }, { solo: "Hidden" }]) {
    const result = compactRank({ solo: "Diamond I 20 LP", flex: "Gold I 5 LP", ...flags });
    assert.equal(result.ranked, false);
    assert.doesNotMatch(JSON.stringify(result), /Diamond|Gold/);
  }
  const html = renderToStaticMarkup(createElement(App.PlayersView, { roster: {
    inGame: true,
    blue: [
      { team: "blue", championName: "Lux", solo: "Emerald IV 55 LP", flex: "Unranked" },
      { team: "blue", championName: "Ahri", solo: "Unranked", flex: "Silver I 10 LP" },
      { team: "blue", championName: "Mel", solo: "Unranked", flex: "Unranked" },
    ],
    red: [],
  } }));
  const doc = new window.DOMParser().parseFromString(html, "text/html");
  const ranks = [...doc.querySelectorAll(".scout-cell-rank")];
  assert.equal(ranks.length, 3);
  assert.equal(ranks[0].textContent, "E455 LP");
  assert.equal(ranks[1].textContent, "S110 LPFlex");
  assert.equal(ranks[2].textContent, "Unranked");
  assert.equal(ranks[0].querySelectorAll("svg.rank-emblem").length, 1);
  assert.equal(ranks[2].querySelectorAll("svg").length, 0);
});

async function click(element) {
  assert.ok(element, "expected an element to click");
  await act(async () => { element.click(); });
}

test("all leaderboard tabs show top entries, dense rows, sorting, filtering, and build details", async () => {
  await act(async () => { root.render(createElement(Leaderboards)); });
  for (const [tab, label] of [["champions", "Champions"], ["augments", "Augments"], ["items", "Items"], ["builds", "Builds"]]) {
    const button = [...container.querySelectorAll('[role="tab"]')].find((el) => el.textContent.startsWith(label));
    await click(button);
    const rows = [...container.querySelectorAll(".lb-row")];
    assert.equal(rows.length, 5, tab);
    assert.equal(container.querySelectorAll(".lb-top-card").length, 3, tab);
    const heads = [...container.querySelectorAll(".lb-thead")];
    assert.equal(heads[0].children.length, rows[0].children.length, tab);
    assert.equal(rows[0].classList.contains("tier-s"), true);
    if (tab !== "champions") assert.ok(rows[0].querySelector(".lb-entity .lb-icon-strip img"), tab);
    if (tab === "builds") {
      await click(rows[0]);
      assert.match(container.querySelector(".lb-build-drawer").textContent, /Core item/);
      await click(container.querySelector(".lb-row"));
      assert.equal(container.querySelector(".lb-build-drawer"), null);
    }
  }

  await click([...container.querySelectorAll('[role="tab"]')].find((el) => el.textContent.startsWith("Champions")));
  await click([...container.querySelectorAll(".lb-head-copy-0 button")].find((el) => el.textContent.includes("Win rate")));
  assert.match(container.querySelector(".lb-row").textContent, /champions entry 2/);
  const low = [...container.querySelectorAll(".lb-row")].find((el) => el.textContent.includes("48.0%"));
  assert.ok(parseFloat(low.querySelector(".lb-wr-fill").style.left) < 50);

  await click([...container.querySelectorAll(".lb-chip-tier")].find((el) => el.textContent === "A"));
  assert.equal(container.querySelectorAll(".lb-row").length, 2);
  assert.equal(container.querySelectorAll(".lb-top-card").length, 0);
  await click([...container.querySelectorAll(".lb-filter-group button")].find((el) => el.textContent === "Tank"));
  assert.match(container.querySelector(".lb-empty").textContent, /No champions match/);
  await click([...container.querySelectorAll(".lb-empty button")].find((el) => el.textContent === "Clear filters"));
  assert.equal(container.querySelectorAll(".lb-row").length, 5);
});
