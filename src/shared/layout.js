"use strict";

const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;
const NOTE_WIDTH = 250;
const NOTE_GAP = 26;
const NOTE_TOP = 522;

function titleRegions(nudge = { x: 0, y: 0 }) {
  const total = NOTE_WIDTH * 3 + NOTE_GAP * 2;
  const start = (DESIGN_WIDTH - total) / 2;
  return [0, 1, 2].map((index) => ({
    x: Math.round(start + index * (NOTE_WIDTH + NOTE_GAP) + (nudge.x || 0)),
    y: Math.round(318 + (nudge.y || 0)),
    width: NOTE_WIDTH,
    height: 72,
  }));
}

function scaleRegion(region, pixelWidth, pixelHeight) {
  const sx = pixelWidth / DESIGN_WIDTH;
  const sy = pixelHeight / DESIGN_HEIGHT;
  return {
    x: Math.max(0, Math.round(region.x * sx)),
    y: Math.max(0, Math.round(region.y * sy)),
    width: Math.max(1, Math.round(region.width * sx)),
    height: Math.max(1, Math.round(region.height * sy)),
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
