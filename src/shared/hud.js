"use strict";

function readHudScale(text) {
  let hud = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) hud = /^\s*\[HUD\]/i.test(line);
    const match = hud && /^\s*GlobalScale\s*=\s*([\d.]+)\s*$/i.exec(line);
    if (match && Number(match[1]) <= 1) return Number(match[1]);
  }
  return null;
}

// Keep the stage uniformly scaled. HUD offsets are relative to bottom center.
function hudSlot(ability, hud = {}) {
  const index = "QWER".indexOf(ability);
  if (index < 0) return null;
  const stride = hud.anchor?.stride || 49 * (hud.scale || 100) / 100;
  const size = Math.round(stride * 0.85);
  return {
    x: Math.round(960 + (hud.anchor?.q ?? -2.65 * stride) + index * stride - size / 2 + (hud.nudge?.x || 0)),
    y: Math.round(1080 - (hud.anchor?.bottom ?? 1.39 * stride) - size / 2 + (hud.nudge?.y || 0)),
    size, stride,
  };
}

function stageLayout(width, height) {
  const scale = Math.min(width / 1920, height / 1080);
  return { scale, x: (width - scale * 1920) / 2, y: height - scale * 1080 };
}

if (typeof module !== "undefined") module.exports = { readHudScale, hudSlot, stageLayout };
