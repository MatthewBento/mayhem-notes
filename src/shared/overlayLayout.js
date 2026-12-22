"use strict";

const SIM_CARD_TOP = 168;
const PILL_GAP = 10;

function overlayPillAnchor({
  frame = null,
  windowWidth = 1920,
  windowHeight = 1080,
  stage = { scale: 1, x: 0, y: 0 },
  nudge = { x: 0, y: 0 },
  simCardTop = SIM_CARD_TOP,
} = {}) {
  const scale = stage.scale || 1;
  const originX = stage.x || 0;
  const originY = stage.y || 0;
  const nudgeX = Number(nudge && nudge.x) || 0;
  const nudgeY = Number(nudge && nudge.y) || 0;
  if (frame && Number.isFinite(frame.top) && Number.isFinite(frame.center)) {
    return {
      left: (frame.center * windowWidth - originX) / scale + nudgeX,
      top: (frame.top * windowHeight - originY) / scale + nudgeY,
      pitch: Math.max(180, (frame.pitch || 0.14) * windowWidth / scale),
      above: true,
      gap: PILL_GAP,
    };
  }
  return {
    left: 960 + nudgeX,
    top: simCardTop + nudgeY,
    pitch: 276,
    above: true,
    gap: PILL_GAP,
  };
}

function pillsSitAboveCards(anchor, cardTop) {
  return Boolean(anchor && anchor.above && Number(anchor.top) <= Number(cardTop));
}

if (typeof module !== "undefined") {
  module.exports = {
    SIM_CARD_TOP,
    PILL_GAP,
    overlayPillAnchor,
    pillsSitAboveCards,
  };
}
