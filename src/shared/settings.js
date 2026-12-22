"use strict";

const DEFAULT_SETTINGS = {
  nudge: { x: 0, y: 0 },
  autoImportRunes: false,
  autoImportSpells: false,
  autoAddItemSets: false,
};

function asBool(value) {
  return value === true;
}

function normalizeSettings(saved) {
  const source = saved && typeof saved === "object" ? saved : {};
  const nudge = source.nudge && typeof source.nudge === "object" ? source.nudge : {};
  return {
    nudge: {
      x: Math.round(Number(nudge.x) || 0),
      y: Math.round(Number(nudge.y) || 0),
    },
    autoImportRunes: asBool(source.autoImportRunes),
    autoImportSpells: asBool(source.autoImportSpells),
    autoAddItemSets: asBool(source.autoAddItemSets),
  };
}

function publicSettings(settings) {
  const next = normalizeSettings(settings);
  return {
    autoImportRunes: next.autoImportRunes,
    autoImportSpells: next.autoImportSpells,
    autoAddItemSets: next.autoAddItemSets,
  };
}

module.exports = {
  DEFAULT_SETTINGS,
  normalizeSettings,
  publicSettings,
};
