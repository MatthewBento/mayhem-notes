"use strict";

const isNode = typeof module === "object" && module.exports && typeof require === "function";
const parserApi = isNode ? require("./buildParser") : {};
const extractNextFlight = parserApi.extractNextFlight || ((html) => String(html || ""));

function decode(text) {
  return String(text || "")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function champKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function formatWinRate(value) {
  if (value == null || value === "") return "";
  if (typeof value === "string" && /%$/.test(value.trim())) return value.trim();
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  const pct = number <= 1 ? number * 100 : number;
  return `${pct.toFixed(2)}%`;
}

function parseMayhemTierList(html) {
  const text = String(html || "");
  const rows = [];
  const pattern =
    /<a href="\/build\/([^"]+)\/" class="champion-card[\s\S]*?data-win-rate="([0-9.]+)"[\s\S]*?(?:champion-tier-chip[^>]*>\s*([SABCD]\+?))[\s\S]*?(?:champion-card-name"[^>]*>([^<]+))?/gi;
  let match;
  const seen = new Set();
  while ((match = pattern.exec(text))) {
    const slug = champKey(match[1]);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    rows.push({
      slug,
      championId: match[1],
      name: decode(match[4] || ""),
      winRate: formatWinRate(match[2]),
      tier: String(match[3] || "").toUpperCase(),
      source: "arammayhem.com",
    });
  }
  return rows;
}

function parseOpggAramTiers(html) {
  const text = extractNextFlight(html);
  const rows = [];
  const pattern =
    /\{"key":"([^"]+)","name":"([^"]+)","image_url":"[^"]+","id":(\d+),"is_rotation":(?:true|false),"is_rip":(?:true|false),"win_rate":([0-9.]+),"pick_rate":([0-9.]+),"tier":(\d+),"rank":(\d+)\}/g;
  let match;
  const seen = new Set();
  while ((match = pattern.exec(text))) {
    const slug = champKey(match[1]);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    rows.push({
      slug,
      championId: match[1],
      name: decode(match[2]),
      numericId: Number(match[3]) || 0,
      winRate: formatWinRate(match[4]),
      pickRate: formatWinRate(match[5]),
      tier: String(match[6] || ""),
      rank: Number(match[7]) || 0,
      source: "OP.GG",
    });
  }
  return rows;
}

function indexChampStats(rows) {
  const bySlug = {};
  const byNumeric = {};
  const byName = {};
  for (const row of rows || []) {
    if (row.slug) bySlug[row.slug] = row;
    if (row.championId) bySlug[champKey(row.championId)] = row;
    if (row.numericId) byNumeric[Number(row.numericId)] = row;
    if (row.name) byName[champKey(row.name)] = row;
  }
  return { bySlug, byNumeric, byName, rows: rows || [] };
}

function lookupChampStats(index, champion) {
  if (!index || !champion) return null;
  if (champion.numericId && index.byNumeric[Number(champion.numericId)]) {
    return index.byNumeric[Number(champion.numericId)];
  }
  const keys = [champion.slug, champion.championId, champion.name].map(champKey).filter(Boolean);
  for (const key of keys) {
    if (index.bySlug[key]) return index.bySlug[key];
    if (index.byName[key]) return index.byName[key];
  }
  return null;
}

function benchChampionIds(session) {
  const ids = [];
  for (const row of (session && session.benchChampions) || []) {
    const id = Number(row && (row.championId || row.championID)) || 0;
    if (id > 0 && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function champSelectOptions(input = {}) {
  const currentId = Number(input.championNumericId) || 0;
  const benchIds = Array.isArray(input.benchChampionIds) ? input.benchChampionIds : benchChampionIds(input.session);
  const resolve = typeof input.resolveChampion === "function" ? input.resolveChampion : (id) => ({ numericId: id });
  const statsIndex = input.statsIndex || indexChampStats(input.statsRows || []);
  const options = [];
  const seen = new Set();
  const push = (numericId, current) => {
    const id = Number(numericId) || 0;
    if (!id || seen.has(id)) return;
    seen.add(id);
    const champ = resolve(id) || { numericId: id };
    const stats = lookupChampStats(statsIndex, { ...champ, numericId: id });
    options.push({
      numericId: id,
      championId: champ.championId || champ.slug || "",
      championName: champ.name || champ.championName || "",
      current: Boolean(current),
      winRate: (stats && stats.winRate) || "",
      tier: (stats && stats.tier) || "",
      rank: (stats && stats.rank) || 0,
      source: (stats && stats.source) || "",
    });
  };
  if (currentId) push(currentId, true);
  for (const id of benchIds) push(id, id === currentId);
  const rated = options.filter((row) => row.winRate);
  const best = rated.reduce((max, row) => {
    const value = Number(String(row.winRate).replace("%", ""));
    return Number.isFinite(value) && value > max ? value : max;
  }, -1);
  return options.map((row) => ({
    ...row,
    best: Boolean(row.winRate) && Number(String(row.winRate).replace("%", "")) === best,
    winRateLabel: row.winRate || "—",
    tierLabel: row.tier || "—",
  }));
}

function statsModeFor(mode) {
  const key = String((mode && (mode.buildMode || mode.modeKey || mode)) || "").toLowerCase();
  if (key === "mayhem" || key === "custom-mayhem" || key === "kiwi") return "mayhem";
  if (key === "aram" || key === "custom-aram") return "aram";
  return "";
}

const api = {
  champKey,
  formatWinRate,
  parseMayhemTierList,
  parseOpggAramTiers,
  indexChampStats,
  lookupChampStats,
  benchChampionIds,
  champSelectOptions,
  statsModeFor,
};

if (typeof module === "object" && module.exports) {
  module.exports = api;
}
if (typeof window !== "undefined") {
  window.MayhemChampSelectStats = api;
}
