"use strict";

const fs = require("fs");
const path = require("path");
const {
  normKey,
  parseMayhemTierListFull,
  parseMayhemAugmentsPage,
  parseOpggMayhemFallback,
  parseOpggAramApi,
  mergeChampions,
  mergeAugments,
  aggregateBuildsAndItems,
} = require("../shared/leaderboards");
const { loadChampionPage } = require("./championPage");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const URLS = {
  mayhemTiers: "https://arammayhem.com/tier-list/",
  mayhemAugments: "https://arammayhem.com/augments/",
  mayhemIndex: "https://arammayhem.com/data/v1/index.json",
  mayhemChampsJson: "https://arammayhem.com/data/v1/latest/champions.json",
  mayhemAugsJson: "https://arammayhem.com/data/v1/latest/augments.json",
  mayhemItemsJson: "https://arammayhem.com/data/v1/latest/items.json",
  opggMayhem: "https://op.gg/lol/modes/aram-mayhem",
  opggAramApi: "https://lol-api-champion.op.gg/api/global/champions/aram",
  ddragonVersions: "https://ddragon.leagueoflegends.com/api/versions.json",
  champSummary: "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-summary.json",
};

const TTL_MS = 45 * 60 * 1000; // 45 minutes
const BUILD_SAMPLE_LIMIT = 24;
const BUILD_CONCURRENCY = 6;

let memoryCache = null;
let inFlight = null;
let bgTimer = null;

function cacheFile(userDataDir) {
  return path.join(userDataDir || "", "mayhem-data", "leaderboards.json");
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  } catch {
    /* ignore disk cache error */
  }
}

function isFresh(snapshot, nowMs = Date.now()) {
  if (!snapshot || !snapshot.fetchedAt || !Array.isArray(snapshot.champions) || !snapshot.champions.length) {
    return false;
  }
  return nowMs - Date.parse(snapshot.fetchedAt) < TTL_MS;
}

async function fetchText(url, userAgent = "mayhem-notes", timeoutMs = 15000) {
  const res = await fetch(url, {
    headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": userAgent, "Accept-Language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.text();
}

async function fetchJson(url, userAgent = "mayhem-notes", timeoutMs = 12000) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": userAgent },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

async function mapWithConcurrency(items, limit, worker) {
  const out = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const idx = next++;
      out[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return out;
}

async function fetchFreshLeaderboards(userDataDir) {
  const [
    tierHtmlRes,
    augHtmlRes,
    champsJsonRes,
    augsJsonRes,
    itemsJsonRes,
    opggAramRes,
    versionsRes,
    summaryRes,
  ] = await Promise.allSettled([
    fetchText(URLS.mayhemTiers),
    fetchText(URLS.mayhemAugments),
    fetchJson(URLS.mayhemChampsJson),
    fetchJson(URLS.mayhemAugsJson),
    fetchJson(URLS.mayhemItemsJson),
    fetchJson(URLS.opggAramApi, BROWSER_UA),
    fetchJson(URLS.ddragonVersions),
    fetchJson(URLS.champSummary),
  ]);

  const tierParsed = tierHtmlRes.status === "fulfilled" ? parseMayhemTierListFull(tierHtmlRes.value) : { patch: "", rows: [] };
  const augParsed = augHtmlRes.status === "fulfilled" ? parseMayhemAugmentsPage(augHtmlRes.value) : { patch: "", rows: [] };

  let opggFallback = { patch: "", champions: [] };
  if (!tierParsed.rows.length) {
    try {
      const opggHtml = await fetchText(URLS.opggMayhem, BROWSER_UA, 20000);
      opggFallback = parseOpggMayhemFallback(opggHtml);
    } catch {
      /* fallback unavailable */
    }
  }

  const numericBySlug = new Map();
  if (summaryRes.status === "fulfilled" && Array.isArray(summaryRes.value)) {
    for (const c of summaryRes.value) {
      if (c && c.id > 0) {
        if (c.alias) numericBySlug.set(normKey(c.alias), Number(c.id));
        if (c.name) numericBySlug.set(normKey(c.name), Number(c.id));
      }
    }
  }

  const opggAram = opggAramRes.status === "fulfilled"
    ? parseOpggAramApi(opggAramRes.value)
    : { patch: "", matchCount: 0, byNumericId: new Map() };

  const jsonChamps = champsJsonRes.status === "fulfilled" && Array.isArray(champsJsonRes.value?.rows)
    ? champsJsonRes.value.rows
    : [];
  const jsonAugs = augsJsonRes.status === "fulfilled" && Array.isArray(augsJsonRes.value?.rows)
    ? augsJsonRes.value.rows
    : [];
  const itemsRows = itemsJsonRes.status === "fulfilled" && Array.isArray(itemsJsonRes.value?.rows)
    ? itemsJsonRes.value.rows
    : [];

  const ddragonVersion = versionsRes.status === "fulfilled" && Array.isArray(versionsRes.value) && versionsRes.value[0]
    ? versionsRes.value[0]
    : "16.24.1";

  const champions = mergeChampions({
    tierRows: tierParsed.rows,
    jsonChamps,
    opggFallback: opggFallback.champions,
    opggAramByNumeric: opggAram.byNumericId,
    numericBySlug,
    ddragonVersion,
  });

  if (!champions.length) {
    throw new Error("Could not load ARAM Mayhem leaderboard stats from any live source.");
  }

  const champBySlug = new Map(champions.map((c) => [c.slug, c]));
  let descByAugId = {};
  try {
    const descPath = path.join(__dirname, "..", "..", "bundled", "descriptions.json");
    descByAugId = JSON.parse(fs.readFileSync(descPath, "utf8")).byAugmentId || {};
  } catch { /* optional */ }
  const augments = mergeAugments({
    augPageRows: augParsed.rows,
    jsonAugs,
    champBySlug,
  }).map((aug) => {
    const desc = descByAugId[aug.augmentId] || descByAugId[normKey(aug.name)];
    return desc && desc.icon ? { ...aug, iconUrl: desc.icon } : aug;
  });

  // Fetch top ranked champions' live build pages to power the Builds and Items leaderboards.
  const sampleChamps = champions.slice(0, BUILD_SAMPLE_LIMIT);
  const pagesBySlug = {};
  await mapWithConcurrency(sampleChamps, BUILD_CONCURRENCY, async (champ) => {
    try {
      const page = await loadChampionPage(userDataDir, champ);
      if (page) pagesBySlug[champ.slug] = page;
    } catch {
      /* skip single failed champion page */
    }
  });

  const { builds, items } = aggregateBuildsAndItems({
    champions,
    pagesBySlug,
    itemsRows,
    augments,
    ddragonVersion,
  });

  const sources = [];
  if (tierParsed.rows.length || augParsed.rows.length) sources.push("arammayhem.com");
  if (opggAram.byNumericId.size || opggFallback.champions.length) sources.push("OP.GG");

  const patch =
    tierParsed.patch ||
    (champsJsonRes.status === "fulfilled" && champsJsonRes.value?.meta?.patch) ||
    opggFallback.patch ||
    opggAram.patch ||
    "";

  const snapshot = {
    version: 1,
    patch,
    ddragonVersion,
    fetchedAt: new Date().toISOString(),
    sources,
    stale: false,
    error: "",
    champions,
    augments,
    items,
    builds,
  };

  memoryCache = snapshot;
  if (userDataDir) writeJson(cacheFile(userDataDir), snapshot);
  return snapshot;
}

function triggerRefresh(userDataDir, onUpdate) {
  if (inFlight) return inFlight;
  const promise = fetchFreshLeaderboards(userDataDir)
    .then((snapshot) => {
      if (typeof onUpdate === "function") onUpdate(snapshot);
      return snapshot;
    })
    .finally(() => {
      if (inFlight === promise) inFlight = null;
    });
  inFlight = promise;
  return promise;
}

async function loadLeaderboards(userDataDir, options = {}) {
  const force = Boolean(options.force);
  const onUpdate = options.onUpdate;
  const file = userDataDir ? cacheFile(userDataDir) : "";
  const cached = memoryCache || (file ? readJson(file) : null);
  if (cached && !memoryCache) memoryCache = cached;

  if (!force && isFresh(cached)) {
    return { ...cached, stale: false, refreshing: false };
  }

  if (cached && !force) {
    // Stale-while-revalidate: return cached immediately and refresh in background.
    triggerRefresh(userDataDir, onUpdate).catch(() => {});
    return { ...cached, stale: true, refreshing: true };
  }

  try {
    const fresh = await triggerRefresh(userDataDir, onUpdate);
    return { ...fresh, stale: false, refreshing: false };
  } catch (error) {
    if (cached && Array.isArray(cached.champions) && cached.champions.length) {
      return {
        ...cached,
        stale: true,
        refreshing: false,
        error: error && error.message ? error.message : "Refresh failed; showing cached stats.",
      };
    }
    return {
      version: 1,
      patch: "",
      fetchedAt: "",
      sources: [],
      stale: true,
      refreshing: false,
      error: error && error.message ? error.message : "Unable to load live leaderboard stats.",
      champions: [],
      augments: [],
      items: [],
      builds: [],
    };
  }
}

function startLeaderboardsRefreshLoop(userDataDir, onUpdate) {
  stopLeaderboardsRefreshLoop();
  bgTimer = setInterval(() => {
    triggerRefresh(userDataDir, onUpdate).catch(() => {});
  }, TTL_MS);
  if (bgTimer.unref) bgTimer.unref();
}

function stopLeaderboardsRefreshLoop() {
  if (bgTimer) {
    clearInterval(bgTimer);
    bgTimer = null;
  }
}

function resetLeaderboardsCache() {
  memoryCache = null;
  inFlight = null;
}

module.exports = {
  TTL_MS,
  URLS,
  isFresh,
  loadLeaderboards,
  startLeaderboardsRefreshLoop,
  stopLeaderboardsRefreshLoop,
  resetLeaderboardsCache,
};
