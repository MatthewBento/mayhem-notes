"use strict";

const isNode = typeof module === "object" && module.exports && typeof require === "function";
const itemBuildApi = isNode ? require("./itemBuild") : typeof window !== "undefined" ? window.MayhemItemBuild : {};
const skillApi = isNode ? require("./skillLevel") : typeof window !== "undefined" ? window.MayhemSkillLevel : {};
const guideUniqueStarters = itemBuildApi.uniqueStarterItems;
const guideSkillPathFor = skillApi.skillPathFor;
const guideSkillHighlight = skillApi.skillHighlightState;

const STYLE_NAMES = {
  8000: "Precision",
  8100: "Domination",
  8200: "Sorcery",
  8300: "Inspiration",
  8400: "Resolve",
};

const STYLE_ICONS = {
  8000: "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/7201_precision.png",
  8100: "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/7200_domination.png",
  8200: "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/7202_sorcery.png",
  8300: "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/7203_whimsy.png",
  8400: "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/7204_resolve.png",
};

function isMayhemMode(mode) {
  const value = String(mode || "").toLowerCase();
  return value === "mayhem" || value === "custom-mayhem" || value === "kiwi";
}

function isRiftOrAramMode(mode) {
  const value = String(mode || "").toLowerCase();
  return (
    value === "sr" ||
    value === "custom-sr" ||
    value === "aram" ||
    value === "custom-aram" ||
    value === "classic"
  );
}

function allowsMayhemLiveData(mode) {
  return isMayhemMode(mode);
}

function isFunBuildChoice(choice) {
  return Boolean(choice && (choice.funBuildId || choice.kind === "fun"));
}

function filterLiveBuilds(mode, builds) {
  const rows = Array.isArray(builds) ? builds : [];
  if (allowsMayhemLiveData(mode)) return rows;
  return rows.filter((choice) => !isFunBuildChoice(choice));
}

function liveFunBuildsForMode(mode, payload) {
  if (!allowsMayhemLiveData(mode)) return null;
  if (!payload || !(payload.builds || []).length) return null;
  return payload;
}

function playerCount(roster) {
  if (!roster || roster.waiting) return 0;
  return ((roster.blue || []).length + (roster.red || []).length) || 0;
}

function normalizeLiveView(view) {
  return view === "players" ? "players" : "guide";
}

function livePanels(view) {
  const next = normalizeLiveView(view);
  return {
    view: next,
    showGuide: next === "guide",
    showPlayers: next === "players",
  };
}

function modePatchTimer(roster, patch) {
  const bits = [
    roster && roster.gameMode,
    patch || (roster && roster.patch) ? `Patch ${patch || roster.patch}` : "",
    roster && roster.timer,
  ].filter(Boolean);
  return bits.join(" · ");
}

function selectedChoice(build) {
  const builds = filterLiveBuilds(build && build.mode, (build && build.builds) || []);
  if (!builds.length) return null;
  return builds.find((choice) => choice.slug === build.selectedBuildSlug) || builds[0];
}

function winRateBadge(choice) {
  const rate = choice && choice.winRate;
  return rate ? String(rate) : "";
}

function runeColumns(runes) {
  if (!runes || !(runes.selectedPerkIds || []).length) return null;
  const perks = runes.perks || [];
  const byId = {};
  (runes.selectedPerkIds || []).forEach((id, index) => {
    byId[id] = perks[index] || { id, name: "", icon: "" };
  });
  const ids = runes.selectedPerkIds || [];
  const primaryIds = ids.slice(0, 4);
  const secondaryIds = ids.slice(4, 6);
  const shardIds = ids.slice(6, 9);
  const perk = (id) => byId[id] || perks.find((row) => row && row.id === id) || { id, name: "", icon: "" };
  return {
    primaryStyleId: Number(runes.primaryStyleId) || 0,
    subStyleId: Number(runes.subStyleId) || 0,
    primaryStyleName: runes.primaryStyleName || STYLE_NAMES[runes.primaryStyleId] || "Primary",
    subStyleName: runes.subStyleName || STYLE_NAMES[runes.subStyleId] || "Secondary",
    primaryStyleIcon: STYLE_ICONS[runes.primaryStyleId] || "",
    subStyleIcon: STYLE_ICONS[runes.subStyleId] || "",
    keystone: perk(primaryIds[0]),
    primaryMinors: primaryIds.slice(1).map(perk),
    secondaryMinors: secondaryIds.map(perk),
    shards: shardIds.map(perk),
  };
}

function maxOrderLabel(build) {
  const order = skillApi.maxOrderFrom(build?.skills, build?.skillOrder);
  if (!order.length) return "";
  return `Max ${order.join(" › ")}`;
}

function skillGridModel(build, live = {}) {
  const path = guideSkillPathFor(build || {});
  const level = Number(live.level) || 0;
  const abilities = live.abilities || {};
  const completeRanks = ["Q", "W", "E", "R"].every(key => abilities[key] != null);
  const highlight = live.inGame && level > 0 && path.length && completeRanks
    ? guideSkillHighlight({
        championId: build?.championId || live.championName,
        level,
        abilities,
        skillPath: path,
        skills: build && build.skills,
        skillOrder: build && build.skillOrder,
      })
    : { visible: false, ability: null, spentPoints: 0 };
  const nextColumn = highlight.visible ? highlight.nextLevel : 0;
  // Project future columns from the real ranks. League exposes totals, not
  // the chronological order of past clicks, so leave history as the plan.
  const spent = highlight.spentPoints;
  if (nextColumn || spent > 0) {
    const planned = path.slice();
    const ranks = { ...abilities };
    for (let point = spent + 1; point <= 18; point++) {
      const next = guideSkillHighlight({
        championId: build?.championId || live.championName,
        level: Math.max(level, point), abilities: ranks, skillPath: planned,
        skills: build?.skills, skillOrder: build?.skillOrder,
      }).ability;
      if (!next) break;
      path[point - 1] = next;
      ranks[next]++;
    }
  }
  const rows = ["Q", "W", "E", "R"].map((ability) => ({
    ability,
    cells: Array.from({ length: 18 }, (_, index) => ({
      level: index + 1,
      active: path[index] === ability,
      next: nextColumn === index + 1 && path[index] === ability,
    })),
  }));
  return {
    path,
    rows,
    spent,
    nextColumn,
    nextAbility: highlight.ability || "",
    footer:
      highlight.visible && highlight.ability
        ? `Level ${level} · put your next point in ${highlight.ability}`
        : "",
    maxOrder: maxOrderLabel(build),
  };
}

function otherFunBuilds(build) {
  const selected = selectedChoice(build);
  return filterLiveBuilds(build && build.mode, (build && build.builds) || []).filter(
    (choice) => isFunBuildChoice(choice) && (!selected || choice.slug !== selected.slug),
  );
}

function liveGuideModel(input = {}) {
  const build = input.build || null;
  const roster = input.roster || null;
  const mode = (build && build.mode) || (roster && roster.mode) || "";
  const mayhem = allowsMayhemLiveData(mode);
  const builds = filterLiveBuilds(mode, (build && build.builds) || []);
  const choice = selectedChoice({ ...(build || {}), builds, mode });
  const items = (choice && choice.items) || (build && build.items) || {};
  // A variant with its own priority must not inherit another variant's path.
  const plan = choice?.skillOrder || choice?.skills?.length || choice?.skillPath?.length ? choice : build;
  const funActive = Boolean(mayhem && choice && isFunBuildChoice(choice));
  return {
    mode,
    mayhem,
    builds,
    choice,
    funActive,
    showRunes: !mayhem && Boolean(build && build.runes && (build.runes.selectedPerkIds || []).length),
    showSpells: !mayhem && Boolean(build && (build.spells || []).length),
    allowRunes: !mayhem && Boolean(build && build.allowRunes),
    allowSpells: !mayhem && Boolean(build && build.allowSpells),
    starters: guideUniqueStarters(items.starter || []),
    finalItems: (items.final || []).slice(0, 6),
    situational: items.situational || [],
    runes: runeColumns(build && build.runes),
    spells: (build && build.spells) || [],
    skills: skillGridModel(
      {
        championId: build?.championId,
        skillPath: plan?.skillPath,
        skills: plan?.skills,
        skillOrder: plan?.skillOrder,
      },
      input.live || {},
    ),
    otherFunBuilds: mayhem ? otherFunBuilds({ ...(build || {}), builds, mode }) : [],
    sourceLabel: (choice && (choice.sourceLabel || choice.source)) || (build && (build.sourceLabel || build.source)) || "",
    sourceUrl: (choice && choice.sourceUrl) || (build && build.sourceUrl) || "",
    winRate: winRateBadge(choice) || winRateBadge(build),
    liveFunBuilds: liveFunBuildsForMode(mode, input.liveFunBuilds),
  };
}

const liveGuideExports = {
  STYLE_NAMES,
  STYLE_ICONS,
  isMayhemMode,
  isRiftOrAramMode,
  allowsMayhemLiveData,
  isFunBuildChoice,
  filterLiveBuilds,
  liveFunBuildsForMode,
  playerCount,
  normalizeLiveView,
  livePanels,
  modePatchTimer,
  selectedChoice,
  winRateBadge,
  runeColumns,
  maxOrderLabel,
  skillGridModel,
  otherFunBuilds,
  liveGuideModel,
};

if (typeof module === "object" && module.exports) {
  module.exports = liveGuideExports;
}
if (typeof window !== "undefined") {
  window.MayhemLiveGuide = liveGuideExports;
}
