"use strict";

// Measure the spacing of the teal level-up buttons. Require two matching
// buttons with gold chevrons so scenery alone can't set the HUD size.
function measureHud(bitmap, width, height) {
  const unit = Math.min(width / 1920, height / 1080);
  const pixel = (x, y) => 4 * (Math.round(y) * width + Math.round(x));
  const teal = i => bitmap[i + 1] > 96 && bitmap[i + 1] > bitmap[i + 2] + 32 &&
    bitmap[i] > bitmap[i + 2] + 12 && bitmap[i] < bitmap[i + 1] + 32;
  const gold = i => bitmap[i + 2] > 133 && bitmap[i + 1] > 114 && bitmap[i + 2] > bitmap[i] + 40;
  let best = 0;
  let result = null;
  for (let stride = Math.round(27 * unit); stride <= 70 * unit; stride += 0.5) {
    let score = 0;
    let hits = 0;
    for (let slot = 0; slot < 4; slot++) {
      const x = width / 2 + (slot - 2.65) * stride;
      const y = height - 2.28 * stride;
      const sample = (dx, dy) => pixel(x + dx * stride, y + dy * stride);
      let fill = 0;
      let arrow = 0;
      for (const side of [-1, 1]) {
        for (const dx of [0.19, 0.25, 0.3]) {
          for (const dy of [-0.23, -0.17, 0.19, 0.24]) fill += Number(teal(sample(side * dx, dy)));
        }
        for (const dx of [0.08, 0.14, 0.2]) {
          for (const dy of [-0.09, -0.03, 0.03, 0.09]) arrow += Number(gold(sample(side * dx, dy)));
        }
      }
      if (fill >= 12 && arrow >= 2) {
        hits++;
        score += fill + arrow;
      }
    }
    if (hits >= 2 && score > best) {
      result = 100 * stride / (49 * unit);
      best = score;
    }
  }
  return result;
}

module.exports = { measureHud };
