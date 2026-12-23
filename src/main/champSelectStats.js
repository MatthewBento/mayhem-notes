"use strict";

const fs = require("fs");
const path = require("path");
const { parseMayhemTierList, parseOpggAramTiers, indexChampStats } = require("../shared/champSelectStats");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAYHEM_TIER_URL = "https://arammayhem.com/tier-list/";
const OPGG_ARAM_URL = "https://op.gg/lol/modes/aram";
const TTL_MS = 6 * 60 * 60 * 1000;

const memory = {
  mayhem: null,
  aram: null,
};

function cacheFile(userDataDir, mode) {
  return path.join(userDataDir || "", "cache", "champ-select", `${mode}.json`);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

function fresh(entry) {
  return Boolean(entry && entry.fetchedAt && Date.now() - Date.parse(entry.fetchedAt) < TTL_MS && Array.isArray(entry.rows));
}

async function fetchHtml(url, userAgent) {
  const response = await fetch(url, {
    headers: {
      Accept: "text/html",
      "User-Agent": userAgent,
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

async function loadModeStats(userDataDir, mode) {
  const key = mode === "aram" ? "aram" : mode === "mayhem" ? "mayhem" : "";
  if (!key) return indexChampStats([]);
  if (fresh(memory[key])) return indexChampStats(memory[key].rows);
  const file = userDataDir ? cacheFile(userDataDir, key) : "";
  const cached = file ? readJson(file) : null;
  if (fresh(cached)) {
    memory[key] = cached;
    return indexChampStats(cached.rows);
  }
  try {
    const html =
      key === "mayhem" ? await fetchHtml(MAYHEM_TIER_URL, "mayhem-notes") : await fetchHtml(OPGG_ARAM_URL, BROWSER_UA);
    const rows = key === "mayhem" ? parseMayhemTierList(html) : parseOpggAramTiers(html);
    if (!rows.length) throw new Error("No champion win rates parsed");
    const entry = { mode: key, fetchedAt: new Date().toISOString(), rows };
    memory[key] = entry;
    if (file) writeJson(file, entry);
    return indexChampStats(rows);
  } catch (_error) {
    if (cached && Array.isArray(cached.rows) && cached.rows.length) {
      memory[key] = cached;
      return indexChampStats(cached.rows);
    }
    return indexChampStats([]);
  }
}

function resetChampSelectStatsCache() {
  memory.mayhem = null;
  memory.aram = null;
}

module.exports = {
  loadModeStats,
  resetChampSelectStatsCache,
  MAYHEM_TIER_URL,
  OPGG_ARAM_URL,
};
