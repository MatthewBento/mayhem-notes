"use strict";

const { samePlayer } = require("./liveClient");
const { isHiddenPlayer, isAnonymousChampSelectPlayer, displayRiotId, splitRiotId, profileUrls } = require("./profiles");
const { shortRegion, regionBadge } = require("./region");
const { rankScoreFromLabel } = require("./ranks");
const { championIds } = require("../../bundled/shop.json");

function championIdFromNumeric(numericId) {
  const id = Number(numericId) || 0;
  if (!id) return "";
  return Object.keys(championIds).find((key) => Number(championIds[key]) === id) || "";
}

const MODE_LABELS = {
  KIWI: "ARAM Mayhem",
  ARAM: "ARAM",
  CLASSIC: "Classic",
  PRACTICETOOL: "Practice Tool",
  TUTORIAL: "Tutorial",
  URF: "URF",
  ARURF: "ARURF",
  CHERRY: "Arena",
};

function gameModeLabel(mode) {
  const key = String(mode || "").toUpperCase();
  return MODE_LABELS[key] || (mode ? String(mode) : "League");
}

function formatGameTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function teamSide(team) {
  const value = String(team || "").toUpperCase();
  if (value === "CHAOS" || value === "RED" || value === "200") return "red";
  return "blue";
}

function champKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function identityKey(player) {
  const ids = splitRiotId(
    player && player.riotId,
    player && (player.riotIdGameName || player.gameName),
    player && (player.riotIdTagLine || player.tagLine),
  );
  if (ids.name && ids.tag) return `${ids.name}#${ids.tag}`.toLowerCase();
  const summoner = String((player && player.summonerName) || "").trim().toLowerCase();
  return summoner;
}

function identityKeys(player) {
  const keys = [];
  const push = (value) => {
    const key = String(value || "")
      .trim()
      .toLowerCase();
    if (key && !keys.includes(key)) keys.push(key);
  };
  const ids = splitRiotId(
    player && player.riotId,
    player && (player.riotIdGameName || player.gameName),
    player && (player.riotIdTagLine || player.tagLine),
  );
  if (ids.name && ids.tag) push(`${ids.name}#${ids.tag}`);
  push(ids.name);
  push(player && player.riotId);
  push(player && player.riotIdGameName);
  push(player && player.gameName);
  push(player && player.summonerName);
  push(player && player.summonerInternalName);
  const primary = identityKey(player);
  if (primary) push(primary);
  return keys;
}

function lookupPuuid(player, puuidByIdentity) {
  if (!player || !puuidByIdentity) return "";
  for (const key of identityKeys(player)) {
    if (puuidByIdentity[key]) return puuidByIdentity[key];
  }
  return "";
}

function championPortraitId(championName, championId, catalog) {
  if (championId) return championId;
  const name = String(championName || "").trim();
  if (!name) return "";
  const rows = (catalog && catalog.champions) || [];
  const match = rows.find((row) => {
    const english = row.name && row.name.en;
    return english === name || row.championId === name;
  });
  if (match) return match.championId;
  return name.replace(/[^A-Za-z0-9]/g, "");
}

function lcuPlayers(session) {
  const gameData = (session && session.gameData) || {};
  const rows = [];
  for (const team of [gameData.teamOne, gameData.teamTwo, session && session.teamOne, session && session.teamTwo]) {
    if (!Array.isArray(team)) continue;
    for (const player of team) rows.push(player);
  }
  return rows;
}

function championKeys(player, catalog) {
  const keys = [];
  const push = (value) => {
    const key = champKey(value);
    if (key && !keys.includes(key)) keys.push(key);
  };
  push(player && player.championId);
  push(player && player.championName);
  const numeric = Number(player && (player.championNumericId || player.championId)) || 0;
  if (numeric) {
    push(championIdFromNumeric(numeric));
    const rows = (catalog && catalog.champions) || [];
    const mapped = rows.find((row) => Number(row.numericId) === numeric);
    if (mapped) {
      push(mapped.championId);
      push(mapped.name && mapped.name.en);
      push(mapped.name);
    }
    const byId = rows.find((row) => champKey(row.championId) === champKey(championIdFromNumeric(numeric)));
    if (byId) {
      push(byId.championId);
      push(byId.name && byId.name.en);
      push(byId.name);
    }
  }
  return keys;
}

function matchLcuPlayer(livePlayer, lcuRows, options = {}) {
  const rows = Array.isArray(lcuRows) ? lcuRows.filter(Boolean) : [];
  if (!livePlayer || !rows.length) return null;
  const liveKeys = identityKeys(livePlayer);
  const byIdentity = rows.find((row) => identityKeys(row).some((key) => liveKeys.includes(key)));
  if (byIdentity) return byIdentity;

  const liveChamps = championKeys(livePlayer, options.catalog);
  if (!liveChamps.length) return null;
  const champMatches = rows.filter((row) => {
    const rowChamps = championKeys(
      {
        championId: row.championName || row.championId,
        championName: row.championName,
        championNumericId: Number(row.championId) || row.championNumericId,
      },
      options.catalog,
    );
    return rowChamps.some((key) => liveChamps.includes(key));
  });
  if (champMatches.length === 1) return champMatches[0];
  const liveSide = livePlayer.team != null && livePlayer.team !== "" ? teamSide(livePlayer.team) : "";
  if (!liveSide) return null;
  const sided = champMatches.filter((row) => row.team != null && row.team !== "" && teamSide(row.team) === liveSide);
  return sided.length === 1 ? sided[0] : null;
}

function buildPlayerRow(livePlayer, options) {
  const lcu = options.lcuMatch || null;
  const lookedUp = lookupPuuid(livePlayer, options.puuidByIdentity) || lookupPuuid(lcu, options.puuidByIdentity);
  const puuid = (lcu && lcu.puuid) || livePlayer.puuid || lookedUp || "";
  const merged = {
    ...livePlayer,
    puuid,
    riotIdGameName: livePlayer.riotIdGameName || livePlayer.gameName || (lcu && (lcu.riotIdGameName || lcu.gameName)),
    riotIdTagLine: livePlayer.riotIdTagLine || livePlayer.tagLine || (lcu && (lcu.riotIdTagLine || lcu.tagLine)),
    riotId: livePlayer.riotId || (lcu && lcu.riotId),
    summonerName: livePlayer.summonerName || (lcu && lcu.summonerName),
  };
  const anonymous = isAnonymousChampSelectPlayer(merged);
  const hidden = !anonymous && isHiddenPlayer(merged);
  const ids = splitRiotId(merged.riotId, merged.riotIdGameName, merged.riotIdTagLine);
  const ranks = (!hidden && !anonymous && puuid && options.ranksByPuuid && options.ranksByPuuid[puuid]) || null;
  const region = shortRegion(options.region);
  const links = hidden || anonymous ? { opgg: "", ugg: "", log: "" } : profileUrls(region, ids.name, ids.tag);
  const you = Boolean(options.active && samePlayer(options.active, livePlayer));
  const solo = hidden || anonymous ? (anonymous ? "Anonymous" : "Hidden") : ranks ? ranks.solo : "—";
  const flex = hidden || anonymous ? (anonymous ? "Anonymous" : "Hidden") : ranks ? ranks.flex : "—";
  return {
    championName: livePlayer.championName || "",
    championId: championPortraitId(livePlayer.championName, livePlayer.championId, options.catalog),
    championNumericId: Number(livePlayer.championNumericId) || 0,
    riotId: hidden || anonymous ? "" : displayRiotId(merged),
    gameName: hidden || anonymous ? "" : ids.name,
    tagLine: hidden || anonymous ? "" : ids.tag,
    hidden,
    anonymous,
    you,
    team: teamSide(livePlayer.team),
    purchases: (Array.isArray(livePlayer.items)?livePlayer.items:[]).map(i=>i?.itemID||i?.itemId).filter(Boolean),
    solo,
    flex,
    soloTier: hidden || anonymous ? "" : (ranks && ranks.soloTier) || "",
    flexTier: hidden || anonymous ? "" : (ranks && ranks.flexTier) || "",
    soloWins: ranks && ranks.soloWins != null ? ranks.soloWins : null,
    soloLosses: ranks && ranks.soloLosses != null ? ranks.soloLosses : null,
    flexWins: ranks && ranks.flexWins != null ? ranks.flexWins : null,
    flexLosses: ranks && ranks.flexLosses != null ? ranks.flexLosses : null,
    soloScore: ranks && Number.isFinite(ranks.soloScore) ? ranks.soloScore : rankScoreFromLabel(solo, ranks && ranks.soloTier),
    flexScore: ranks && Number.isFinite(ranks.flexScore) ? ranks.flexScore : rankScoreFromLabel(flex, ranks && ranks.flexTier),
    links,
    linksEnabled: Boolean(!hidden && !anonymous && links.opgg),
    puuid: hidden || anonymous ? "" : puuid,
  };
}

function interpretRoster(payload, options = {}) {
  if (!payload || typeof payload !== "object") {
    return emptyRoster(options);
  }
  const gameData = payload.gameData || {};
  const players = Array.isArray(payload.allPlayers)
    ? payload.allPlayers.filter(player => player && typeof player === "object" && !Array.isArray(player)) : [];
  if (!players.length && !gameData.gameMode) return emptyRoster(options);
  const lcuRows = lcuPlayers(options.session);
  const rows = players.map((player) =>
    buildPlayerRow(player, {
      ...options,
      lcuMatch: matchLcuPlayer(player, lcuRows, options),
      active: payload.activePlayer,
    }),
  );
  const region = shortRegion(options.region);
  return {
    inGame: true,
    waiting: false,
    gameMode: gameModeLabel(gameData.gameMode),
    gameModeRaw: gameData.gameMode || "",
    patch: options.patch || "26.24",
    gameTime: Number(gameData.gameTime) || 0,
    timer: formatGameTime(gameData.gameTime),
    status: "In game",
    region,
    regionBadge: regionBadge(region),
    blue: rows.filter((row) => row.team === "blue"),
    red: rows.filter((row) => row.team === "red"),
  };
}

function champSelectPlayerRow(player, options) {
  const { playerChampionNumericId } = require("./champSelectSync");
  const numericId =
    playerChampionNumericId(player, options.session) ||
    Number(player && (player.championId || player.championPickIntent)) ||
    0;
  const mapped = (options.champByNumeric && options.champByNumeric[numericId]) || null;
  const championId = (mapped && mapped.championId) || "";
  const championName = (mapped && mapped.name) || (numericId ? "Picking" : "Not picked");
  const anonymous = isAnonymousChampSelectPlayer(player);
  const hidden = !anonymous && isHiddenPlayer({
    puuid: player && player.puuid,
    riotIdGameName: player && (player.gameName || player.riotIdGameName),
    riotIdTagLine: player && (player.tagLine || player.riotIdTagLine),
    summonerName: player && player.summonerName,
    requirePuuid: false,
  });
  const ids = splitRiotId(
    player && player.riotId,
    player && (player.gameName || player.riotIdGameName),
    player && (player.tagLine || player.riotIdTagLine),
  );
  const lookedUp = lookupPuuid(
    {
      riotId: player && player.riotId,
      riotIdGameName: player && (player.gameName || player.riotIdGameName),
      riotIdTagLine: player && (player.tagLine || player.riotIdTagLine),
      gameName: player && player.gameName,
      tagLine: player && player.tagLine,
      summonerName: player && player.summonerName,
    },
    options.puuidByIdentity,
  );
  const puuid = (player && player.puuid) || lookedUp || "";
  const ranks = (!hidden && !anonymous && puuid && options.ranksByPuuid && options.ranksByPuuid[puuid]) || null;
  const region = shortRegion(options.region);
  const links = hidden || anonymous ? { opgg: "", ugg: "", log: "" } : profileUrls(region, ids.name, ids.tag);
  const solo = hidden || anonymous ? (anonymous ? "Anonymous" : "Hidden") : ranks ? ranks.solo : "—";
  const flex = hidden || anonymous ? (anonymous ? "Anonymous" : "Hidden") : ranks ? ranks.flex : "—";
  return {
    championName,
    championId,
    championNumericId: numericId,
    riotId: hidden || anonymous ? "" : displayRiotId({
      riotIdGameName: ids.name,
      riotIdTagLine: ids.tag,
      summonerName: player && player.summonerName,
      puuid,
    }),
    gameName: hidden || anonymous ? "" : ids.name,
    tagLine: hidden || anonymous ? "" : ids.tag,
    hidden,
    anonymous,
    you: Boolean(options.localCellId != null && player && player.cellId === options.localCellId),
    team: options.side || "blue",
    solo,
    flex,
    soloTier: hidden || anonymous ? "" : (ranks && ranks.soloTier) || "",
    flexTier: hidden || anonymous ? "" : (ranks && ranks.flexTier) || "",
    soloWins: ranks && ranks.soloWins != null ? ranks.soloWins : null,
    soloLosses: ranks && ranks.soloLosses != null ? ranks.soloLosses : null,
    flexWins: ranks && ranks.flexWins != null ? ranks.flexWins : null,
    flexLosses: ranks && ranks.flexLosses != null ? ranks.flexLosses : null,
    soloScore: ranks && Number.isFinite(ranks.soloScore) ? ranks.soloScore : rankScoreFromLabel(solo, ranks && ranks.soloTier),
    flexScore: ranks && Number.isFinite(ranks.flexScore) ? ranks.flexScore : rankScoreFromLabel(flex, ranks && ranks.flexTier),
    links,
    linksEnabled: Boolean(!hidden && !anonymous && links.opgg),
    puuid: hidden || anonymous ? "" : puuid,
  };
}

function champSelectEnemyRevealed(player) {
  if (!player || typeof player !== "object") return false;
  if (isAnonymousChampSelectPlayer(player)) return true;
  const ids = splitRiotId(
    player.riotId,
    player.gameName || player.riotIdGameName,
    player.tagLine || player.riotIdTagLine,
  );
  const named = Boolean((ids.name && ids.tag && ids.name.toLowerCase() !== "unknown") || (player.summonerName && String(player.summonerName).trim()));
  const picked = Number(player.championId || player.championPickIntent) > 0;
  return named || picked;
}

function interpretChampSelectRoster(session, options = {}) {
  if (!session || !Array.isArray(session.myTeam)) return emptyRoster(options);
  const region = shortRegion(options.region);
  const myTeam = session.myTeam.map((player) =>
    champSelectPlayerRow(player, {
      ...options,
      session,
      side: "blue",
      localCellId: session.localPlayerCellId,
    }),
  );
  const theirTeam = (session.theirTeam || [])
    .filter(champSelectEnemyRevealed)
    .map((player) =>
      champSelectPlayerRow(player, {
        ...options,
        session,
        side: "red",
        localCellId: session.localPlayerCellId,
      }),
    );
  return {
    inGame: true,
    waiting: false,
    champSelect: true,
    enemiesKnown: theirTeam.length > 0,
    gameMode: options.gameModeLabel || "League",
    gameModeRaw: options.gameModeRaw || "",
    patch: options.patch || "26.24",
    gameTime: 0,
    timer: "",
    status: "Champ select",
    region,
    regionBadge: regionBadge(region),
    blue: myTeam,
    red: theirTeam,
  };
}

function gameflowTeamRows(session) {
  const gameData = (session && session.gameData) || {};
  const teamOne = Array.isArray(gameData.teamOne) ? gameData.teamOne : Array.isArray(session && session.teamOne) ? session.teamOne : [];
  const teamTwo = Array.isArray(gameData.teamTwo) ? gameData.teamTwo : Array.isArray(session && session.teamTwo) ? session.teamTwo : [];
  return {
    teamOne: teamOne.filter((player) => player && typeof player === "object"),
    teamTwo: teamTwo.filter((player) => player && typeof player === "object"),
  };
}

function resolveGameflowChampion(player, options = {}) {
  const numericId = Number(player && (player.championId || player.championNumericId)) || 0;
  const mapped =
    (numericId && options.champByNumeric && options.champByNumeric[numericId]) ||
    (typeof options.resolveChampion === "function" ? options.resolveChampion(numericId) : null) ||
    null;
  const championId = (mapped && mapped.championId) || championIdFromNumeric(numericId) || "";
  const catalogRow = ((options.catalog && options.catalog.champions) || []).find(
    (row) => champKey(row.championId) === champKey(championId),
  );
  return {
    numericId,
    championId,
    championName:
      (mapped && mapped.name) ||
      (catalogRow && catalogRow.name && catalogRow.name.en) ||
      (player && player.championName) ||
      championId,
  };
}

function interpretGameflowRoster(session, options = {}) {
  const teams = gameflowTeamRows(session);
  if (!teams.teamOne.length && !teams.teamTwo.length) return null;
  const localPuuid = String(options.localPuuid || (session && session.gameData && session.gameData.localPuuid) || "").trim();
  const localKeys = identityKeys({
    puuid: localPuuid,
    riotId: options.localRiotId,
    gameName: options.localGameName,
    tagLine: options.localTagLine,
    summonerName: options.localSummonerName,
  });
  const asLive = (player, team) => {
    const champ = resolveGameflowChampion(player, options);
    return {
      ...player,
      team,
      championName: champ.championName,
      championId: champ.championId,
      championNumericId: champ.numericId,
      riotIdGameName: player.riotIdGameName || player.gameName,
      riotIdTagLine: player.riotIdTagLine || player.tagLine,
    };
  };
  const one = teams.teamOne.map((player) => asLive(player, "ORDER"));
  const two = teams.teamTwo.map((player) => asLive(player, "CHAOS"));
  const all = [...one, ...two];
  const local =
    all.find((player) => localPuuid && player.puuid === localPuuid) ||
    all.find((player) => identityKeys(player).some((key) => localKeys.includes(key))) ||
    null;
  const rows = all.map((player) =>
    buildPlayerRow(player, {
      ...options,
      lcuMatch: player,
      active: local
        ? {
            riotId: local.riotId,
            riotIdGameName: local.riotIdGameName || local.gameName,
            riotIdTagLine: local.riotIdTagLine || local.tagLine,
            summonerName: local.summonerName,
          }
        : options.activePlayer,
    }),
  );
  const region = shortRegion(options.region);
  const queue = (session && session.gameData && session.gameData.queue) || {};
  return {
    inGame: true,
    waiting: false,
    loading: true,
    gameMode: options.gameModeLabel || gameModeLabel(queue.gameMode),
    gameModeRaw: options.gameModeRaw || queue.gameMode || "",
    patch: options.patch || "26.24",
    gameTime: 0,
    timer: "",
    status: "In game",
    region,
    regionBadge: regionBadge(region),
    blue: rows.filter((row) => row.team === "blue"),
    red: rows.filter((row) => row.team === "red"),
  };
}

function emptyRoster(options = {}) {
  const region = shortRegion(options.region);
  return {
    inGame: false,
    waiting: true,
    gameMode: "",
    gameModeRaw: "",
    patch: options.patch || "26.24",
    gameTime: 0,
    timer: "",
    status: "Waiting",
    region,
    regionBadge: regionBadge(region),
    blue: [],
    red: [],
    message: "Waiting for a League game — start a match or custom game and players will appear here",
  };
}

module.exports = {
  gameModeLabel,
  formatGameTime,
  teamSide,
  champKey,
  identityKey,
  identityKeys,
  lookupPuuid,
  championPortraitId,
  lcuPlayers,
  matchLcuPlayer,
  interpretRoster,
  interpretChampSelectRoster,
  interpretGameflowRoster,
  champSelectEnemyRevealed,
  emptyRoster,
};
