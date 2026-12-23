"use strict";

const BOOT_IDS = new Set([3006, 3009, 3020, 3047, 3111, 3117, 3158, 3005, 3008, 3010, 3013, 3171, 3172, 3173, 3174, 3175]);

function asId(value) {
  const id = Number(value && typeof value === "object" ? value.id || value.gameItemId : value);
  return Number.isInteger(id) && id > 0 ? id : 0;
}

function uniqueIds(ids) {
  const seen = new Set();
  const out = [];
  for (const raw of ids || []) {
    const id = asId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function itemNameKey(value) {
  const name = value && typeof value === "object" ? value.name : "";
  return String(name || "")
    .trim()
    .toLowerCase();
}

function uniqueStarterItems(entries) {
  const seenIds = new Set();
  const seenNames = new Set();
  const out = [];
  for (const entry of entries || []) {
    const id = asId(entry);
    const name = itemNameKey(entry);
    if (id && seenIds.has(id)) continue;
    if (name && seenNames.has(name)) continue;
    if (!id && !name) continue;
    if (id) seenIds.add(id);
    if (name) seenNames.add(name);
    out.push(entry);
  }
  return out;
}

function uniqueStarterIds(ids) {
  return uniqueStarterItems(
    (ids || []).map((entry) => (entry && typeof entry === "object" ? entry : { id: asId(entry) })),
  )
    .map((entry) => asId(entry))
    .filter((id) => id > 0);
}

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "build";
}

function compactBuildName(buildName, champion) {
  let name = String(buildName || "Standard").replace(/\s+/g, " ").trim() || "Standard";
  name = name.replace(/^Mayhem Notes:\s*/i, "").replace(/^MN:\s*/i, "").trim();
  name = name
    .replace(/\s*[·•|]\s*(ARAM(?::?\s*Mayhem)?|Summoner's Rift|Custom(?:\s+\S+)*)\s*$/i, "")
    .replace(/\s+(ARAM(?::?\s*Mayhem)?|Summoner's Rift)\s*$/i, "")
    .trim();
  const champ = String(champion || "").trim();
  if (champ) {
    const lower = name.toLowerCase();
    const champLower = champ.toLowerCase();
    if (lower.endsWith(" " + champLower)) name = name.slice(0, -(champ.length + 1)).trim();
    else if (lower.endsWith(champLower) && name.length > champ.length) name = name.slice(0, -champ.length).trim();
  }
  return name || "Standard";
}

function itemSetTitle(buildName, champion) {
  return `MN: ${compactBuildName(buildName, champion)}`;
}

function shortFunBuildName(title, champion) {
  let name = String(title || "")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .trim();
  const champ = String(champion || "").trim();
  if (champ && name.toLowerCase().endsWith(champ.toLowerCase())) {
    name = name.slice(0, -champ.length).trim();
  }
  return name || String(title || "Fun Build").trim() || "Fun Build";
}

function firstId(list) {
  for (const entry of list || []) {
    const id = asId(entry);
    if (id) return id;
  }
  return 0;
}

function assembleFinalBuild(items = {}) {
  const slots = [];
  const push = (id) => {
    const value = asId(id);
    if (!value || slots.includes(value) || slots.length >= 6) return;
    slots.push(value);
  };
  for (const id of items.core || []) push(id);
  const boot = firstId(items.boots);
  if (boot) push(boot);
  push(firstId(items.fourth));
  push(firstId(items.fifth));
  push(firstId(items.sixth));
  const fillers = [
    ...(items.fourth || []).slice(1),
    ...(items.fifth || []).slice(1),
    ...(items.sixth || []).slice(1),
    ...(items.situational || []),
    ...(items.boots || []).slice(1),
  ];
  for (const id of fillers) push(id);
  return slots;
}

function situationalFrom(items, finalIds) {
  const used = new Set(finalIds || []);
  const extras = [];
  const consider = (id) => {
    const value = asId(id);
    if (!value || used.has(value) || extras.includes(value)) return;
    extras.push(value);
  };
  for (const id of items.situational || []) consider(id);
  for (const id of items.fourth || []) consider(id);
  for (const id of items.fifth || []) consider(id);
  for (const id of items.sixth || []) consider(id);
  for (const id of items.boots || []) consider(id);
  for (const id of items.core || []) consider(id);
  return extras;
}

function decorateIdList(ids, lookup) {
  return (ids || []).map((id) => {
    const value = asId(id);
    const known = (lookup && (lookup[value] || lookup[String(value)])) || {};
    if (id && typeof id === "object") {
      return {
        id: value || asId(id),
        name: id.name || known.name || String(value || id.gameItemId || ""),
        icon: id.icon || known.icon || "",
        gameItemId: id.gameItemId || String(value || ""),
      };
    }
    return { id: value, name: known.name || String(value), icon: known.icon || "", gameItemId: String(value) };
  });
}

function withFinalBuild(items = {}, lookup) {
  const starter = items.starter || [];
  const boots = items.boots || [];
  const core = items.core || [];
  const fourth = items.fourth || [];
  const fifth = items.fifth || [];
  const sixth = items.sixth || [];
  const situational = items.situational || [];
  const finalIds = assembleFinalBuild({
    core: core.map(asId),
    boots: boots.map(asId),
    fourth: fourth.map(asId),
    fifth: fifth.map(asId),
    sixth: sixth.map(asId),
    situational: situational.map(asId),
  });
  const later = situationalFrom(
    {
      core: core.map(asId),
      boots: boots.map(asId),
      fourth: fourth.map(asId),
      fifth: fifth.map(asId),
      sixth: sixth.map(asId),
      situational: situational.map(asId),
    },
    finalIds,
  );
  return {
    starter: uniqueStarterItems(decorateIdList(starter, lookup)),
    boots: decorateIdList(boots, lookup),
    core: decorateIdList(core, lookup),
    fourth: decorateIdList(fourth, lookup),
    fifth: decorateIdList(fifth, lookup),
    sixth: decorateIdList(sixth, lookup),
    final: decorateIdList(finalIds, lookup),
    situational: decorateIdList(later, lookup),
  };
}

function funBuildItems(build) {
  return (build && build.items ? build.items : [])
    .map((item) => ({
      id: asId(item.gameItemId || item.id),
      name: item.name || "",
      icon: item.icon || "",
      gameItemId: String(item.gameItemId || item.id || ""),
    }))
    .filter((item) => item.id > 0);
}

const itemBuildExports = {
  BOOT_IDS,
  asId,
  uniqueIds,
  uniqueStarterItems,
  uniqueStarterIds,
  slugify,
  compactBuildName,
  itemSetTitle,
  shortFunBuildName,
  assembleFinalBuild,
  situationalFrom,
  withFinalBuild,
  decorateIdList,
  funBuildItems,
};

if (typeof module === "object" && module.exports) {
  module.exports = itemBuildExports;
}
if (typeof window !== "undefined") {
  window.MayhemItemBuild = itemBuildExports;
}
