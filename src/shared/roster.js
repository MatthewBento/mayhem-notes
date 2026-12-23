"use strict";

const { samePlayer } = require("./liveClient");
const { isHiddenPlayer, isAnonymousChampSelectPlayer, displayRiotId, splitRiotId, profileUrls } = require("./profiles");
const { shortRegion, regionBadge } = require("./region");
const { rankScoreFromLabel } = require("./ranks");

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

function matchLcuPlayer(livePlayer, lcuRows) {
  const liveKey = identityKey(livePlayer);
  if (!liveKey) return null;
  return (
    lcuRows.find((row) => identityKey(row) === liveKey) ||
    lcuRows.find((row) => String(row.summonerName || "").toLowerCase() === liveKey) ||
    lcuRows.find((row) => String(row.summonerInternalName || "").toLowerCase() === liveKey) ||
    null
  );
}

function buildPlayerRow(livePlayer, options) {
  const lcu = options.lcuMatch || null;
  const lookupKey = identityKey(livePlayer);
  const lookedUp = (lookupKey && options.puuidByIdentity && options.puuidByIdentity[lookupKey]) || "";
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
    riotId: hidden || anonymous ? "" : displayRiotId(merged),
    gameName: hidden || anonymous ? "" : ids.name,
    tagLine: hidden || anonymous ? "" : ids.tag,
    hidden,
    anonymous,
    you,
    team: teamSide(livePlayer.team),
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
      lcuMatch: matchLcuPlayer(player, lcuRows),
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
  const numericId = Number(player && (player.championId || player.championPickIntent)) || 0;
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
  const lookupKey = identityKey({
    riotId: player && player.riotId,
    riotIdGameName: player && (player.gameName || player.riotIdGameName),
    riotIdTagLine: player && (player.tagLine || player.riotIdTagLine),
    gameName: player && player.gameName,
    tagLine: player && player.tagLine,
    summonerName: player && player.summonerName,
  });
  const lookedUp = (lookupKey && options.puuidByIdentity && options.puuidByIdentity[lookupKey]) || "";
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
    champSelectPlayerRow(player, { ...options, side: "blue", localCellId: session.localPlayerCellId }),
  );
  const theirTeam = (session.theirTeam || [])
    .filter(champSelectEnemyRevealed)
    .map((player) => champSelectPlayerRow(player, { ...options, side: "red", localCellId: session.localPlayerCellId }));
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
  identityKey,
  championPortraitId,
  lcuPlayers,
  interpretRoster,
  interpretChampSelectRoster,
  champSelectEnemyRevealed,
  emptyRoster,
};
