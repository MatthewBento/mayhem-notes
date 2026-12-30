"use strict";

const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;
const NOTE_WIDTH = 250;
const NOTE_GAP = 26;
const NOTE_TOP = 168;

function titleRegions(nudge = { x: 0, y: 0 }, count = 3) {
  const total = NOTE_WIDTH * count + NOTE_GAP * (count - 1);
  const start = (DESIGN_WIDTH - total) / 2;
  return Array.from({ length: count }, (_, index) => ({
    x: Math.round(start + index * (NOTE_WIDTH + NOTE_GAP) + (nudge.x || 0)),
    y: Math.round(318 + (nudge.y || 0)),
    width: NOTE_WIDTH,
    height: 72,
  }));
}

function scaleRegion(region, pixelWidth, pixelHeight) {
  const { scale, x, y } = require("./hud").stageLayout(pixelWidth, pixelHeight);
  return {
    x: Math.max(0, Math.round(x + region.x * scale)),
    y: Math.max(0, Math.round(y / 2 + region.y * scale)),
    width: Math.max(1, Math.round(region.width * scale)),
    height: Math.max(1, Math.round(region.height * scale)),
  };
}

module.exports = {
  DESIGN_WIDTH,
  DESIGN_HEIGHT,
  NOTE_WIDTH,
  NOTE_GAP,
  NOTE_TOP,
  titleRegions,
  scaleRegion,
};
