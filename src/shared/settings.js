"use strict";

const { resolveStartWithWindows } = require("./trayBehavior");

const DEFAULT_SETTINGS = {
  nudge: { x: 0, y: 0 },
  hudNudge: { x: 0, y: 0 },
  autoHud: true,
  hudScale: 100,
  showScoutPanel: true,
  showSkillLevelUp: true,
  foregroundChampSelectOffer: true,
  startWithWindows: null,
  autoImportRunes: false,
  autoImportSpells: false,
  autoAddItemSets: false,
  autoImportLoadout: false,
  yearInLol: { gameName: "", tagLine: "", region: "" },
  yearInLolYear: 0,
};

function asBool(value) {
  return value === true;
}

function normalizeSettings(saved) {
  const source = saved && typeof saved === "object" ? saved : {};
  const nudge = source.nudge && typeof source.nudge === "object" ? source.nudge : {};
  const hudNudge = source.hudNudge && typeof source.hudNudge === "object" ? source.hudNudge : {};
  const scale = Number(source.hudScale);
  // Older settings may only have the combined switch. Explicit choices take precedence.
  const autoImportRunes = asBool(source.autoImportRunes ?? source.autoImportLoadout);
  const autoImportSpells = asBool(source.autoImportSpells ?? source.autoImportLoadout);
  return {
    nudge: {
      x: Math.round(Number(nudge.x) || 0),
      y: Math.round(Number(nudge.y) || 0),
    },
    hudNudge: {
      x: Math.round(Number(hudNudge.x) || 0),
      y: Math.round(Number(hudNudge.y) || 0),
    },
    appearance: {
      size: Math.min(18, Math.max(11, Number(source.appearance?.size) || 14)),
      opacity: Math.min(100, Math.max(45, Number(source.appearance?.opacity) || 100)),
      accent: /^#[a-f0-9]{6}$/i.test(source.appearance?.accent) ? source.appearance.accent : "#ffda75",
      compact: source.appearance?.compact === true,
    },
    autoHud: source.autoHud !== false,
    hudScale: Number.isFinite(scale) ? Math.min(150, Math.max(40, Math.round(scale))) : 100,
    showScoutPanel: source.showScoutPanel !== false,
    showSkillLevelUp: source.showSkillLevelUp !== false,
    foregroundChampSelectOffer: source.foregroundChampSelectOffer !== false,
    startWithWindows: typeof source.startWithWindows === "boolean" ? source.startWithWindows : null,
    autoImportRunes,
    autoImportSpells,
    autoAddItemSets: asBool(source.autoAddItemSets),
    autoImportLoadout: autoImportRunes && autoImportSpells,
    yearInLol: normalizeYearInLolSettings(source.yearInLol),
    yearInLolYear: normalizeYearInLolYear(source.yearInLolYear),
  };
}

function normalizeYearInLolSettings(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    gameName: String(source.gameName || "").trim(),
    tagLine: String(source.tagLine || "").trim(),
    region: String(source.region || "").trim().toLowerCase(),
  };
}

function normalizeYearInLolYear(value) {
  const year = Number(value);
  if (!Number.isFinite(year) || year < 2021 || year > 2030) return 0;
  return Math.round(year);
}

function publicSettings(settings, installKind = "") {
  const next = normalizeSettings(settings);
  return {
    autoImportRunes: next.autoImportRunes,
    autoImportSpells: next.autoImportSpells,
    autoAddItemSets: next.autoAddItemSets,
    autoImportLoadout: next.autoImportLoadout,
    showScoutPanel: next.showScoutPanel,
    showSkillLevelUp: next.showSkillLevelUp,
    foregroundChampSelectOffer: next.foregroundChampSelectOffer,
    startWithWindows: resolveStartWithWindows(next.startWithWindows, installKind),
    appearance: next.appearance,
    nudge: next.nudge,
    autoHud: next.autoHud,
    hudScale: next.hudScale,
    hudNudge: next.hudNudge,
    yearInLol: next.yearInLol,
    yearInLolYear: next.yearInLolYear,
  };
}

module.exports = {
  DEFAULT_SETTINGS,
  normalizeSettings,
  publicSettings,
};
