"use strict";

function nameKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function champKey(value) {
  return nameKey(value);
}

function takenKeys(taken) {
  return new Set((taken || []).map((row) => nameKey(row && (row.augmentId || row.name || row))).filter(Boolean));
}

function catalogName(catalogById, augmentId, fallback) {
  const entry = catalogById && catalogById[augmentId];
  return (entry && entry.name) || fallback || augmentId;
}

function combosForChampion(combos, championId, championName) {
  const keys = new Set([champKey(championId), champKey(championName)].filter(Boolean));
  return (combos || []).filter((row) => keys.has(champKey(row.championId)) || keys.has(champKey(row.championName)));
}

function funBuildsForChampion(funIndex, championId, championName) {
  if (!funIndex) return [];
  const { buildsForLiveChampion } = require("./funBuilds");
  return buildsForLiveChampion(funIndex, championName, championId);
}

function synergyCallouts(input = {}) {
  const taken = Array.isArray(input.taken) ? input.taken : [];
  const takenSet = takenKeys(taken);
  if (!takenSet.size) {
    return {
      taken: [],
      callouts: [],
      emptyText: "Mark the augments you already took to see published pairings.",
    };
  }
  const catalogById = input.catalogById || {};
  const championId = input.championId || "";
  const championName = input.championName || "";
  const remainingOffer = (input.offer || []).map((row) => ({
    augmentId: row.augmentId || row,
    name: row.name || catalogName(catalogById, row.augmentId || row, row.name),
  }));
  const callouts = [];
  const seen = new Set();

  function pushCallout(entry) {
    const key = `${entry.kind}:${nameKey(entry.augmentId || entry.name)}:${nameKey(entry.withName)}`;
    if (seen.has(key)) return;
    seen.add(key);
    callouts.push(entry);
  }

  for (const combo of combosForChampion(input.combos, championId, championName)) {
    const ids = (combo.augmentIds || []).map(String);
    if (ids.length < 2) continue;
    const takenInCombo = ids.filter((id) => takenSet.has(nameKey(id)) || takenSet.has(nameKey(catalogName(catalogById, id))));
    if (!takenInCombo.length) continue;
    const partners = ids.filter((id) => !takenSet.has(nameKey(id)) && !takenSet.has(nameKey(catalogName(catalogById, id))));
    for (const partner of partners) {
      const partnerName = catalogName(catalogById, partner, partner);
      const withName = catalogName(catalogById, takenInCombo[0], takenInCombo[0]);
      const offered = remainingOffer.some((row) => nameKey(row.augmentId) === nameKey(partner) || nameKey(row.name) === nameKey(partnerName));
      pushCallout({
        kind: "combo",
        augmentId: partner,
        name: partnerName,
        withName,
        offered,
        source: "arammayhem.com combo",
        text: offered
          ? `${partnerName} is on this offer and is listed with ${withName}.`
          : `${partnerName} is listed with ${withName} for ${championName || "this champion"}.`,
      });
    }
  }

  for (const build of funBuildsForChampion(input.funIndex, championId, championName)) {
    const augments = build.augments || [];
    const takenInBuild = augments.filter(
      (augment) => takenSet.has(nameKey(augment.augmentId)) || takenSet.has(nameKey(augment.name)),
    );
    if (!takenInBuild.length) continue;
    const partners = augments.filter(
      (augment) => !takenSet.has(nameKey(augment.augmentId)) && !takenSet.has(nameKey(augment.name)),
    );
    for (const partner of partners) {
      const withName = takenInBuild[0].name;
      const offered = remainingOffer.some(
        (row) => nameKey(row.augmentId) === nameKey(partner.augmentId) || nameKey(row.name) === nameKey(partner.name),
      );
      pushCallout({
        kind: "fun-build",
        augmentId: partner.augmentId || partner.name,
        name: partner.name,
        withName,
        offered,
        buildTitle: build.title || build.name || "",
        source: "Fun Build",
        text: offered
          ? `${partner.name} is on this offer and shows up with ${withName} in ${build.title || "a Fun Build"}.`
          : `${partner.name} shows up with ${withName} in ${build.title || "a Fun Build"}.`,
      });
    }
  }

  callouts.sort((a, b) => Number(b.offered) - Number(a.offered) || String(a.name).localeCompare(String(b.name)));
  const unique = [];
  const seenNames = new Set();
  for (const callout of callouts) {
    const key = nameKey(callout.name);
    if (!key || seenNames.has(key)) continue;
    seenNames.add(key);
    unique.push(callout);
  }
  return {
    taken: taken.map((row) => ({
      augmentId: row.augmentId || row,
      name: row.name || catalogName(catalogById, row.augmentId || row, row),
    })),
    callouts: unique.slice(0, 8),
    emptyText: callouts.length ? "" : "No published pairing lists another augment with what you already took.",
  };
}

function readLiveAugments(live, catalogList) {
  const raw = []
    .concat((live && live.augments) || [])
    .concat((live && live.pickedAugments) || []);
  const names = [];
  for (const entry of raw) {
    const value = typeof entry === "string" ? entry : entry && (entry.name || entry.augmentName || entry.id || entry.augmentId);
    if (value) names.push(String(value));
  }
  if (!names.length) return [];
  const { matchAugmentName } = require("./matchName");
  return names
    .map((name) => matchAugmentName(name, catalogList || []))
    .filter(Boolean)
    .map((match) => match.augmentId);
}

module.exports = {
  nameKey,
  synergyCallouts,
  readLiveAugments,
  combosForChampion,
};
