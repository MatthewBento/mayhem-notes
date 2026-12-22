"use strict";

const fs = require("fs");
const path = require("path");
const { parseGrades } = require("../shared/augmentGrades");
const { normalizeName } = require("../shared/matchName");

const root = "https://www.arammayhem.net/champion-stats/";
const day = 86400000;
async function cached(file, read) {
  let previous;
  try {
    previous = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Date.now() - previous.time < day) return previous.value;
  } catch { /* First lookup. */ }
  try {
    const value = await read();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ time: Date.now(), value }));
    } catch { /* Use the current response. */ }
    return value;
  } catch { return previous?.value || null; }
}

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(7000),
    headers: { "User-Agent": "Mayhem-Notes/0.4.5" } });
  if (!response.ok) throw Error("Champion tier lookup failed");
  return response.text();
}

async function loadGrades(dir, champion, patch) {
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
  return cached(path.join(folder, key + "-" + patch + ".json"), async () =>
    parseGrades(await download(root + slug + "/"), champion, patch));
}

module.exports = { loadGrades };
