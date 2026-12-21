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
  fs.writeFileSync(file, JSON.stringify(value));
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "mayhem-notes" },
  });
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}`);
  }
  return response.json();
}

function loadDirectory(dir) {
  return {
    augments: readJson(path.join(dir, "augments.json")),
    champions: readJson(path.join(dir, "champions.json")),
    combos: readJson(path.join(dir, "combos.json")),
  };
}

function assemble(files, descriptions, extra) {
  const catalog = indexData(files.augments, descriptions);
  const meta = files.augments.meta || {};
  const gameVersion = extra.gameVersion || "";
  return {
    catalog,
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
  const cacheDir = path.join(userDataDir, "cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const bundledStats = path.join(bundledDir(), "arammayhem");
  const descriptions = readJson(path.join(bundledDir(), "descriptions.json"));
  const cacheReady = fs.existsSync(path.join(cacheDir, "augments.json"));
  let files = loadDirectory(cacheReady ? cacheDir : bundledStats);
  let source = cacheReady ? "cache" : "bundled";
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
        writeJson(path.join(cacheDir, `${name}.json`), next[name]);
      }
      writeJson(path.join(cacheDir, "index.json"), index);
      files = {
        augments: next.augments,
        champions: next.champions,
        combos: next.combos,
      };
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
