"use strict";

const fs = require("fs");
const path = require("path");
const { getCachedGame, putCachedGame, deleteCachedGame, readStore } = require("./historyGameCache");
const {
  isValidHistoryGame,
  shapeMatchHistoryGame,
  shapeFallbackFromMatch,
  localHintFromMatch,
} = require("../shared/historyGameDetail");
const { bundledChampByNumeric } = require("../shared/championPortrait");

function simFixturePath(gameId) {
  const root = path.join(__dirname, "..", "..");
  const rich = path.join(root, "fixtures/lcu/match-history-game-rich.json");
  if (String(gameId) === "991001" && fs.existsSync(rich)) return rich;
  const slim = path.join(root, "fixtures/lcu/match-history-game-77001.json");
  if (String(gameId) === "991002" && fs.existsSync(slim)) return slim;
  return "";
}

async function loadSimFixture(gameId) {
  const file = simFixturePath(gameId);
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

function createHistoryGameService(options = {}) {
  const {
    userDataDir,
    simDesktop,
    readAuth = async () => null,
    readGame = async () => null,
    readLocalPuuid = async () => "",
    readChampByNumeric = () => bundledChampByNumeric,
  } = options;

  async function fetchGameDetail(input = {}) {
    const gameId = String(input.gameId || "").trim();
    const match = input.match && typeof input.match === "object" ? input.match : null;
    const hint = { ...localHintFromMatch(match), puuid: String(input.puuid || "").trim() };
    if (!hint.puuid) {
      try {
        hint.puuid = String(await readLocalPuuid()) || "";
      } catch (_error) {
        hint.puuid = "";
      }
    }

    const fallback = () => ({
      ok: Boolean(shapeFallbackFromMatch(match)),
      source: "fallback",
      detail: shapeFallbackFromMatch(match),
      error: gameId ? "League client unavailable for this game." : "",
    });

    if (!gameId) {
      return fallback();
    }

    let champByNumeric = bundledChampByNumeric;
    let championsLoaded = false;
    const loadChampions = async () => {
      if (!championsLoaded) {
        championsLoaded = true;
        try {
          champByNumeric = { ...bundledChampByNumeric, ...(await readChampByNumeric()) };
        } catch (_error) {
          champByNumeric = bundledChampByNumeric;
        }
      }
      return champByNumeric;
    };
    const shape = async (payload) =>
      shapeMatchHistoryGame(payload, { gameId, localHint: hint, champByNumeric: await loadChampions() });

    let raw = userDataDir ? getCachedGame(userDataDir, gameId) : null;
    let detail = raw && isValidHistoryGame(raw) ? await shape(raw) : null;
    if (userDataDir && !detail) {
      const games = readStore(userDataDir);
      if (games && Object.prototype.hasOwnProperty.call(games, gameId)) {
        deleteCachedGame(userDataDir, gameId);
      }
      raw = null;
    }
    let source = raw ? "cache" : "";

    if (!raw && simDesktop) {
      raw = await loadSimFixture(gameId);
      if (raw) {
        source = "sim";
        detail = await shape(raw);
      }
    }

    if (!raw) {
      const auth = await readAuth();
      if (!auth) {
        const result = fallback();
        if (!result.detail) result.error = "League client is not running.";
        return result;
      }
      try {
        raw = await readGame(auth, gameId);
        source = "lcu";
      } catch (_error) {
        const result = fallback();
        result.error = "Could not load this game from the League client.";
        return result;
      }
      detail = isValidHistoryGame(raw) ? await shape(raw) : null;
      if (userDataDir && detail) {
        putCachedGame(userDataDir, gameId, raw);
      }
    }

    if (!detail) {
      const result = fallback();
      result.error = result.detail ? "" : "Match data was incomplete.";
      return result;
    }

    return { ok: true, source, detail, error: "" };
  }

  return { fetchGameDetail };
}

module.exports = {
  createHistoryGameService,
  loadSimFixture,
};
