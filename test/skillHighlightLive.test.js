"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "src/renderer/overlay.html"), "utf8");
const js = fs.readFileSync(path.join(root, "src/renderer/overlay.js"), "utf8");
const css = fs.readFileSync(path.join(root, "src/renderer/overlay.css"), "utf8");

test("skill level-up overlay keeps its anchored box and badge placement", () => {
  assert.match(css, /#skill-highlight \{\s*position: absolute;\s*width: 48px;\s*height: 48px;\s*pointer-events: none;\s*\}/);
  assert.match(css, /\.skill-glow \{\s*position: absolute;\s*inset: -5px;\s*border: 3px solid #f0c14b;/);
  assert.match(css, /\.skill-badge \{\s*position: absolute;\s*left: 50%;\s*bottom: calc\(150% \+ 16px\);\s*transform: translateX\(-50%\);/);
  assert.match(js, /skillEl\.style\.left = `\$\{slot\.x\}px`;/);
  assert.match(js, /skillEl\.style\.top = `\$\{slot\.y\}px`;/);
  assert.match(js, /skillEl\.style\.width = `\$\{slot\.size\}px`;/);
  assert.match(js, /skillEl\.style\.height = `\$\{slot\.size\}px`;/);
  assert.doesNotMatch(css, /@keyframes skill-(?:sheen|breathe|gleam)[\s\S]*?(?:left|top|width|height|inset)\s*:/);
});

test("skill level-up gleam is a clipped GPU sheen that runs only while shown", () => {
  assert.match(html, /class="skill-glow"><span class="skill-sheen"/);
  assert.match(html, /class="skill-badge"[\s\S]*class="skill-sheen"/);
  assert.match(js, /sheen\.className = "skill-sheen"/);
  assert.match(css, /\.skill-sheen \{\s*position: absolute;\s*inset: 0;[\s\S]*overflow: hidden;[\s\S]*pointer-events: none;/);
  assert.match(css, /transform: translate3d\(-180%, 0, 0\) skewX\(-18deg\)/);
  assert.match(css, /will-change: transform, opacity/);
  assert.match(css, /#skill-highlight:not\(\[hidden\]\) \.skill-glow \{[\s\S]*animation: skill-gleam/);
  assert.match(css, /#skill-highlight:not\(\[hidden\]\) \.skill-glow::before \{[\s\S]*animation: skill-breathe/);
  assert.match(css, /#skill-highlight:not\(\[hidden\]\) \.skill-sheen::before \{[\s\S]*animation: skill-sheen/);
  assert.match(css, /#skill-highlight\[hidden\][\s\S]*display: none !important/);
  assert.doesNotMatch(css, /(?:^|\n)\.skill-glow \{[^}]*animation:/);
  assert.doesNotMatch(css, /(?:^|\n)\.skill-sheen::before \{[^}]*animation:/);
  assert.match(css, /@keyframes skill-sheen \{[\s\S]*transform: translate3d/);
  assert.match(css, /@keyframes skill-breathe \{[\s\S]*opacity:/);
  assert.match(css, /@keyframes skill-gleam \{[\s\S]*filter: brightness/);
});
