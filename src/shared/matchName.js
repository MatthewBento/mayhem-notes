"use strict";

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "");
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const row = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) row[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = row[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + cost);
      previous = saved;
    }
  }
  return row[b.length];
}

function maxDistance(length) {
  if (length <= 5) return 1;
  if (length <= 12) return 2;
  return 3;
}

/**
 * Match OCR or typed text to one catalog entry.
 * catalog entries need { augmentId, name, nameKey }.
 */
function matchAugmentName(text, catalog) {
  const key = normalizeName(text);
  if (key.length < 4) return null;
  const exact = catalog.find((entry) => entry.nameKey === key);
  if (exact) return exact;

  let best = null;
  let bestDistance = Infinity;
  let ties = 0;
  for (const entry of catalog) {
    if (Math.abs(entry.nameKey.length - key.length) > 4) continue;
    const distance = editDistance(key, entry.nameKey);
    if (distance < bestDistance) {
      best = entry;
      bestDistance = distance;
      ties = 1;
    } else if (distance === bestDistance) {
      ties += 1;
    }
  }
  if (!best || ties !== 1) return null;
  const limit = maxDistance(best.nameKey.length);
  if (bestDistance > limit) return null;
  if (bestDistance / best.nameKey.length > 0.34) return null;
  return best;
}

module.exports = {
  normalizeName,
  editDistance,
  matchAugmentName,
};
