"use strict";

const BASIC = ["Q", "W", "E"];
const R_LEVELS = new Set([6, 11, 16]);

function rankOf(abilities, key) {
  const value = abilities && abilities[key];
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function spentPoints(abilities) {
  return rankOf(abilities, "Q") + rankOf(abilities, "W") + rankOf(abilities, "E") + rankOf(abilities, "R");
}

function unspentPoints(level, abilities) {
  const champLevel = Number(level) || 0;
  return Math.max(0, champLevel - spentPoints(abilities));
}

function maxBasicRank(level) {
  return Math.ceil((Number(level) || 0) / 2);
}

function canRank(ability, abilities, level) {
  const key = String(ability || "").toUpperCase();
  const champLevel = Number(level) || 0;
  if (!["Q", "W", "E", "R"].includes(key) || champLevel < 1) return false;
  const current = rankOf(abilities, key);
  if (key === "R") {
    if (current >= 3) return false;
    if (champLevel < 6) return false;
    if (current === 0) return champLevel >= 6;
    if (current === 1) return champLevel >= 11;
    return champLevel >= 16;
  }
  if (current >= 5) return false;
  return current + 1 <= maxBasicRank(champLevel);
}

function normalizePath(path) {
  return (Array.isArray(path) ? path : String(path || "").split(/[^QWER]+/i))
    .map((letter) => String(letter || "").toUpperCase())
    .filter((letter) => /^[QWER]$/.test(letter));
}

function maxOrderFrom(skills, skillOrder) {
  const fromSkills = normalizePath(skills);
  if (fromSkills.length) return fromSkills.filter((letter, index) => fromSkills.indexOf(letter) === index);
  return String(skillOrder || "")
    .split(/[^QWER]+/i)
    .map((part) => part.toUpperCase())
    .filter((letter) => /^[QWER]$/.test(letter))
    .filter((letter, index, list) => list.indexOf(letter) === index);
}

function expandMaxOrder(maxOrder) {
  const order = maxOrderFrom(maxOrder);
  const basics = order.filter((letter) => BASIC.includes(letter));
  for (const letter of BASIC) {
    if (!basics.includes(letter)) basics.push(letter);
  }
  const path = [];
  const ranks = { Q: 0, W: 0, E: 0, R: 0 };
  for (let level = 1; level <= 18; level += 1) {
    let pick = level <= 3 ? basics[level - 1] : "";
    if (R_LEVELS.has(level) && canRank("R", ranks, level)) pick = "R";
    if (!pick) {
      pick = basics.find((letter) => canRank(letter, ranks, level)) || "";
    }
    if (!pick) {
      pick = ["Q", "W", "E", "R"].find((letter) => canRank(letter, ranks, level)) || "";
    }
    if (!pick) break;
    ranks[pick] += 1;
    path.push(pick);
  }
  return path;
}

// Jayce and Aphelios spend all 18 points on three six-rank slots.
// Udyr can level his stance on R from level one.
function alternatePath(champ, order) {
  if (!["jayce","aphelios","udyr"].includes(champ)) return null;
  const keys = champ === "udyr" ? ["R","W","E","Q"] : [...new Set([...order, ...BASIC])].filter(k=>k!=="R");
  const ranks = {Q:0,W:0,E:0,R:0};
  return Array.from({length:18}, (_, i) => {
    const key = i < 3 && champ !== "aphelios" ? keys[i] :
      keys.find(k=>ranks[k] < Math.min(6, Math.ceil((i+1)/2)));
    ranks[key]++;
    return key;
  });
}

function invested(input) {
  const champ = String(input.championId || "").toLowerCase();
  const ranks = {...input.abilities};
  if (["karma","nidalee","elise"].includes(champ)) ranks.R = Math.max(0,rankOf(ranks,"R")-1);
  if (["jayce","aphelios"].includes(champ)) ranks.R = 0;
  return ranks;
}

function skillPathFor(build) {
  const special = alternatePath(String(build?.championId || "").toLowerCase(), maxOrderFrom(build?.skills, build?.skillOrder));
  if (special) return special;
  const path = normalizePath(build && build.skillPath);
  if (path.length >= 18) return path.slice(0, 18);
  if (path.length > 0 && path.length < 18) {
    const order = maxOrderFrom(build?.skills, build?.skillOrder);
    const filled = expandMaxOrder(order.length ? order : path);
    return path.concat(filled.slice(path.length)).slice(0, 18);
  }
  const maxOrder = maxOrderFrom(build && build.skills, build && build.skillOrder);
  if (!maxOrder.length) return [];
  return expandMaxOrder(maxOrder);
}

function nextSkillToLevel(input = {}) {
  const level = Number(input.level) || 0;
  const abilities = invested(input);
  if (["Q", "W", "E", "R"].some(key => abilities[key] == null)) return null;
  const unspent = unspentPoints(level, abilities);
  if (unspent <= 0 || level < 1) return null;
  const champ = String(input.championId || "").toLowerCase();
  if (["jayce","aphelios","udyr"].includes(champ)) {
    const remaining = {...abilities};
    for (const letter of skillPathFor(input)) {
      if (remaining[letter] > 0) remaining[letter]--;
      else if (abilities[letter] < Math.min(6, Math.ceil(level/2))) return letter;
    }
    return null;
  }
  // Catch up on an available ultimate before repairing skipped basic ranks.
  if (canRank("R", abilities, level)) return "R";
  const path = skillPathFor(input);
  if (path.length < 1) return null;
  // Consume ranks already learned, including points spent out of order.
  const remaining = { ...abilities };
  for (const letter of path) {
    if (remaining[letter] > 0) {
      remaining[letter]--;
    } else if (canRank(letter, abilities, level)) {
      return letter;
    }
  }
  for (const letter of ["R", "Q", "W", "E"]) {
    if (canRank(letter, abilities, level) && (letter !== "R" || R_LEVELS.has(level) || rankOf(abilities, "R") > 0)) {
      if (canRank(letter, abilities, level)) return letter;
    }
  }
  return ["Q", "W", "E", "R"].find((letter) => canRank(letter, abilities, level)) || null;
}

function skillHighlightState(input = {}) {
  const ability = nextSkillToLevel(input);
  const unspent = unspentPoints(input.level, invested(input));
  if (!ability || unspent <= 0) {
    return { visible: false, ability: null, unspentPoints: unspent, spentPoints: spentPoints(invested(input)) };
  }
  return {
    visible: true,
    ability,
    unspentPoints: unspent,
    spentPoints: spentPoints(invested(input)),
    nextLevel: spentPoints(invested(input)) + 1,
  };
}

const skillLevelExports = {
  spentPoints,
  unspentPoints,
  canRank,
  expandMaxOrder,
  skillPathFor,
  nextSkillToLevel,
  skillHighlightState,
  maxOrderFrom,
};

if (typeof module === "object" && module.exports) {
  module.exports = skillLevelExports;
}
if (typeof window !== "undefined") {
  window.MayhemSkillLevel = skillLevelExports;
}
