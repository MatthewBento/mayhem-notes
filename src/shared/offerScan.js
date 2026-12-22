"use strict";

const { matchAugmentName, normalizeName } = require("./matchName");

function resolveScan(readings, catalog) {
  const slots = readings.map(({ text, confidence }) => {
    const match = matchAugmentName(text, catalog);
    const exact = match && match.nameKey === normalizeName(text);
    if (!match || (!exact && confidence < 55)) return { text, augmentId: "", name: "" };
    return { text, augmentId: match.augmentId, name: match.name };
  });
  // Duplicate cards give no reliable indication of which position is correct.
  const ids = slots.map(slot => slot.augmentId);
  for (const slot of slots) {
    if (slot.augmentId && ids.indexOf(slot.augmentId) !== ids.lastIndexOf(slot.augmentId)) {
      slot.augmentId = "";
      slot.name = "";
    }
  }
  return { slots, confident: slots.filter(slot => slot.augmentId).length >= 2 };
}

module.exports = { resolveScan };
