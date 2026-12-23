"use strict";

const fs = require("fs");
const path = require("path");

function bundledFunBuildsPath() {
  return path.join(__dirname, "..", "..", "bundled", "fun-builds.json");
}

function readFunBuilds(file) {
  const target = file || bundledFunBuildsPath();
  return JSON.parse(fs.readFileSync(target, "utf8"));
}

function lower(value) {
  return String(value || "").toLowerCase();
}

function includesQuery(value, query) {
  return lower(value).includes(query);
}

function indexItems(itemsFile) {
  const byName = {};
  for (const row of (itemsFile && itemsFile.rows) || []) {
    const name = row.name && row.name.en;
    if (!name) continue;
    byName[lower(name)] = {
      name,
      itemId: row.itemId || "",
      gameItemId: row.gameItemId || "",
    };
  }
  return byName;
}

function championMeta(championsFile) {
  const byName = {};
  const byId = {};
  for (const row of (championsFile && championsFile.rows) || []) {
    const name = (row.name && row.name.en) || row.championId;
    const entry = {
      championId: row.championId,
      name,
      slug: row.slug || "",
    };
    byName[name] = entry;
    byId[row.championId] = entry;
  }
  return { byName, byId };
}

function decorateBuild(build, extras) {
  const catalog = extras.catalogById || {};
  const itemsByName = extras.itemsByName || {};
  const champions = extras.champions || { byName: {}, byId: {} };
  const champ = champions.byName[build.champion] || champions.byId[build.championId] || null;
  return {
    ...build,
    championId: build.championId || (champ && champ.championId) || "",
    championPortraitId: (champ && champ.championId) || build.championId || "",
    augments: (build.augments || []).map((augment) => {
      const known = catalog[augment.augmentId] || {};
      return {
        ...augment,
        icon: known.icon || "",
        rarity: augment.rarity || known.rarity || "",
      };
    }),
    items: (build.items || []).map((name) => {
      const item = itemsByName[lower(name)] || {};
      return {
        name,
        gameItemId: item.gameItemId || "",
        itemId: item.itemId || "",
      };
    }),
    sourceLabel: sourceLabel(build.sources),
    sourceUrl: ((build.sources || [])[0] && build.sources[0].url) || "",
  };
}

function sourceLabel(sources) {
  const sites = [];
  for (const source of sources || []) {
    const site = source.site || "";
    if (site && !sites.includes(site)) sites.push(site);
  }
  if (!sites.length) return "";
  return sites.join(" + ");
}

function ratingRank(rating) {
  const key = String(rating || "").trim().toUpperCase();
  if (key === "S+") return 0;
  if (key === "S") return 1;
  if (key === "A") return 2;
  if (key === "B") return 3;
  if (key === "C") return 4;
  if (key === "D") return 5;
  return 9;
}

function sortIdsByRating(ids, byId) {
  return (ids || []).slice().sort((leftId, rightId) => {
    const left = byId[leftId];
    const right = byId[rightId];
    return ratingRank(left && left.sourceRating) - ratingRank(right && right.sourceRating);
  });
}

function sortIdMap(map, byId) {
  const next = {};
  for (const [name, ids] of Object.entries(map || {})) {
    next[name] = sortIdsByRating(ids, byId);
  }
  return next;
}

function indexFunBuilds(data, extras = {}) {
  const builds = Array.isArray(data.builds) ? data.builds : [];
  const traps = Array.isArray(data.traps) ? data.traps : [];
  const byId = {};
  for (const build of builds) byId[build.id] = decorateBuild(build, extras);
  const trapById = {};
  for (const trap of traps) trapById[trap.id] = decorateBuild(trap, extras);

  const byChampion = sortIdMap(data.byChampion, byId);
  const byAugment = sortIdMap(data.byAugment, byId);

  const champions = [];
  const championNames = Object.keys(byChampion).sort((a, b) => a.localeCompare(b));
  for (const name of championNames) {
    const ids = byChampion[name] || [];
    const meta = extras.champions && extras.champions.byName[name];
    champions.push({
      name,
      championId: (meta && meta.championId) || (ids[0] && byId[ids[0]] && byId[ids[0]].championId) || "",
      portraitId: (meta && meta.championId) || "",
      buildCount: ids.length,
      trapCount: traps.filter((trap) => trap.champion === name).length,
      buildIds: ids.slice(),
    });
  }

  const trapOnly = [];
  for (const trap of traps) {
    if (championNames.includes(trap.champion)) continue;
    if (trapOnly.some((row) => row.name === trap.champion)) continue;
    const meta = extras.champions && extras.champions.byName[trap.champion];
    trapOnly.push({
      name: trap.champion,
      championId: (meta && meta.championId) || trap.championId || "",
      portraitId: (meta && meta.championId) || trap.championId || "",
      buildCount: 0,
      trapCount: traps.filter((row) => row.champion === trap.champion).length,
      buildIds: [],
    });
  }
  trapOnly.sort((a, b) => a.name.localeCompare(b.name));

  const coverageByName = {};
  for (const row of data.augmentCoverage || []) coverageByName[row.name] = row;

  const augments = [];
  for (const name of Object.keys(byAugment)) {
    const ids = byAugment[name] || [];
    const coverage = coverageByName[name] || {};
    const known = (extras.catalogList || []).find((entry) => entry.name === name) || {};
    const champs = new Set();
    for (const id of ids) {
      const build = byId[id];
      if (build) champs.add(build.champion);
    }
    augments.push({
      name,
      augmentId: coverage.augmentId || known.augmentId || "",
      rarity: coverage.rarity || known.rarity || "",
      description: coverage.description || known.effect || "",
      icon: known.icon || "",
      buildCount: ids.length,
      championCount: champs.size || (coverage.champions || []).length,
      buildIds: ids.slice(),
    });
  }
  augments.sort((a, b) => b.buildCount - a.buildCount || a.name.localeCompare(b.name));

  const trapsByChampion = {};
  for (const trap of traps) {
    if (!trapsByChampion[trap.champion]) trapsByChampion[trap.champion] = [];
    trapsByChampion[trap.champion].push(trapById[trap.id]);
  }

  return {
    patch: (data.meta && data.meta.patch) || "26.24",
    totals: (data.meta && data.meta.totals) || {},
    builds: builds.map((build) => byId[build.id]),
    traps: traps.map((trap) => trapById[trap.id]),
    byId,
    champions,
    trapOnlyChampions: trapOnly,
    augments,
    trapsByChampion,
    byChampion,
    byAugment,
  };
}

function buildMatches(build, query) {
  if (!query) return true;
  if (includesQuery(build.champion, query)) return true;
  if (includesQuery(build.title, query)) return true;
  if (includesQuery(build.playstyleTag, query)) return true;
  if (includesQuery(build.whyItWorks, query)) return true;
  if ((build.augments || []).some((augment) => includesQuery(augment.name, query))) return true;
  if ((build.items || []).some((item) => includesQuery(item.name || item, query))) return true;
  return false;
}

function searchChampions(index, query) {
  const q = lower(query).trim();
  const rows = [...(index.champions || []), ...(index.trapOnlyChampions || [])];
  if (!q) return index.champions || [];
  return rows.filter((champ) => {
    if (includesQuery(champ.name, q)) return true;
    const builds = (champ.buildIds || []).map((id) => index.byId[id]).filter(Boolean);
    if (builds.some((build) => buildMatches(build, q))) return true;
    const traps = (index.trapsByChampion && index.trapsByChampion[champ.name]) || [];
    return traps.some((trap) => buildMatches(trap, q));
  });
}

function searchAugments(index, query) {
  const q = lower(query).trim();
  if (!q) return index.augments || [];
  return (index.augments || []).filter((augment) => {
    if (includesQuery(augment.name, q)) return true;
    if (includesQuery(augment.description, q)) return true;
    const builds = (augment.buildIds || []).map((id) => index.byId[id]).filter(Boolean);
    return builds.some((build) => buildMatches(build, q));
  });
}

function buildsForChampion(index, championName) {
  const ids = (index.byChampion && index.byChampion[championName]) || [];
  return ids.map((id) => index.byId[id]).filter(Boolean);
}

function buildsForAugment(index, augmentName) {
  const ids = (index.byAugment && index.byAugment[augmentName]) || [];
  return ids.map((id) => index.byId[id]).filter(Boolean);
}

function trapsForChampion(index, championName) {
  return (index.trapsByChampion && index.trapsByChampion[championName]) || [];
}

function championKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function buildsForLiveChampion(index, championName, championId) {
  if (!index) return [];
  const names = [championName, championId].filter(Boolean);
  const keys = new Set(names.map(championKey));
  const rows = [...(index.champions || []), ...(index.trapOnlyChampions || [])];
  const match = rows.find(
    (row) => keys.has(championKey(row.name)) || keys.has(championKey(row.championId)),
  );
  if (!match) {
    const byId = Object.values(index.byId || {}).filter(
      (build) => keys.has(championKey(build.champion)) || keys.has(championKey(build.championId)),
    );
    return byId;
  }
  return (match.buildIds || []).map((id) => index.byId[id]).filter(Boolean);
}

function shortWhy(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= 110) return clean;
  const cut = clean.slice(0, 107);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(" "));
  return `${(stop > 40 ? cut.slice(0, stop) : cut).trim()}…`;
}

function funBuildCallout(index, championName, championId, augmentName) {
  const key = championKey(augmentName);
  if (!key) return null;
  const matches = buildsForLiveChampion(index, championName, championId).filter((build) =>
    (build.augments || []).some((augment) => championKey(augment.name) === key),
  );
  if (!matches.length) return null;
  const first = matches[0];
  return {
    badge: "Fun build",
    titles: matches.map((build) => build.title).filter(Boolean),
    why: shortWhy(first.whyItWorks),
    buildIds: matches.map((build) => build.id),
  };
}

module.exports = {
  bundledFunBuildsPath,
  readFunBuilds,
  indexItems,
  championMeta,
  indexFunBuilds,
  searchChampions,
  searchAugments,
  buildsForChampion,
  buildsForAugment,
  trapsForChampion,
  buildsForLiveChampion,
  funBuildCallout,
  sourceLabel,
  ratingRank,
};
