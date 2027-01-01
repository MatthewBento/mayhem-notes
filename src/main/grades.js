"use strict";

const fs = require("fs");
const path = require("path");
const { parseGrades } = require("../shared/augmentGrades");
const { normalizeName } = require("../shared/matchName");

const root = "https://www.arammayhem.net/champion-stats/";
const day = 86400000;
const memoryCache = new Map();
const inFlight = new Map();

function readCachedRecord(file) {
  const mem = memoryCache.get(file);
  if (mem) return mem;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && typeof parsed === "object" && "value" in parsed) {
      memoryCache.set(file, parsed);
      return parsed;
    }
  } catch {
    /* First lookup. */
  }
  return null;
}

function refreshCached(file, read) {
  const existing = inFlight.get(file);
  if (existing) return existing;
  const promise = (async () => {
    const value = await read();
    const record = { time: Date.now(), value };
    memoryCache.set(file, record);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(record));
    } catch {
      /* Use the current response. */
    }
    return value;
  })().finally(() => {
    if (inFlight.get(file) === promise) inFlight.delete(file);
  });
  inFlight.set(file, promise);
  return promise;
}

async function cached(file, read, onRefresh) {
  const previous = readCachedRecord(file);
  if (previous && Date.now() - previous.time < day) return previous.value;
  if (previous && previous.value) {
    // Stale-while-revalidate: serve immediately and update in background.
    refreshCached(file, read)
      .then((value) => {
        if (value && typeof onRefresh === "function") onRefresh(value);
      })
      .catch(() => {});
    return previous.value;
  }
  try {
    return await refreshCached(file, read);
  } catch {
    return previous?.value || null;
  }
}

async function download(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: { "User-Agent": "Mayhem-Notes/0.4.9" },
  });
  if (!response.ok) throw Error("Champion tier lookup failed");
  return response.text();
}

async function loadGrades(dir, champion, patch, options = {}) {
  if (!/^\d+\.\d+$/.test(patch)) return null;
  const folder = path.join(dir, "mayhem-data", "aram-net");
  const key = normalizeName(champion);
  const paths = await cached(path.join(folder, "directory.json"), async () => {
    const html = await download(root);
    const index = {};
    for (const match of html.matchAll(/href="\/champion-stats\/(\d+-([a-z0-9-]+))\/"/g)) {
      index[normalizeName(match[2])] = match[1];
    }
    return index;
  });
  const slug = paths?.[key];
  if (!slug || !/^\d+-[a-z0-9-]+$/.test(slug)) return null;
  return cached(
    path.join(folder, key + "-" + patch + ".json"),
    async () => parseGrades(await download(root + slug + "/"), champion, patch),
    options.onRefresh,
  );
}

function clearCacheForTests() {
  memoryCache.clear();
  inFlight.clear();
}

module.exports = { loadGrades, clearCacheForTests };
