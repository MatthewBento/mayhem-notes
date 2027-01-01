"use strict";

const fs = require("fs");
const path = require("path");
const { parseBuildPage } = require("../shared/buildPage");

const DAY_MS = 24 * 60 * 60 * 1000;
const memoryCache = new Map();
const inFlight = new Map();

function cacheFile(userDataDir, slug) {
  return path.join(userDataDir, "mayhem-data", "champion-pages", `${slug}.json`);
}

function readCache(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

function isComplete(page) {
  return Boolean(page?.patch && page.ways && page.skills?.order);
}

function fresh(page) {
  if (!page || !page.fetchedAt) return false;
  return Date.now() - Date.parse(page.fetchedAt) < DAY_MS;
}

function fetchAndStore(file, champion, slug) {
  const existing = inFlight.get(file);
  if (existing) return existing;
  const url = `https://arammayhem.com/build/${slug}/`;
  const promise = (async () => {
    const response = await fetch(url, {
      headers: {
        Accept: "text/html",
        "User-Agent": "mayhem-notes",
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    const html = await response.text();
    const parsed = parseBuildPage(html);
    const page = {
      championId: champion.championId,
      patch: html.match(/<title>[^<]*?Build (\d+\.\d+)/i)?.[1] || "",
      slug,
      url,
      fetchedAt: new Date().toISOString(),
      augments: parsed.augments,
      build: parsed.build,
      ways: require("../shared/ways").parseWays(html),
      skills: parsed.skills,
      stats: parsed.stats,
      combos: parsed.combos,
    };
    memoryCache.set(file, page);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(page));
    } catch {
      /* ignore disk cache write failure */
    }
    return page;
  })().finally(() => {
    if (inFlight.get(file) === promise) inFlight.delete(file);
  });
  inFlight.set(file, promise);
  return promise;
}

async function loadChampionPage(userDataDir, champion, options = {}) {
  const slug = String(champion.slug || "").toLowerCase();
  if (!slug) return null;
  const file = cacheFile(userDataDir, slug);
  const mem = memoryCache.get(file);
  const cached = mem || readCache(file);
  if (cached && !mem) memoryCache.set(file, cached);

  if (isComplete(cached) && fresh(cached)) return cached;

  if (cached) {
    // Stale-while-revalidate: return cached data immediately and refresh in background.
    fetchAndStore(file, champion, slug)
      .then((updated) => {
        if (updated && typeof options.onRefresh === "function") options.onRefresh(updated);
      })
      .catch(() => {});
    return cached;
  }

  try {
    return await fetchAndStore(file, champion, slug);
  } catch (_error) {
    return null;
  }
}

function clearCacheForTests() {
  memoryCache.clear();
  inFlight.clear();
}

module.exports = {
  loadChampionPage,
  clearCacheForTests,
};
