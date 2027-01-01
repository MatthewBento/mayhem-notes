"use strict";

const traitsPayload = require("../../bundled/champion-traits.json");
const { resolveChampionPortraitId } = require("./championPortrait");

function champKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function buildTraitsIndex(rows) {
  const byKey = {};
  for (const row of rows || []) {
    if (!row) continue;
    if (row.championId) byKey[champKey(row.championId)] = row;
    if (row.name) byKey[champKey(row.name)] = row;
  }
  return byKey;
}

const DEFAULT_TRAITS_INDEX = buildTraitsIndex(traitsPayload && traitsPayload.rows);

function resolveTrait(entry, traitsIndex = DEFAULT_TRAITS_INDEX) {
  if (!entry || !traitsIndex) return null;
  const directCandidates = [
    entry.championId,
    entry.championName,
    entry.name,
  ];
  for (const candidate of directCandidates) {
    const key = champKey(candidate);
    if (key && traitsIndex[key]) return traitsIndex[key];
  }
  const portraitId = resolveChampionPortraitId({
    championId: entry.championId,
    championName: entry.championName || entry.name,
    championNumericId: entry.championNumericId || entry.numericId,
  });
  if (portraitId) {
    const key = champKey(portraitId);
    if (key && traitsIndex[key]) return traitsIndex[key];
  }
  return null;
}

function damageWeights(trait) {
  if (!trait) return { adWeight: 0, apWeight: 0, damageKind: "unknown" };
  const ap = Boolean(trait.ap);
  const ad = Boolean(trait.ad);
  const magic = Number(trait.magic);
  const attack = Number(trait.attack);

  if (ap && ad) {
    if (Number.isFinite(magic) && Number.isFinite(attack)) {
      if (magic > attack) return { adWeight: 0, apWeight: 1, damageKind: "ap" };
      if (attack > magic) return { adWeight: 1, apWeight: 0, damageKind: "ad" };
    }
    return { adWeight: 0.5, apWeight: 0.5, damageKind: "hybrid" };
  }
  if (ap) return { adWeight: 0, apWeight: 1, damageKind: "ap" };
  if (ad) return { adWeight: 1, apWeight: 0, damageKind: "ad" };
  if (Number.isFinite(magic) && Number.isFinite(attack)) {
    if (magic > attack) return { adWeight: 0, apWeight: 1, damageKind: "ap" };
    if (attack > magic) return { adWeight: 1, apWeight: 0, damageKind: "ad" };
    if (magic > 0 && attack > 0) return { adWeight: 0.5, apWeight: 0.5, damageKind: "hybrid" };
  }
  return { adWeight: 0.5, apWeight: 0.5, damageKind: "hybrid" };
}

function classifyChampion(entry, traitsIndex = DEFAULT_TRAITS_INDEX) {
  const trait = resolveTrait(entry, traitsIndex);
  if (!trait) return null;
  const weights = damageWeights(trait);
  const displayName = String(
    trait.name ||
    [entry.championName, entry.name].find((value) => {
      const name = String(value || "").trim();
      return name && name !== "Picking" && name !== "Not picked";
    }) ||
    trait.championId ||
    ""
  ).trim();
  return {
    key: champKey(trait.championId || trait.name || displayName),
    championId: String(trait.championId || entry.championId || "").trim(),
    name: displayName || String(trait.name || trait.championId || ""),
    adWeight: weights.adWeight,
    apWeight: weights.apWeight,
    damageKind: weights.damageKind,
    tank: Boolean(trait.tank),
    hardCc: Boolean(trait.hardCc),
    healing: Boolean(trait.dedicatedHeal || trait.healing),
    dedicatedHeal: Boolean(trait.dedicatedHeal),
    hovering: Boolean(entry.hovering || entry.championHovering),
    tags: Array.isArray(trait.tags) ? trait.tags : [],
  };
}

function analyzeTeamComp(players, options = {}) {
  const list = Array.isArray(players) ? players : [];
  const traitsIndex = options.traitsIndex || DEFAULT_TRAITS_INDEX;
  const classified = [];
  for (const player of list) {
    const info = classifyChampion(player, traitsIndex);
    if (info) classified.push(info);
  }

  const knownCount = classified.length;
  const hoveringChampions = classified.filter((c) => c.hovering);
  let adWeight = 0;
  let apWeight = 0;
  let adCount = 0;
  let apCount = 0;
  let hybridCount = 0;
  const frontline = [];
  const hardCc = [];
  const healing = [];

  for (const c of classified) {
    adWeight += c.adWeight;
    apWeight += c.apWeight;
    if (c.damageKind === "ad") adCount += 1;
    else if (c.damageKind === "ap") apCount += 1;
    else hybridCount += 1;
    const label = c.hovering ? `${c.name} (hovering)` : c.name;
    if (c.tank) frontline.push(label);
    if (c.hardCc) hardCc.push(label);
    if (c.healing) healing.push(label);
  }

  const totalWeight = adWeight + apWeight;
  const adPct = totalWeight > 0 ? Math.round((adWeight / totalWeight) * 100) : 0;
  const apPct = totalWeight > 0 ? 100 - adPct : 0;

  const callouts = [];
  const needs = { frontline: false, ad: false, ap: false };

  if (knownCount >= 3) {
    if (apPct >= 75) {
      needs.ad = true;
      callouts.push({
        id: "heavy-ap",
        tone: "warn",
        label: "Heavy AP",
        detail: "Enemies can stack Magic Resist.",
      });
    } else if (adPct >= 75) {
      needs.ap = true;
      callouts.push({
        id: "heavy-ad",
        tone: "warn",
        label: "Heavy AD",
        detail: "Enemies can stack Armor.",
      });
    }

    if (frontline.length === 0) {
      needs.frontline = true;
      callouts.push({
        id: "no-frontline",
        tone: "warn",
        label: "No frontline",
        detail: "No tank to engage or soak damage.",
      });
    }

    if (hardCc.length === 0) {
      callouts.push({
        id: "low-cc",
        tone: "info",
        label: "Low CC",
        detail: "No hard crowd control on this team.",
      });
    }

    if (!callouts.some((c) => c.tone === "warn")) {
      callouts.push({
        id: "balanced",
        tone: "good",
        label: "Balanced comp",
        detail: "Mixed damage with frontline.",
      });
    }
  }

  return {
    knownCount,
    pickedCount: knownCount - hoveringChampions.length,
    hoveringChampions,
    totalCount: list.length,
    adWeight,
    apWeight,
    adPct,
    apPct,
    adCount,
    apCount,
    hybridCount,
    frontline,
    hardCc,
    healing,
    callouts,
    needs,
    champions: classified,
  };
}

function suggestGapFillers(analysis, candidates = {}, options = {}) {
  if (!analysis || analysis.knownCount < 3) return [];
  const needs = analysis.needs || {};
  if (!needs.frontline && !needs.ad && !needs.ap) return [];

  const traitsIndex = options.traitsIndex || DEFAULT_TRAITS_INDEX;
  const maxSuggestions = Number(options.maxSuggestions) || 3;
  const teamPlayers = Array.isArray(candidates.teamPlayers) ? candidates.teamPlayers : [];
  const youIndex = teamPlayers.findIndex((player) => player && player.you);

  const teamKeys = new Set();
  for (const c of analysis.champions || []) {
    if (c && c.key) teamKeys.add(c.key);
  }
  for (const player of teamPlayers) {
    const info = classifyChampion(player, traitsIndex);
    if (info && info.key) teamKeys.add(info.key);
  }

  const rawPool = [];
  for (const champ of candidates.offerChampions || []) {
    if (!champ) continue;
    rawPool.push({ entry: champ, source: "choice", priority: 2 });
  }
  for (const opt of candidates.benchOptions || []) {
    if (!opt || opt.current) continue;
    rawPool.push({ entry: opt, source: "bench", priority: 1 });
  }

  const seen = new Set();
  const scored = [];
  for (const item of rawPool) {
    const info = classifyChampion(item.entry, traitsIndex);
    if (!info || !info.key || teamKeys.has(info.key) || seen.has(info.key)) continue;

    // Simulate swapping the local player's champion (or adding them if picking into an open slot)
    let simulatedPlayers;
    if (youIndex >= 0) {
      simulatedPlayers = teamPlayers.map((player, idx) =>
        idx === youIndex
          ? { championId: info.championId, championName: info.name, you: true }
          : player,
      );
    } else if (teamPlayers.length > 0 && teamPlayers.length < 5) {
      simulatedPlayers = [...teamPlayers, { championId: info.championId, championName: info.name }];
    } else {
      continue;
    }

    const next = analyzeTeamComp(simulatedPlayers, { traitsIndex });

    // Never suggest a swap that introduces a new gap or worsens an existing damage imbalance
    if (
      (!needs.frontline && next.needs.frontline) ||
      (!needs.ad && next.needs.ad) ||
      (!needs.ap && next.needs.ap) ||
      (needs.ad && next.apPct > analysis.apPct) ||
      (needs.ap && next.adPct > analysis.adPct) ||
      (analysis.hardCc.length > 0 && next.hardCc.length === 0)
    ) {
      continue;
    }

    const fills = [];
    if (needs.frontline && !next.needs.frontline) fills.push("Frontline");
    if (needs.ad && (!next.needs.ad || next.adPct > analysis.adPct)) fills.push("AD");
    if (needs.ap && (!next.needs.ap || next.apPct > analysis.apPct)) fills.push("AP");
    if (!fills.length) continue;

    seen.add(info.key);
    scored.push({
      key: info.key,
      championId: info.championId,
      name: info.name,
      source: item.source,
      fills,
      score: fills.length * 10 + item.priority,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, maxSuggestions).map(({ score, ...rest }) => rest);
}

function allyTeamPlayers(roster) {
  if (!roster || roster.waiting) return [];
  const blue = Array.isArray(roster.blue) ? roster.blue : [];
  const red = Array.isArray(roster.red) ? roster.red : [];
  const all = [...blue, ...red];
  const you = all.find((player) => player && player.you);
  if (you && you.team === "red") return red;
  return blue.length ? blue : red;
}

module.exports = {
  champKey,
  buildTraitsIndex,
  resolveTrait,
  damageWeights,
  classifyChampion,
  analyzeTeamComp,
  suggestGapFillers,
  allyTeamPlayers,
};
