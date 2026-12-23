"use strict";

const DEFAULT_SETTINGS = {
  nudge: { x: 0, y: 0 },
  hudNudge: { x: 0, y: 0 },
  autoHud: true,
  hudScale: 100,
  showScoutPanel: true,
  showSkillLevelUp: true,
  autoImportRunes: false,
  autoImportSpells: false,
  autoAddItemSets: false,
  autoImportLoadout: false,
};

function asBool(value) {
  return value === true;
}

function normalizeSettings(saved) {
  const source = saved && typeof saved === "object" ? saved : {};
  const nudge = source.nudge && typeof source.nudge === "object" ? source.nudge : {};
  const hudNudge = source.hudNudge && typeof source.hudNudge === "object" ? source.hudNudge : {};
  const scale = Number(source.hudScale);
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
      size:Math.min(18,Math.max(11,Number(source.appearance?.size)||14)),
      opacity:Math.min(100,Math.max(45,Number(source.appearance?.opacity)||100)),
      accent:/^#[a-f0-9]{6}$/i.test(source.appearance?.accent)?source.appearance.accent:"#ffda75",
      compact:source.appearance?.compact===true
    },
    autoHud: source.autoHud !== false,
    hudScale: Number.isFinite(scale) ? Math.min(150, Math.max(40, Math.round(scale))) : 100,
    showScoutPanel: source.showScoutPanel !== false,
    showSkillLevelUp: source.showSkillLevelUp !== false,
    autoImportRunes: asBool(source.autoImportRunes) || asBool(source.autoImportLoadout),
    autoImportSpells: asBool(source.autoImportSpells) || asBool(source.autoImportLoadout),
    autoAddItemSets: asBool(source.autoAddItemSets),
    autoImportLoadout: asBool(source.autoImportLoadout) || (asBool(source.autoImportRunes) && asBool(source.autoImportSpells)),
  };
}

function publicSettings(settings) {
  const next = normalizeSettings(settings);
  return {
    autoImportRunes: next.autoImportRunes,
    autoImportSpells: next.autoImportSpells,
    autoAddItemSets: next.autoAddItemSets,
    autoImportLoadout: next.autoImportLoadout,
    showScoutPanel: next.showScoutPanel,
    showSkillLevelUp: next.showSkillLevelUp,
    appearance: next.appearance,
    nudge: next.nudge,
    autoHud: next.autoHud,
    hudScale: next.hudScale,
    hudNudge: next.hudNudge,
  };
}

module.exports = {
  DEFAULT_SETTINGS,
  normalizeSettings,
  publicSettings,
};
