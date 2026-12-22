"use strict";

// Find three bright, equally spaced upper rims, independent of HUD resolution.
// OCR still has to confirm two distinct names before any overlay is shown.
function cardFrames(bitmap, width, height) {
  const minWidth = Math.round(height * 0.11);
  const bright = i => Math.max(bitmap[i], bitmap[i+1], bitmap[i+2]) > 208 &&
    bitmap[i] + bitmap[i+1] + bitmap[i+2] > 490;
  for (let y = Math.floor(height * 0.04); y < height * 0.55; y += 2) {
    const spans = [];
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
    for (let i = 2; i < spans.length; i++) {
      const [a,b,c] = spans.slice(i - 2, i + 1);
      const pitch = c.start - b.start;
      const center = (b.start + b.end) / 2;
      if (pitch < height * 0.15 || pitch > height * 0.53 ||
          Math.abs(center - width / 2) > pitch * 0.16 ||
          Math.abs(a.end + pitch - b.end) > pitch * 0.08 ||
          [a,b,c].some(s => s.end - s.start < pitch * 0.55 || s.end - s.start > pitch * 0.94)) continue;
      if (y + 0.8 * pitch > height) continue;
      const regions = [-1,0,1].map(index => ({
        x: Math.round(center + (index - 0.36) * pitch),
        y: Math.round(y + pitch * 0.63),
        width: Math.round(pitch * 0.72),
        height: Math.round(pitch * 0.09),
      }));
      if (regions[0].x < 0 || regions[2].x + regions[2].width > width) continue;
      return {
        regions,
        center: center / width,
        pitch: pitch / width,
        top: y / height,
        bottom: (y + 1.46 * pitch) / height,
      };
    }
  }
  return null;
}

module.exports = { cardFrames };
