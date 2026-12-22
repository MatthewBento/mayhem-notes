"use strict";

const IDLE_MS = 4000;
const PRE_MS = 1200;
const WATCH_MS = 350;
const HOLD_MS = 750;

function ocrDelayMs({ inGame = false, isMayhem = false, level = 0, cardsVisible = false } = {}) {
  if (!inGame || !isMayhem) return IDLE_MS;
  if ((Number(level) || 0) < 3) return PRE_MS;
  return cardsVisible ? HOLD_MS : WATCH_MS;
}

function shouldPrefetchChampion({ isMayhem = false, championId = "", champSelect = false, inGame = false } = {}) {
  return Boolean(championId) && Boolean(isMayhem || champSelect || inGame);
}

function shouldScanOffer({ sim = false, isMayhem = false, level = 0, manual = false, gameActive = false } = {}) {
  if (sim || manual || !gameActive || !isMayhem) return false;
  return (Number(level) || 0) >= 3;
}

function regionFingerprint(bitmap, width, height, regions) {
  if (!bitmap || !width || !height || !Array.isArray(regions) || !regions.length) return "";
  const parts = [];
  for (const region of regions) {
    const x0 = Math.max(0, Math.round(region.x));
    const y0 = Math.max(0, Math.round(region.y));
    const x1 = Math.min(width - 1, x0 + Math.max(1, Math.round(region.width) - 1));
    const y1 = Math.min(height - 1, y0 + Math.max(1, Math.round(region.height) - 1));
    let hash = 2166136261;
    for (let y = y0; y <= y1; y += Math.max(1, Math.round((y1 - y0) / 4) || 1)) {
      for (let x = x0; x <= x1; x += Math.max(1, Math.round((x1 - x0) / 8) || 1)) {
        const i = (y * width + x) * 4;
        hash ^= bitmap[i] + bitmap[i + 1] * 3 + bitmap[i + 2] * 7;
        hash = Math.imul(hash, 16777619);
      }
    }
    parts.push((hash >>> 0).toString(16));
  }
  return parts.join(":");
}

function fingerprintsMatch(previous, next) {
  return Boolean(previous) && previous === next;
}

function emptySlots() {
  return [0, 1, 2].map(() => ({ text: "", augmentId: "", name: "", confidence: 0 }));
}

function emptyOffer(frame = null) {
  return {
    slots: emptySlots(),
    confident: false,
    frame,
    present: Boolean(frame),
    fingerprint: "",
    unchanged: false,
  };
}

module.exports = {
  IDLE_MS,
  PRE_MS,
  WATCH_MS,
  HOLD_MS,
  ocrDelayMs,
  shouldPrefetchChampion,
  shouldScanOffer,
  regionFingerprint,
  fingerprintsMatch,
  emptySlots,
  emptyOffer,
};
