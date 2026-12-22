"use strict";

// Locate a row of upward chevrons. Measure the row itself rather than assuming
// the visible bottom edge includes the full health and resource bars.
function findSkillAnchor(pixels, width, height, top = 0) {
  const unit = Math.min(width / 1920, height / 1080);
  const intensity = (x, y) => {
    const i = ((Math.round(y) - top) * width + Math.round(x)) * 4;
    return pixels[i+2] + pixels[i+1] - pixels[i];
  };
  const peaks = [];
  for (let y = Math.floor(height - 180 * unit); y < height - 45 * unit; y++) {
    for (let x = Math.floor(width / 2 - 225 * unit); x < width / 2 + 40 * unit; x++) {
      const i = ((y - top) * width + x) * 4;
      if (pixels[i+2] < 77 || pixels[i+2] < pixels[i]+20 || pixels[i+1] < 69) continue;
      for (let s = 30 * unit; s <= 70 * unit; s += 5 * unit) {
        let score = 0;
        for (const k of [-.19,-.13,-.065,0,.065,.13,.19]) {
          const xx = x + k*s;
          const yy = y + Math.abs(k)*s;
          const peak = intensity(xx, yy);
          if (peak > 102 && peak > intensity(xx, yy - .13*s)+33 &&
              peak > intensity(xx, yy + .13*s)+33) score++;
        }
        if (score >= 6) { peaks.push({x,y,score}); break; }
      }
    }
  }
  if (peaks.length > 150) return null;
  let best = 0;
  let anchor = null;
  for (const a of peaks) {
    for (const b of peaks) {
      const stride = b.x - a.x;
      if (stride < 29*unit || stride > 70*unit || Math.abs(a.y-b.y) > .09*stride) continue;
      const offset = (width/2 - a.x)/stride;
      const index = Math.round(2.82 - offset);
      if (index < 0 || index > 2 || Math.abs(offset+index-2.82) > .36) continue;
      const fromBottom = (height - a.y)/stride;
      if (fromBottom < 1.7 || fromBottom > 2.85) continue;
      const q = a.x - index * stride;
      const row = [0,1,2,3].map(slot => peaks.find(p =>
        Math.abs(p.x - q - slot*stride) <= stride*.10 && Math.abs(p.y-a.y) <= stride*.1));
      const score = row.filter(Boolean).length * 20 + a.score + b.score - Math.abs(a.y-b.y) - Math.abs(offset+index-2.82);
      if (score > best) {
        best = score;
        const left = row.findIndex(Boolean);
        const right = row.findLastIndex(Boolean);
        const spacing = (row[right].x - row[left].x) / (right-left);
        const origin = row[left].x - left*spacing;
        anchor = { q: (origin-width/2)/unit, bottom: (height - (a.y+b.y)/2 - spacing)/unit, stride: spacing/unit };
      }
    }
  }
  return anchor;
}

module.exports = { findSkillAnchor };
