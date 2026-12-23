"use strict";

const ALLOWED_MODES = new Set(["sr", "custom-sr", "aram", "custom-aram", "mayhem", "custom-mayhem", "kiwi"]);

function modeKey(mode) {
  if (!mode) return "";
  if (typeof mode === "string") return mode.toLowerCase();
  return String(mode.modeKey || mode.buildMode || mode.mode || "").toLowerCase();
}

function allowsRuneSpellImport(mode) {
  const key = modeKey(mode);
  if (!key) return false;
  if (ALLOWED_MODES.has(key)) return true;
  return key.includes("aram") || key.includes("mayhem") || key === "sr" || key.includes("classic");
}

function scopedBuildForImport(build, mode) {
  if (!build || !build.ok) return null;
  const wanted = modeKey(mode) || modeKey(build.mode);
  const actual = modeKey(build.mode);
  if (wanted && actual && wanted !== actual) {
    const wantedFamily = wanted.replace(/^custom-/, "");
    const actualFamily = actual.replace(/^custom-/, "");
    if (wantedFamily !== actualFamily) return null;
  }
  if (!allowsRuneSpellImport(actual || wanted)) return null;
  return build;
}

function importPlan(build, mode, champSelect) {
  const scoped = scopedBuildForImport(build, mode);
  const inSelect = Boolean(champSelect);
  const locked = Boolean(champSelect && champSelect.locked);
  if (!inSelect) {
    return { ok: false, canImport: false, message: "Rune and spell import works in champ select." };
  }
  if (!scoped) {
    return { ok: false, canImport: false, message: "No published rune page for this game mode." };
  }
  const hasRunes = Boolean(scoped.allowRunes && scoped.runes && (scoped.runes.selectedPerkIds || []).length === 9);
  const hasSpells = Boolean(scoped.allowSpells && (scoped.spells || []).length === 2);
  if (!hasRunes && !hasSpells) {
    return {
      ok: false,
      canImport: false,
      message: "This mode has no published rune page or summoner spells for that champion.",
    };
  }
  return {
    ok: true,
    canImport: true,
    hasRunes,
    hasSpells,
    locked,
    championName: scoped.championName || "",
    mode: scoped.mode || modeKey(mode),
    message: "",
  };
}

function combineImportResults(runeResult, spellResult, plan) {
  const parts = [];
  let ok = true;
  if (plan && plan.hasRunes) {
    if (runeResult && runeResult.ok) parts.push("Runes are on your Mayhem Notes page.");
    else {
      ok = false;
      parts.push((runeResult && runeResult.message) || "League wouldn't write the rune page.");
    }
  }
  if (plan && plan.hasSpells) {
    if (spellResult && spellResult.ok) parts.push("Summoner spells are set.");
    else {
      ok = false;
      parts.push((spellResult && spellResult.message) || "League wouldn't change summoner spells.");
    }
  }
  if (!parts.length) {
    return { ok: false, message: (plan && plan.message) || "Nothing to import for this champion." };
  }
  return { ok, message: parts.join(" ") };
}

function importFailureMessage(error) {
  const text = String((error && error.message) || error || "");
  if (/lock/i.test(text)) return "Spells can only change before lock-in.";
  if (/page/i.test(text) && /full/i.test(text)) return "Your rune pages are full. Free up a page in League first.";
  if (/404|not found/i.test(text)) return "League champ select isn't open right now.";
  return text || "League rejected the write.";
}

module.exports = {
  allowsRuneSpellImport,
  scopedBuildForImport,
  importPlan,
  combineImportResults,
  importFailureMessage,
  modeKey,
};
