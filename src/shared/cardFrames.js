"use strict";

// Find bright, equally spaced upper rims, independent of HUD resolution.
// OCR still has to confirm two distinct names before any overlay is shown.
function cardFrames(bitmap, width, height, previous = null) {
  const minWidth = Math.round(height * 0.11);
  const bright = i => Math.max(bitmap[i], bitmap[i+1], bitmap[i+2]) > 208 &&
    bitmap[i] + bitmap[i+1] + bitmap[i+2] > 490;
  let pair = null;
  let retained = null;
  for (let y = Math.floor(height * 0.04); y < height * 0.55; y += 2) {
    let spans = [];
    let start = -1;
    let last = 0;
    for (let x = 0; x < width; x += 2) {
      if (bright((y * width + x) * 4)) {
        if (start < 0) start = x;
        last = x;
      } else if (start >= 0 && x - last > 5) {
        if (last - start >= minWidth) spans.push({ start, end: last });
        start = -1;
      }
    }
    if (start >= 0 && last - start >= minWidth) spans.push({ start, end: last });
    // A crest can interrupt every rim at its midpoint. Rejoin only
    // symmetric pairs with smaller gaps inside cards than between them.
    if (spans.length === 6 || spans.length === 8) {
      const pairs = [];
      for (let i = 0; i < spans.length; i += 2) {
        const [left, right] = spans.slice(i, i + 2);
        const gap = right.start - left.end;
        if (gap > height * 0.065 || Math.abs(left.end - left.start - (right.end - right.start)) > height * 0.04 ||
            (i && left.start - spans[i - 1].end <= gap)) break;
        pairs.push({ start: left.start, end: right.end });
      }
      if (pairs.length * 2 === spans.length) spans = pairs;
    }
    // A reroll can hide one rim. Require two at the confirmed positions,
    // and still prefer a complete layout if one appears farther down.
    if (previous && spans.length >= 2 && Math.abs(y - previous.top * height) < height * 0.015) {
      const pitch = previous.pitch * width;
      const half = (previous.regions.length - 1) / 2;
      const matches = spans.filter(({start,end}) => {
        const offset = ((start + end) / 2 - previous.center * width) / pitch;
        return end - start >= pitch * 0.55 && end - start <= pitch * 0.94 &&
          Math.abs(offset) <= half + 0.08 && Math.abs(offset + half - Math.round(offset + half)) <= 0.08;
      });
      if (matches.length >= 2) retained = previous;
    }
    for (const count of [4, 3, 2]) {
      if (count === 2 && (pair || spans.length !== 2)) continue;
      for (let i = count; i <= spans.length; i++) {
        const row = spans.slice(i - count, i);
        const centers = row.map(s => (s.start + s.end) / 2);
        const pitch = (centers[count - 1] - centers[0]) / (count - 1);
        const center = centers[0] + pitch * (count - 1) / 2;
        if (pitch < height * 0.15 || pitch > height * 0.53 ||
            Math.abs(center - width / 2) > pitch * (count === 2 ? 0.1 : 0.16) ||
            row.some((s, j) => s.end - s.start < pitch * 0.55 || s.end - s.start > pitch * 0.94 ||
              Math.abs(centers[j] - centers[0] - j * pitch) > pitch * 0.08)) continue;
        if (y + 0.8 * pitch > height) continue;
        const regions = centers.map(x => ({
          x: Math.round(x - 0.36 * pitch),
          y: Math.round(y + pitch * 0.63),
          width: Math.round(pitch * 0.72),
          height: Math.round(pitch * 0.09),
        }));
        if (regions[0].x < 0 || regions[count - 1].x + regions[0].width > width) continue;
        const frame = {
          regions, center: center / width, pitch: pitch / width,
          top: y / height, bottom: (y + 1.46 * pitch) / height,
        };
        // Two middle rims can be all that's visible while a four-card row animates.
        if (count > 2) return frame;
        pair = frame;
      }
    }
  }
  return retained || pair;
}

module.exports = { cardFrames };
