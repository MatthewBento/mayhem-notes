"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  formatOfferWinRate,
  formatOfferWinRateParts,
  formatOfferTier,
  offerGridCountClass,
  benchWinRateClass,
  validateChampionOfferMarkup,
} = require("../src/shared/championOfferView");

test("win rate label rounds to one decimal with a separate WR suffix", () => {
  assert.deepEqual(formatOfferWinRateParts("45.70%"), { percent: "45.7%", showSuffix: true });
  assert.deepEqual(formatOfferWinRateParts("49.02%"), { percent: "49.0%", showSuffix: true });
  assert.equal(formatOfferWinRate("45.70%"), "45.7% WR");
  assert.equal(formatOfferWinRate("49.02%"), "49.0% WR");
  assert.deepEqual(formatOfferWinRateParts("—"), { percent: "WR unavailable", showSuffix: false });
  assert.equal(benchWinRateClass("45.70%"), "wr-weak");
  assert.equal(benchWinRateClass("52.10%"), "wr-strong");
});

test("narrow layouts hide the WR suffix so the percent value is never ellipsized", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "..", "src/renderer/desktop-app/styles.css"),
    "utf8",
  );
  assert.match(css, /\.mayhem-offer-wr-value[\s\S]*white-space:\s*nowrap/);
  assert.match(css, /\.mayhem-offer-wr-suffix[\s\S]*display:\s*none/);
  assert.match(css, /@media \(max-width: 520px\)[\s\S]*mayhem-offer-wr-suffix/);
});

test("grid class matches two or three equal cards", () => {
  assert.equal(offerGridCountClass(2), "mayhem-offer-grid--2");
  assert.equal(offerGridCountClass(3), "mayhem-offer-grid--3");
});

test("tier line is separate copy from win rate", () => {
  assert.equal(formatOfferTier("A"), "Tier A");
  assert.equal(formatOfferTier(""), "");
});

test("markup validator rejects overlapping hints and mismatched grids", () => {
  const good = `
    <section class="mayhem-offer">
      <p class="mayhem-offer-status">Click a champion to lock in through League</p>
      <div class="mayhem-offer-grid mayhem-offer-grid--2">
        <button class="mayhem-offer-card"><span class="mayhem-offer-wr">45.7% WR</span></button>
        <button class="mayhem-offer-card"><span class="mayhem-offer-wr">49.0% WR</span></button>
      </div>
    </section>`;
  const result = validateChampionOfferMarkup(good);
  assert.equal(result.ok, true, result.issues.join(", "));

  const bad = good.replace("mayhem-offer-grid--2", "mayhem-offer-grid--3");
  assert.equal(validateChampionOfferMarkup(bad).ok, false);

  const hint = good + '<span class="champ-meta">Click to pick</span>';
  assert.match(validateChampionOfferMarkup(hint).issues.join(","), /per-card/);
});