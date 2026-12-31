"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  formatOfferWinRate,
  formatOfferTier,
  offerGridCountClass,
  benchWinRateClass,
  validateChampionOfferMarkup,
} = require("../src/shared/championOfferView");

test("win rate label formats as a dedicated WR line", () => {
  assert.equal(formatOfferWinRate("45.70%"), "45.70% WR");
  assert.equal(formatOfferWinRate("49.02%"), "49.02% WR");
  assert.equal(formatOfferWinRate("—"), "WR unavailable");
  assert.equal(benchWinRateClass("45.70%"), "wr-weak");
  assert.equal(benchWinRateClass("52.10%"), "wr-strong");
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