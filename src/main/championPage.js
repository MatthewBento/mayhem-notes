"use strict";

const fs = require("fs");
const path = require("path");
const { parseBuildPage } = require("../shared/buildPage");

const DAY_MS = 24 * 60 * 60 * 1000;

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

function fresh(page) {
  if (!page || !page.fetchedAt) return false;
  return Date.now() - Date.parse(page.fetchedAt) < DAY_MS;
}

async function loadChampionPage(userDataDir, champion) {
  const slug = String(champion.slug || "").toLowerCase();
  if (!slug) return null;
  const file = cacheFile(userDataDir, slug);
  const cached = readCache(file);
  if (cached?.patch && cached.ways && cached.skills?.order && fresh(cached)) return cached;
  const url = `https://arammayhem.com/build/${slug}/`;
  try {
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
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(page));
    return page;
  } catch (_error) {
    return cached;
  }
}

module.exports = {
  loadChampionPage,
};
