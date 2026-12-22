"use strict";

const ROLE_TO_OPGG = {
  top: "top",
  jungle: "jungle",
  middle: "mid",
  mid: "mid",
  bottom: "adc",
  adc: "adc",
  utility: "support",
  support: "support",
};

const ROLE_TO_UGG = {
  jungle: "1",
  support: "2",
  adc: "3",
  bottom: "3",
  top: "4",
  mid: "5",
  middle: "5",
};

const UGG_RANK_ORDER = ["10", "11", "8", "9", "7", "6", "5", "4", "3", "2", "1"];

function extractNextFlight(html) {
  const text = String(html || "");
  const parts = [];
  const pattern = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  let match;
  while ((match = pattern.exec(text))) {
    try {
      parts.push(JSON.parse(match[1]));
    } catch (_error) {
      /* skip a broken chunk */
    }
  }
  if (parts.length) return parts.join("");
  return text;
}

function sliceBalanced(text, start, open, close) {
  if (!text || start < 0 || start >= text.length || text[start] !== open) return "";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i += 1) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      continue;
    }
    if (c === open) depth += 1;
    else if (c === close) {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return "";
}

function parseJsonAt(text, marker) {
  const index = text.indexOf(marker);
  if (index < 0) return null;
  const start = index + marker.length - 1;
  const open = text[start];
  const close = open === "[" ? "]" : open === "{" ? "}" : "";
  if (!close) return null;
  const blob = sliceBalanced(text, start, open, close);
  if (!blob) return null;
  try {
    return JSON.parse(blob);
  } catch (_error) {
    return null;
  }
}

function activeIds(rows, perRow) {
  const ids = [];
  for (const row of rows || []) {
    const active = (row || []).filter((perk) => perk && perk.isActive).map((perk) => Number(perk.id));
    if (perRow) ids.push(...active.slice(0, perRow));
    else ids.push(...active);
  }
  return ids.filter((id) => Number.isInteger(id) && id > 0);
}

function namedPerks(rows) {
  const list = [];
  for (const row of rows || []) {
    for (const perk of row || []) {
      if (perk && perk.isActive) {
        list.push({
          id: Number(perk.id),
          name: perk.name || "",
          icon: perk.image_url || "",
        });
      }
    }
  }
  return list;
}

function itemIdsBetween(text, fromKey, toKey) {
  const start = text.indexOf(`"${fromKey}"`);
  if (start < 0) return [];
  let end = text.length;
  if (toKey) {
    const next = text.indexOf(`"${toKey}"`, start + fromKey.length + 2);
    if (next > start) end = next;
  }
  const segment = text.slice(start, Math.min(end, start + 6000));
  const ids = [];
  const pattern = /"metaType":"item","metaId":(\d+)/g;
  let match;
  while ((match = pattern.exec(segment))) ids.push(Number(match[1]));
  return ids;
}

function uniqueIds(ids) {
  const seen = new Set();
  const out = [];
  for (const id of ids || []) {
    const value = Number(id);
    if (!Number.isInteger(value) || value <= 0 || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function parseOpggRunes(text) {
  const pages = parseJsonAt(text, '"rune_pages":[');
  if (!Array.isArray(pages) || !pages[0] || !Array.isArray(pages[0].builds) || !pages[0].builds[0]) {
    return null;
  }
  const build = pages[0].builds[0];
  const imported = pages[0].importClientData || build.importClientData || null;
  const primaryStyleId = Number(
    (build.primary_perk_style && build.primary_perk_style.id) ||
      build.primary_page_id ||
      (imported && imported.primaryStyleId) ||
      0,
  );
  const subStyleId = Number(
    (build.perk_sub_style && build.perk_sub_style.id) ||
      build.secondary_page_id ||
      (imported && imported.subStyleId) ||
      0,
  );

  let selectedPerkIds = [];
  if (Array.isArray(build.primary_rune_ids) && Array.isArray(build.secondary_rune_ids) && Array.isArray(build.stat_mod_ids)) {
    selectedPerkIds = [...build.primary_rune_ids, ...build.secondary_rune_ids, ...build.stat_mod_ids].map(Number);
  } else {
    const main = activeIds(build.main_runes, 1);
    const sub = activeIds(build.sub_runes, 2);
    const shards = activeIds(build.shards, 1);
    selectedPerkIds = [...main, ...sub, ...shards];
  }
  if (selectedPerkIds.length !== 9 && imported && Array.isArray(imported.selectedPerkIds)) {
    selectedPerkIds = imported.selectedPerkIds.map(Number);
  }
  if (selectedPerkIds.length !== 9 || selectedPerkIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    return null;
  }
  if (!primaryStyleId || !subStyleId) return null;

  const named = [
    ...namedPerks(build.main_runes),
    ...namedPerks(build.sub_runes),
    ...namedPerks(build.shards),
  ];
  const byId = {};
  for (const perk of named) byId[perk.id] = perk;

  return {
    primaryStyleId,
    subStyleId,
    primaryStyleName: (build.primary_perk_style && build.primary_perk_style.name) || "",
    subStyleName: (build.perk_sub_style && build.perk_sub_style.name) || "",
    selectedPerkIds,
    perks: selectedPerkIds.map((id) => byId[id] || { id, name: "", icon: "" }),
  };
}

function parseOpggSpells(text) {
  const spells = [];
  const pattern = /"spell_[01]",\{"metaId":(\d+),"metaType":"spell"/g;
  let match;
  while ((match = pattern.exec(text))) {
    const id = Number(match[1]);
    if (Number.isInteger(id) && id > 0 && !spells.includes(id)) spells.push(id);
    if (spells.length === 2) break;
  }
  return spells;
}

function parseOpggSkills(text) {
  const order = [];
  const pattern = /"metaType":"skill"[^}]*"extraData":"([QWER])"/g;
  let match;
  while ((match = pattern.exec(text))) {
    if (!order.includes(match[1])) order.push(match[1]);
  }
  return order;
}

function parseOpggItems(text) {
  const starter = itemIdsBetween(text, "starter_items_0", "boots_0");
  const boots = itemIdsBetween(text, "boots_0", "core_items_0");
  const core = itemIdsBetween(text, "core_items_0", "core_items_1");
  const situational = [];
  for (let index = 1; index < 8; index += 1) {
    const next = text.indexOf(`"core_items_${index}"`);
    if (next < 0) break;
    const ids = itemIdsBetween(text, `core_items_${index}`, `core_items_${index + 1}`);
    for (const id of ids) {
      if (!core.includes(id) && !situational.includes(id)) situational.push(id);
    }
  }
  return {
    starter: starter.filter((id) => id > 0),
    boots: uniqueIds(boots),
    core: uniqueIds(core.length ? core : itemIdsBetween(text, "core_items_0", "")),
    situational,
  };
}

function parseOpggBuild(html) {
  const text = extractNextFlight(html);
  const runes = parseOpggRunes(text);
  const items = parseOpggItems(text);
  const spells = parseOpggSpells(text);
  const skills = parseOpggSkills(text);
  if (!runes && !items.core.length && !items.starter.length) return null;
  return {
    source: "OP.GG",
    runes,
    spells,
    items,
    skills,
    skillOrder: skills.join(" > "),
  };
}

function perkIndex(perkstyles) {
  const byId = {};
  for (const style of (perkstyles && perkstyles.styles) || []) {
    (style.slots || []).forEach((slot, slotIndex) => {
      for (const perk of slot.perks || []) {
        const id = Number(typeof perk === "object" ? perk.id : perk);
        if (!id) continue;
        byId[id] = {
          id,
          styleId: Number(style.id),
          slotIndex,
          type: slot.type || "",
          name: (typeof perk === "object" && perk.name) || "",
        };
      }
    });
  }
  return byId;
}

function orderPerkSlots(primaryStyleId, subStyleId, perkIds, shardIds, perkstyles) {
  const index = perkIndex(perkstyles);
  const primary = [0, 0, 0, 0];
  const secondary = [];
  for (const raw of perkIds || []) {
    const id = Number(raw);
    const info = index[id];
    if (!info) continue;
    if (info.styleId === Number(primaryStyleId) && info.slotIndex >= 0 && info.slotIndex <= 3) {
      primary[info.slotIndex] = id;
    } else if (info.styleId === Number(subStyleId) && info.slotIndex >= 1 && info.slotIndex <= 3) {
      secondary.push({ slot: info.slotIndex, id });
    }
  }
  secondary.sort((a, b) => a.slot - b.slot);
  const shards = (shardIds || []).map(Number).filter((id) => id > 0);
  const selected = [...primary, ...secondary.slice(0, 2).map((row) => row.id), ...shards.slice(0, 3)];
  if (selected.length !== 9 || selected.some((id) => !id)) return null;
  return selected;
}

function pickUggRank(regionData, preferRank) {
  if (!regionData || typeof regionData !== "object") return null;
  if (preferRank && regionData[preferRank]) return regionData[preferRank];
  for (const rank of UGG_RANK_ORDER) {
    if (regionData[rank]) return regionData[rank];
  }
  const keys = Object.keys(regionData);
  return keys.length ? regionData[keys[0]] : null;
}

function pickUggRoleNode(rankData, mode, role) {
  if (!rankData || typeof rankData !== "object") return null;
  if (mode === "aram") {
    return rankData["6"] || rankData[6] || null;
  }
  const roleKey = ROLE_TO_UGG[String(role || "").toLowerCase()] || "";
  if (roleKey && rankData[roleKey]) return rankData[roleKey];
  let best = null;
  let bestGames = -1;
  for (const key of Object.keys(rankData)) {
    const node = rankData[key];
    const games = Array.isArray(node) && Array.isArray(node[0]) && Array.isArray(node[0][0]) ? Number(node[0][0][1]) || 0 : 0;
    if (games > bestGames) {
      best = node;
      bestGames = games;
    }
  }
  return best;
}

function parseUggBuild(payload, options = {}) {
  const data = payload && payload.data && typeof payload.data === "object" ? payload.data : payload;
  if (!data || typeof data !== "object") return null;
  const region = data[options.region || "12"] || data["12"] || data[12];
  const rankData = pickUggRank(region, options.rank || "10");
  const roleNode = pickUggRoleNode(rankData, options.mode, options.role);
  const overview = Array.isArray(roleNode) ? roleNode[0] : null;
  if (!Array.isArray(overview) || !Array.isArray(overview[0])) return null;

  const runeRow = overview[0];
  const spellRow = overview[1];
  const starterRow = overview[2];
  const coreRow = overview[3];
  const skillRow = overview[4];
  const shardRow = overview[8];

  const primaryStyleId = Number(runeRow[2]) || 0;
  const subStyleId = Number(runeRow[3]) || 0;
  const rawPerks = Array.isArray(runeRow[4]) ? runeRow[4] : [];
  const shards = Array.isArray(shardRow && shardRow[2]) ? shardRow[2] : [];
  const selectedPerkIds = orderPerkSlots(primaryStyleId, subStyleId, rawPerks, shards, options.perkstyles);
  const spells = Array.isArray(spellRow && spellRow[2]) ? spellRow[2].map(Number).filter((id) => id > 0) : [];
  const starter = Array.isArray(starterRow && starterRow[2]) ? starterRow[2].map(Number).filter((id) => id > 0) : [];
  const coreItems = Array.isArray(coreRow && coreRow[2]) ? coreRow[2].map(Number).filter((id) => id > 0) : [];
  const skillOrder = (skillRow && skillRow[3]) || "";
  const skills = String(skillOrder)
    .split("")
    .filter((letter) => "QWER".includes(letter));

  const boots = [];
  const core = [];
  for (const id of coreItems) {
    if ([3006, 3009, 3020, 3047, 3111, 3117, 3158].includes(id) && !boots.length) boots.push(id);
    else core.push(id);
  }

  return {
    source: "U.GG",
    runes: selectedPerkIds
      ? {
          primaryStyleId,
          subStyleId,
          primaryStyleName: "",
          subStyleName: "",
          selectedPerkIds,
          perks: selectedPerkIds.map((id) => ({ id, name: "", icon: "" })),
        }
      : null,
    spells,
    items: {
      starter,
      boots,
      core,
      situational: [],
    },
    skills,
    skillOrder: skills.length ? skills.join(" > ") : String(skillOrder || ""),
  };
}

function championSlug(championId, slug) {
  const raw = String(slug || championId || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return raw;
}

function opggBuildUrl(slug, mode, role) {
  const champ = championSlug(slug);
  if (!champ) return "";
  if (mode === "aram") return `https://op.gg/lol/modes/aram/${champ}/build`;
  const mapped = ROLE_TO_OPGG[String(role || "").toLowerCase()] || "";
  return mapped
    ? `https://op.gg/lol/champions/${champ}/build/${mapped}`
    : `https://op.gg/lol/champions/${champ}/build`;
}

function uggBuildUrl(slug, mode) {
  const champ = championSlug(slug);
  if (!champ) return "";
  if (mode === "aram") return `https://u.gg/lol/champions/${champ}/aram-builds`;
  return `https://u.gg/lol/champions/${champ}/build`;
}

function patchUnderscore(version) {
  const match = String(version || "").match(/(\d+)\.(\d+)/);
  if (!match) return "";
  return `${match[1]}_${match[2]}`;
}

module.exports = {
  ROLE_TO_OPGG,
  ROLE_TO_UGG,
  extractNextFlight,
  parseOpggBuild,
  parseUggBuild,
  orderPerkSlots,
  championSlug,
  opggBuildUrl,
  uggBuildUrl,
  patchUnderscore,
};
