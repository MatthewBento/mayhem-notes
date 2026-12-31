"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const readRenderer = file => fs.readFileSync(path.join(__dirname, "../src/renderer", file), "utf8");

test("overlay color schemes stay inside the two floating surfaces and preserve card geometry", () => {
  const theme = readRenderer("theme.css");
  const overlay = readRenderer("overlay.css");
  assert.match(readRenderer("overlay.html"), /<html[^>]+class="game-overlay"/);
  assert.match(theme, /:root:not\(\.game-overlay\), \.game-overlay :is\(#notes, #death-shop\)/);
  assert.match(overlay, /html, body\s*\{[^}]*background: transparent;[^}]*pointer-events: none;/);
  assert.match(overlay, /\.note \{[^}]*width: 250px;[^}]*height: 56px;[^}]*box-sizing: border-box;/);
  assert.match(overlay, /#death-shop \{[^}]*pointer-events: none;/);
  assert.doesNotMatch(overlay, /pointer-events:\s*auto/);
});

test("desktop switches guide and team layouts with the width left by the rail", () => {
  const css = readRenderer("desktop-app/styles.css");
  const width = selector => Number(css.split(selector + " {")[1].match(/width: (\d+)px/)[1]);
  const expanded = width(".sidebar");
  const collapsed = width(".app-shell.sidebar-collapsed .sidebar");
  assert.ok(collapsed < expanded);
  assert.match(css, /\.main \{[^}]*container: workspace \/ inline-size/);
  for (const layout of ["guide-layout", "lobby-teams"]) {
    const rule = css.match(new RegExp("@container workspace \\(max-width: (\\d+)px\\) \\{\\s*\\." + layout + " \\{ grid-template-columns: 1fr;"));
    assert.ok(rule, layout);
    const breakpoint = Number(rule[1]);
    assert.ok(1040 - expanded <= breakpoint);
    assert.ok(1360 - expanded > breakpoint);
    assert.ok(1360 - collapsed > breakpoint);
  }
});

test("two team tables have room for all four columns even at the layout breakpoint", () => {
  const css = readRenderer("desktop-app/styles.css");
  const split = Number(css.match(/max-width: (\d+)px\) \{\s*\.lobby-teams \{/)[1]);
  const gutter = Number(css.match(/--gutter: clamp\([^)]*, (\d+)px\)/)[1]);
  const gap = Number(css.match(/\.lobby-teams \{[^}]*gap: (\d+)px/)[1]);
  const compact = Number(css.match(/@container team-panel \(max-width: (\d+)px/)[1]);
  const grid = css.split(".scout-panel-grid {")[1].split("}")[0];
  const widths = [...grid.match(/grid-template-columns: ([^;]+)/)[1].matchAll(/(\d+)px/g)];
  assert.equal(widths.length, 4);
  const columns = widths.reduce((sum, [, width]) => sum + Number(width), 0);
  const padding = Number(grid.match(/padding: \d+px (\d+)px/)[1]);
  const spacing = Number(grid.match(/gap: \d+px (\d+)px/)[1]);
  assert.ok(columns + 2 * padding + 3 * spacing <= compact);
  assert.ok((split - 2 * gutter - gap) / 2 - 2 >= compact);
  assert.match(css, /\.scout-badge-line \{[^}]*grid-column: 1 \/ -1;[^}]*flex-wrap: wrap/);
});

test("picker labels each card and keeps mark and nudge actions available", () => {
  const html = readRenderer("picker.html");
  for (const [i, label] of ["Left", "Middle", "Right"].entries()) {
    assert.ok(html.includes('<label>' + label + '<input id="card-' + i + '"'));
    assert.ok(html.includes('data-mark="' + i + '"'));
  }
  assert.equal(html.match(/data-nudge=/g).length, 4);
});

function renderer(localStorage = new Map()) {
  const dataset = {};
  const view = {
    document: { documentElement: { dataset } },
    localStorage: {
      getItem: key => localStorage.get(key),
      setItem: (key, value) => localStorage.set(key, value),
    },
    addEventListener(type, listener) {
      assert.equal(type, "storage");
      this.storage = listener;
    },
  };
  return { view, dataset };
}

test("appearance defaults to Classic with OS changes enabled and restores independent choices", async () => {
  const { initializeAppearance, setAppearance } = await import("../src/renderer/appearance.mjs");
  const storage = new Map();
  const { view, dataset } = renderer(storage);
  initializeAppearance(view);
  assert.deepEqual(dataset, { theme: "classic", mode: "system" });
  for (const theme of ["rift", "classic"]) {
    for (const mode of ["light", "dark", "system"]) {
      setAppearance({ theme, mode }, view);
      const reopened = renderer(storage);
      initializeAppearance(reopened.view);
      assert.deepEqual(reopened.dataset, { theme, mode });
      assert.deepEqual(dataset, reopened.dataset);
    }
  }
});

test("other windows sync preferences, ignore unrelated keys and recover from invalid data", async () => {
  const { initializeAppearance } = await import("../src/renderer/appearance.mjs");
  const { view, dataset } = renderer();
  initializeAppearance(view);
  const key = "mayhem.appearance";
  view.storage({ key, newValue: "rift/light" });
  view.storage({ key: "sidebar", newValue: "1" });
  assert.deepEqual(dataset, { theme: "rift", mode: "light" });
  view.storage({ key, newValue: "bad/dark" });
  assert.deepEqual(dataset, { theme: "classic", mode: "dark" });
  view.storage({ key: null, newValue: null });
  assert.deepEqual(dataset, { theme: "classic", mode: "system" });
});

test("blocked storage still allows session-only changes", async () => {
  const { initializeAppearance, setAppearance } = await import("../src/renderer/appearance.mjs");
  const { view, dataset } = renderer();
  Object.defineProperty(view, "localStorage", { get() { throw Error("unavailable"); } });
  initializeAppearance(view);
  setAppearance({ theme: "rift", mode: "system" }, view);
  assert.deepEqual(dataset, { theme: "rift", mode: "system" });
});

test("text and action colors meet 4.5:1 contrast on both themes in light and dark modes", () => {
  const css = fs.readFileSync(path.join(__dirname, "../src/renderer/theme.css"), "utf8");
  const luminance = hex => hex.match(/../g).reduce((sum, pair, i) => {
    const c = parseInt(pair, 16) / 255;
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][i];
  }, 0);
  const colors = {};
  const palettes = css.split(/:root[^\n]*data-theme="rift"[^\n]*\{/);
  assert.equal(palettes.length, 2);
  for (const block of palettes) {
    for (const [, name, light, dark] of block.matchAll(/--([a-z-]+): light-dark\(#(\w{6}), #(\w{6})\)/g)) {
      colors[name] = [luminance(light), luminance(dark)];
    }
    for (const i of [0, 1]) {
      for (const text of ["ink", "copy", "secondary", "brand", "positive", "negative", "info", "purple", "subtle", "amber", "bronze", "companion"]) {
        for (const bg of ["canvas-bg", "surface", "rail", "raised"]) {
          const a = colors[text][i], b = colors[bg][i];
          const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          assert.ok(contrast >= 4.5, text + " on " + bg + " measured " + contrast);
        }
      }
    }
  }
});
