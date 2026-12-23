"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { cardFrames } = require("../src/shared/cardFrames");
const { overlayPillAnchor, pillsSitAboveCards, SIM_CARD_TOP } = require("../src/shared/overlayLayout");
const { pillSubtitle, displayGrade, compactCallout } = require("../src/shared/overlayPills");
const {
  overlayWindowOptions,
  overlayIgnoreMouseEvents,
  boundsEqual,
  shouldApplyBounds,
  clickThroughExStyle,
  WIN_CLICKTHROUGH_STYLES,
} = require("../src/shared/overlayWindow");
const {
  ocrDelayMs,
  shouldPrefetchChampion,
  shouldScanOffer,
  regionFingerprint,
  fingerprintsMatch,
  emptyOffer,
  WATCH_MS,
  IDLE_MS,
} = require("../src/shared/offerDetect");
const { overlayShouldShow } = require("../src/shared/overlayView");

const root = path.join(__dirname, "..");

test("overlay pills sit above the three augment cards and stay centered", () => {
  const frame = { top: 0.18, bottom: 0.62, center: 0.5, pitch: 0.16 };
  const anchor = overlayPillAnchor({
    frame,
    windowWidth: 1920,
    windowHeight: 1080,
    stage: { scale: 1, x: 0, y: 0 },
    nudge: { x: 0, y: 0 },
  });
  assert.equal(anchor.above, true);
  assert.equal(anchor.left, 960);
  assert.equal(anchor.top, 0.18 * 1080);
  assert.ok(pillsSitAboveCards(anchor, frame.top * 1080));
  assert.ok(anchor.top < frame.bottom * 1080);
  const nudged = overlayPillAnchor({
    frame,
    windowWidth: 1920,
    windowHeight: 1080,
    stage: { scale: 1, x: 0, y: 0 },
    nudge: { x: 8, y: -8 },
  });
  assert.equal(nudged.left, 968);
  assert.equal(nudged.top, 0.18 * 1080 - 8);
  const sim = overlayPillAnchor({ frame: null, nudge: { x: 0, y: 0 } });
  assert.equal(sim.top, SIM_CARD_TOP);
  assert.equal(sim.above, true);
});

test("card frames report the top rim so notes can sit above the cards", () => {
  const width = 938, height = 620;
  const bitmap = Buffer.alloc(width * height * 4);
  for (const x of [60, 356, 652]) {
    for (let y = 58; y < 70; y++) {
      bitmap.fill(255, (y * width + x) * 4, (y * width + (x + 225)) * 4);
    }
  }
  const frame = cardFrames(bitmap, width, height);
  assert.ok(frame);
  assert.ok(frame.top > 0 && frame.top < 0.2);
  assert.ok(frame.top < frame.bottom);
  assert.ok(frame.regions[0].y > frame.top * height);
});

test("pill copy matches the compact top-pick and pick-rate lines", () => {
  const top = pillSubtitle({
    best: true,
    appearance: "21.31%",
    pickRate: 30.33,
  }, "Evelynn");
  assert.equal(top.topPick, true);
  assert.equal(top.detail, "21.31% on Evelynn.");
  const other = pillSubtitle({ best: false, pickRate: 8.23, appearance: "4%" }, "Evelynn");
  assert.equal(other.topPick, false);
  assert.equal(other.detail, "Picked in 8.23% of games.");
  assert.equal(displayGrade({ grade: "S" }), "S");
  assert.equal(displayGrade({}), "—");
  assert.equal(compactCallout({ funBuild: { titles: ["On-Hit"] } }), "Fun build");
  assert.equal(compactCallout({ destiny: { name: "Shadowflame" } }), "Shadowflame");
});

test("overlay window is click-through, unfocusable, and never forwards mouse events", () => {
  const options = overlayWindowOptions({ sim: false, width: 1920, height: 1080 });
  assert.equal(options.focusable, false);
  assert.equal(options.skipTaskbar, true);
  assert.equal(options.hasShadow, false);
  assert.equal(options.show, false);
  assert.equal(options.transparent, true);
  assert.equal(options.alwaysOnTop, true);
  const mouse = overlayIgnoreMouseEvents();
  assert.equal(mouse.ignore, true);
  assert.equal(mouse.forward, false);
  const main = fs.readFileSync(path.join(root, "src/main/main.js"), "utf8");
  assert.match(main, /overlayIgnoreMouseEvents/);
  assert.match(main, /setIgnoreMouseEvents\(mouse\.ignore\)/);
  assert.doesNotMatch(main, /forward:\s*true/);
  assert.doesNotMatch(main, /setIgnoreMouseEvents\(true,\s*\{\s*forward:\s*true/);
  assert.match(main, /showInactive/);
  assert.doesNotMatch(main, /overlay\.show\(\)/);
  const helper = fs.readFileSync(path.join(root, "scripts/GameWindow.cs"), "utf8");
  assert.match(helper, /WS_EX_TRANSPARENT/);
  assert.match(helper, /WS_EX_NOACTIVATE/);
  assert.match(helper, /WS_EX_TOOLWINDOW/);
  assert.doesNotMatch(helper, /SetWindowsHookEx|mouse_event|SendInput/);
  const styled = clickThroughExStyle(0);
  assert.equal(styled & WIN_CLICKTHROUGH_STYLES.WS_EX_TRANSPARENT, WIN_CLICKTHROUGH_STYLES.WS_EX_TRANSPARENT);
  assert.equal(styled & WIN_CLICKTHROUGH_STYLES.WS_EX_NOACTIVATE, WIN_CLICKTHROUGH_STYLES.WS_EX_NOACTIVATE);
});

test("unchanged overlay bounds are a no-op", () => {
  const current = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.equal(boundsEqual(current, { x: 0, y: 0, width: 1920, height: 1080 }), true);
  assert.equal(shouldApplyBounds(current, { x: 0, y: 0, width: 1920, height: 1080 }), false);
  assert.equal(shouldApplyBounds(current, { x: 10, y: 0, width: 1920, height: 1080 }), true);
  const main = fs.readFileSync(path.join(root, "src/main/main.js"), "utf8");
  assert.match(main, /shouldApplyBounds\(overlay\.getBounds\(\), bounds\)/);
  assert.match(main, /if \(shouldShow && !overlayShown\)/);
  assert.match(main, /if \(!overlayReady \|\| key !== lastOverlayStateKey\)/);
});

test("OCR pipeline prefetches early, idles off-match, and skips repeat scans", () => {
  assert.equal(ocrDelayMs({ inGame: false, isMayhem: false }), IDLE_MS);
  assert.equal(ocrDelayMs({ inGame: true, isMayhem: true, level: 7, cardsVisible: false }), WATCH_MS);
  assert.ok(WATCH_MS < 500);
  assert.equal(shouldPrefetchChampion({ isMayhem: true, championId: "Evelynn", champSelect: true }), true);
  assert.equal(shouldPrefetchChampion({ championId: "", champSelect: true }), false);
  assert.equal(shouldScanOffer({ isMayhem: true, level: 7, gameActive: true }), true);
  assert.equal(shouldScanOffer({ isMayhem: true, level: 2, gameActive: true }), false);
  assert.equal(shouldScanOffer({ isMayhem: false, level: 7, gameActive: true }), false);
  const width = 40, height = 20;
  const bitmap = Buffer.alloc(width * height * 4, 12);
  const regions = [{ x: 2, y: 2, width: 10, height: 6 }, { x: 16, y: 2, width: 10, height: 6 }];
  const first = regionFingerprint(bitmap, width, height, regions);
  const second = regionFingerprint(bitmap, width, height, regions);
  assert.equal(fingerprintsMatch(first, second), true);
  bitmap[(2 * width + 2) * 4] = 200;
  assert.equal(fingerprintsMatch(first, regionFingerprint(bitmap, width, height, regions)), false);
  assert.equal(emptyOffer().present, false);
  const ocr = fs.readFileSync(path.join(root, "src/main/ocr.js"), "utf8");
  const main = fs.readFileSync(path.join(root, "src/main/main.js"), "utf8");
  assert.match(ocr, /function warmWorker/);
  assert.match(ocr, /if \(!frame\)/);
  assert.match(ocr, /fingerprintsMatch/);
  assert.match(main, /warmWorker\(\)/);
  assert.match(main, /shouldPrefetchChampion/);
  assert.match(main, /scheduleOcr/);
  assert.equal(overlayShouldShow({ visible: true }), true);
});

test("overlay renderer keeps nudge, manual fallback, and skill highlight wiring", () => {
  const html = fs.readFileSync(path.join(root, "src/renderer/overlay.html"), "utf8");
  const js = fs.readFileSync(path.join(root, "src/renderer/overlay.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/renderer/overlay.css"), "utf8");
  const desktop = [
    "src/renderer/desktop-app/App.jsx",
    "src/renderer/desktop.html",
  ]
    .filter((file) => fs.existsSync(path.join(root, file)))
    .map((file) => fs.readFileSync(path.join(root, file), "utf8"))
    .join("\n");
  assert.match(html, /overlayLayout\.js/);
  assert.match(html, /skill-highlight/);
  assert.match(js, /overlayPillAnchor/);
  assert.match(js, /placeNotes\(state\.cardFrame, state\.nudge\)/);
  assert.match(js, /renderSkillHighlight/);
  assert.match(css, /Plus Jakarta Sans/);
  assert.match(css, /translate\(-50%, calc\(-100% - 10px\)\)/);
  assert.match(desktop, /data-nudge/);
  assert.match(desktop, /Show these notes/);
});
