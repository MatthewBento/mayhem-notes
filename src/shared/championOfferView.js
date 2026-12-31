"use strict";

function parseWinRatePercent(label) {
  const value = Number(String(label || "").replace("%", "").trim());
  return Number.isFinite(value) ? value : null;
}

function benchWinRateClass(label) {
  const value = parseWinRatePercent(label);
  if (value == null) return "";
  if (value >= 52) return "wr-strong";
  if (value < 48) return "wr-weak";
  return "wr-neutral";
}

function formatOfferWinRateParts(label) {
  const raw = String(label || "").trim();
  if (!raw || raw === "—") {
    return { percent: "WR unavailable", showSuffix: false };
  }
  const value = parseWinRatePercent(raw);
  if (value == null) {
    const fallback = raw.toLowerCase().includes("wr") ? raw : `${raw} WR`;
    return { percent: fallback, showSuffix: false };
  }
  const rounded = (Math.round(value * 10) / 10).toFixed(1);
  return { percent: `${rounded}%`, showSuffix: true };
}

function formatOfferWinRate(label) {
  const parts = formatOfferWinRateParts(label);
  if (!parts.showSuffix) return parts.percent;
  return `${parts.percent} WR`;
}

function formatOfferTier(tier) {
  const letter = String(tier || "").trim();
  if (!letter || letter === "—") return "";
  return letter.length <= 2 ? `Tier ${letter}` : letter;
}

function offerGridCountClass(count) {
  const n = Number(count) || 0;
  if (n === 2) return "mayhem-offer-grid--2";
  if (n === 3) return "mayhem-offer-grid--3";
  return "mayhem-offer-grid--auto";
}

/** Structural checks for static markup tests (hint vs stats must not share selectors). */
function validateChampionOfferMarkup(html) {
  const issues = [];
  if (/Click to pick/i.test(html)) issues.push("per-card pick hint");
  if (!html.includes("mayhem-offer-status")) issues.push("missing header status");
  if (!html.includes("mayhem-offer-wr")) issues.push("missing win-rate line");
  if (html.includes("mayhem-offer-status") && html.includes("mayhem-offer-wr")) {
    const statusBlock = html.match(/class="mayhem-offer-status[^"]*"[^>]*>[^<]*/);
    const wrBlock = html.match(/class="mayhem-offer-wr[^"]*"[^>]*>[^<]*/);
    if (statusBlock && wrBlock && statusBlock[0] === wrBlock[0]) {
      issues.push("status and win rate share the same element");
    }
  }
  const gridMatch = html.match(/mayhem-offer-grid--([23])/);
  const cards = (html.match(/class="mayhem-offer-card/g) || []).length;
  if (gridMatch && Number(gridMatch[1]) !== cards) {
    issues.push(`grid columns ${gridMatch[1]} vs ${cards} cards`);
  }
  return { ok: issues.length === 0, issues };
}

module.exports = {
  parseWinRatePercent,
  benchWinRateClass,
  formatOfferWinRate,
  formatOfferWinRateParts,
  formatOfferTier,
  offerGridCountClass,
  validateChampionOfferMarkup,
};