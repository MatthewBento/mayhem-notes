"use strict";

const fs = require("fs");
const path = require("path");
const { indexData } = require("../shared/catalog");
const { statsAreBehindGame } = require("../shared/patch");

const INDEX_URL = "https://arammayhem.com/data/v1/index.json";
const VERSIONS_URL = "https://ddragon.leagueoflegends.com/api/versions.json";

function bundledDir() {
  return path.join(__dirname, "..", "..", "bundled");
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + "." + process.pid + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(value));
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

async function fetchJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: "application/json", "User-Agent": "mayhem-notes" },
  });
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}`);
  }
  return response.json();
}

const required = { augments: "augmentId", champions: "championId", combos: "championId", items: "itemId" };

function validate(files, release = files?.augments?.meta?.releaseId) {
  for (const [name, key] of Object.entries(required)) {
    const data = files?.[name];
    if (!release || data?.meta?.releaseId !== release || !Array.isArray(data.rows) ||
        !data.rows.length || data.rows.some(row => !row?.[key] ||
          (name === "combos" ? !Array.isArray(row.augmentIds) : typeof row.name?.en !== "string"))) {
      throw new Error("Incomplete or inconsistent stats: " + name);
    }
  }
  return files;
}

function loadDirectory(dir) {
  return validate(Object.fromEntries(Object.keys(required).map(name =>
    [name, readJson(path.join(dir, name + ".json"))])));
}

function readSnapshot(file, legacy) {
  try { return validate(readJson(file)); } catch {
    try { return loadDirectory(legacy); } catch { return null; }
  }
}

function assemble(files, descriptions, extra) {
  const catalog = indexData(files.augments, descriptions);
  const meta = files.augments.meta || {};
  const gameVersion = extra.gameVersion || "";
  return {
    catalog,
    itemsFile: files.items,
    champions: files.champions.rows || [],
    combos: (files.combos.rows || []).map((row) => ({
      championId: row.championId,
      augmentIds: row.augmentIds || [],
      types: row.types || [],
    })),
    statsPatch: meta.patch || "",
    statsDate: meta.statsDate || "",
    releaseId: meta.releaseId || "",
    comparedPatch: (meta.comparedTo && meta.comparedTo.patch) || "",
    gameVersion,
    stale: statsAreBehindGame(meta.patch, gameVersion),
    source: extra.source,
    offline: extra.offline,
    checkedAt: extra.checkedAt,
    checkError: extra.checkError || "",
    descriptionsNote: descriptions.note || "",
    descriptionsGeneratedAt: descriptions.generatedAt || "",
  };
}

async function loadStats(userDataDir) {
  // Keep app data out of Chromium's Cache folder. Publish one complete release at a time.
  const cacheDir = path.join(userDataDir, "mayhem-data");
  const snapshot = path.join(cacheDir, "stats.json");
  const descriptions = readJson(path.join(bundledDir(), "descriptions.json"));
  const cached = readSnapshot(snapshot, path.join(userDataDir, "cache"));
  let files = cached || loadDirectory(path.join(bundledDir(), "arammayhem"));
  let source = cached ? "cache" : "bundled";
  let offline = false;
  let checkError = "";
  let checkedAt = null;
  let gameVersion = "";

  try {
    const index = await fetchJson(INDEX_URL);
    checkedAt = new Date().toISOString();
    const currentId = (files.augments.meta && files.augments.meta.releaseId) || "";
    if (index.releaseId && index.releaseId !== currentId) {
      const latest = index.latest && index.latest.files;
      const next = {};
      for (const name of ["champions", "augments", "combos", "items"]) {
        const url = latest && latest[name] && latest[name].json;
        if (!url) throw new Error(`Index is missing ${name}`);
        next[name] = await fetchJson(url);
      }
      validate(next, index.releaseId);
      writeJson(snapshot, next);
      files = next;
      source = "download";
    }
    const versions = await fetchJson(VERSIONS_URL);
    gameVersion = Array.isArray(versions) ? versions[0] || "" : "";
    writeJson(path.join(cacheDir, "status.json"), {
      checkedAt,
      gameVersion,
      releaseId: (files.augments.meta && files.augments.meta.releaseId) || index.releaseId,
    });
  } catch (error) {
    offline = true;
    checkError = error.message || String(error);
  }

  return assemble(files, descriptions, {
    source,
    offline,
    checkedAt,
    checkError,
    gameVersion,
  });
}

module.exports = {
  loadStats,
  INDEX_URL,
  VERSIONS_URL,
};
