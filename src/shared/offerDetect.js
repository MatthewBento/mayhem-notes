"use strict";

const IDLE_MS = 4000;
const PRE_MS = 1200;
const WATCH_MS = 350;
const HOLD_MS = 420;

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

// Keep the original spacing and title crops through hover and reroll animations.
// Reacquire after a resize or a materially different card layout.
function stableFrame(previous, current) {
  if (!previous || !current || previous.regions?.length !== current.regions?.length) return current;
  return ["center","pitch","top"].every(k=>Math.abs(previous[k]-current[k]) < 0.025)
    ? previous : current;
}

function titleHashes(bitmap, width, regions) {
  return regions.map(r=>{
    let hash = 2166136261;
    for (let y = 0; y < r.height; y++) {
      for (let x = 0; x < r.width; x++) {
        const i = 4*((r.y+y)*width+r.x+x);
        if (bitmap[i]>125 && bitmap[i+1]>155 && bitmap[i+2]>155)
          hash = Math.imul(hash ^ (y*r.width+x),16777619);
      }
    }
    return hash >>> 0;
  });
}

function changedSlots(hashes, previous, slots, mask = 0) {
  return hashes.map((hash,i)=>i).filter(i=>
    (mask & (1<<i)) || hashes[i] !== previous?.[i] || !slots?.[i]?.augmentId);
}

function fingerprintsMatch(previous, next) {
  return Boolean(previous) && previous === next;
}

function emptySlots(count = 3) {
  return Array.from({length: count}, () => ({ text: "", augmentId: "", name: "", confidence: 0 }));
}

function emptyOffer(frame = null) {
  return {
    slots: emptySlots(frame?.regions?.length),
    confident: false,
    frame,
    present: Boolean(frame),
    fingerprint: "",
    unchanged: false,
  };
}

module.exports = {
  stableFrame, titleHashes, changedSlots,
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
