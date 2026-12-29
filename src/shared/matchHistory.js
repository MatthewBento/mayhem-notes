"use strict";

const REMAKE_SECONDS = 300;
const HISTORY_LIMIT = 20;

function asNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function durationSeconds(value) {
  const raw = asNumber(value);
  if (raw == null || raw < 0) return null;
  if (raw > 10000) return Math.round(raw / 1000);
  return Math.round(raw);
}

function isWin(value) {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  const text = String(value || "").trim().toLowerCase();
  if (text === "win" || text === "victory") return true;
  if (text === "fail" || text === "loss" || text === "defeat") return false;
  return null;
}

function champKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function championFromLookup(championId, championName, champByNumeric) {
  const numeric = asNumber(championId);
  const mapped = numeric && champByNumeric ? champByNumeric[numeric] : null;
  return {
    championNumericId: numeric || 0,
    championId: (mapped && mapped.championId) || (typeof championId === "string" && !numeric ? championId : "") || "",
    championName: championName || (mapped && mapped.name) || "",
  };
}

function gamesFromPayload(payload) {
  if (!payload || typeof payload !== "object") return [];
  if (Array.isArray(payload.games)) return payload.games;
  if (payload.games && Array.isArray(payload.games.games)) return payload.games.games;
  if (Array.isArray(payload)) return payload;
  return [];
}

function participantForPlayer(game, puuid) {
  const identities = Array.isArray(game && game.participantIdentities) ? game.participantIdentities : [];
  const participants = Array.isArray(game && game.participants) ? game.participants : [];
  const wanted = String(puuid || "").trim();
  if (wanted && identities.length) {
    const identity = identities.find((row) => row && row.player && String(row.player.puuid || "") === wanted);
    if (!identity) return null;
    const participantId = String(identity.participantId ?? "").trim();
    if (!participantId) return null;
    return participants.find((row) => String(row?.participantId ?? "").trim() === participantId) || null;
  }
  if (wanted && participants.some((row) => row?.puuid)) {
    return participants.find((row) => row?.puuid === wanted) || null;
  }
  if (!identities.length && participants.length === 1) return participants[0];
  return null;
}

function normalizeMatch(raw, options = {}) {
  if (!raw || typeof raw !== "object") return null;
  const duration = durationSeconds(raw.duration ?? raw.gameDuration ?? raw.matchDuration);
  const win = isWin(raw.win ?? (raw.stats && raw.stats.win) ?? raw.result);
  if (win == null) return null;
  const champ = championFromLookup(
    raw.championNumericId ?? raw.championId,
    raw.championName || raw.champion,
    options.champByNumeric,
  );
  const kills = asNumber(raw.kills ?? (raw.stats && raw.stats.kills));
  const deaths = asNumber(raw.deaths ?? (raw.stats && raw.stats.deaths));
  const assists = asNumber(raw.assists ?? (raw.stats && raw.stats.assists));
  const remakeFlag = raw.remake === true || String(raw.endOfGameResult || "").toLowerCase().includes("abort");
  const remake = remakeFlag || (duration != null && duration < REMAKE_SECONDS);
  return {
    teamId: raw.teamId || null,
    gameId: raw.gameId || raw.matchId || "",
    gameCreation: asNumber(raw.gameCreation ?? raw.matchCreationTime) || 0,
    duration,
    remake,
    win,
    championNumericId: champ.championNumericId,
    championId: champ.championId,
    championName: champ.championName,
    kills,
    deaths,
    assists,
    gameMode: String(raw.gameMode || "").toUpperCase(),
    queueId: asNumber(raw.queueId) || 0,
  };
}

function parseLcuMatchHistory(payload, options = {}) {
  const puuid = options.puuid || "";
  const limit = Number(options.limit) > 0 ? Number(options.limit) : HISTORY_LIMIT;
  const games = gamesFromPayload(payload);
  const matches = [];
  for (const game of games) {
    if (!game || typeof game !== "object") continue;
    const participant = participantForPlayer(game, puuid);
    if (!participant) continue;
    const stats = participant.stats || participant;
    const normalized = normalizeMatch(
      {
        teamId: participant.teamId,
        gameId: game.gameId,
        gameCreation: game.gameCreation,
        gameDuration: game.gameDuration,
        queueId: game.queueId,
        gameMode: game.gameMode,
        endOfGameResult: game.endOfGameResult,
        championId: participant.championId,
        championName: participant.championName,
        win: stats.win,
        kills: stats.kills,
        deaths: stats.deaths,
        assists: stats.assists,
      },
      options,
    );
    if (normalized) matches.push(normalized);
  }
  matches.sort((a, b) => (b.gameCreation || 0) - (a.gameCreation || 0));
  return matches.slice(0, limit);
}

function parseNormalizedHistory(payload, options = {}) {
  const rows = Array.isArray(payload) ? payload : payload && Array.isArray(payload.matches) ? payload.matches : [];
  const limit = Number(options.limit) > 0 ? Number(options.limit) : HISTORY_LIMIT;
  return rows
    .map((row) => normalizeMatch(row, options))
    .filter(Boolean)
    .sort((a, b) => (b.gameCreation || 0) - (a.gameCreation || 0))
    .slice(0, limit);
}

function countedMatches(matches) {
  return (Array.isArray(matches) ? matches : []).filter((match) => match && !match.remake);
}

module.exports = {
  REMAKE_SECONDS,
  HISTORY_LIMIT,
  durationSeconds,
  isWin,
  champKey,
  championFromLookup,
  gamesFromPayload,
  participantForPlayer,
  normalizeMatch,
  parseLcuMatchHistory,
  parseNormalizedHistory,
  countedMatches,
};
