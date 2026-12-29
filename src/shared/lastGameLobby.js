"use strict";

const {
  gamesFromPayload,
  participantForPlayer,
  durationSeconds,
  championFromLookup,
} = require("./matchHistory");

function gameRemake(game) {
  if (!game || typeof game !== "object") return true;
  const duration = durationSeconds(game.gameDuration ?? game.duration);
  const abort = String(game.endOfGameResult || "").toLowerCase().includes("abort");
  if (abort) return true;
  if (duration != null && duration < 300) return true;
  return false;
}

function gameHasFullRoster(game) {
  if (!game || typeof game !== "object") return false;
  const identities = Array.isArray(game.participantIdentities) ? game.participantIdentities.length : 0;
  const participants = Array.isArray(game.participants) ? game.participants.length : 0;
  if (identities >= 2 && participants >= 2) return true;
  if (participants >= 2) {
    return participants.some((row) => String(row?.puuid || "").trim()) || identities >= 2;
  }
  return false;
}

function normalizeHistoryGamePayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  if (payload.participants || payload.participantIdentities) return payload;
  if (payload.game && typeof payload.game === "object") return payload.game;
  return payload;
}

function parseGameParticipants(game, champByNumeric) {
  if (!game || typeof game !== "object") return [];
  const identities = Array.isArray(game.participantIdentities) ? game.participantIdentities : [];
  const participants = Array.isArray(game.participants) ? game.participants : [];
  const byParticipantId = new Map(
    participants.map((row) => [String(row?.participantId ?? "").trim(), row]).filter(([id]) => id),
  );
  const rows = [];
  for (const identity of identities) {
    const puuid = String(identity?.player?.puuid || "").trim();
    if (!puuid) continue;
    const participantId = String(identity.participantId ?? "").trim();
    const participant = participantId ? byParticipantId.get(participantId) : null;
    if (!participant) continue;
    const champ = championFromLookup(participant.championId, participant.championName, champByNumeric);
    rows.push({
      puuid,
      teamId: participant.teamId,
      championNumericId: champ.championNumericId,
      championId: champ.championId,
      championName: champ.championName,
    });
  }
  if (!rows.length) {
    for (const participant of participants) {
      const puuid = String(participant?.puuid || "").trim();
      if (!puuid) continue;
      const champ = championFromLookup(participant.championId, participant.championName, champByNumeric);
      rows.push({
        puuid,
        teamId: participant.teamId,
        championNumericId: champ.championNumericId,
        championId: champ.championId,
        championName: champ.championName,
      });
    }
  }
  return rows;
}

function selectLastCompletedGame(games, options = {}) {
  const localPuuid = String(options.localPuuid || "").trim();
  const excludeGameId = String(options.excludeGameId || "").trim();
  const rows = (Array.isArray(games) ? games : [])
    .filter((game) => game && typeof game === "object")
    .slice()
    .sort((a, b) => (Number(b.gameCreation) || 0) - (Number(a.gameCreation) || 0));
  for (const game of rows) {
    if (gameRemake(game)) continue;
    const gameId = String(game.gameId ?? game.matchId ?? "").trim();
    if (excludeGameId && gameId && gameId === excludeGameId) continue;
    if (localPuuid && !participantForPlayer(game, localPuuid)) continue;
    const participants = parseGameParticipants(game, options.champByNumeric);
    if (localPuuid && !participants.some((row) => row.puuid === localPuuid)) continue;
    if (!participants.length) continue;
    return game;
  }
  return null;
}

function buildLastGameLookup(game, options = {}) {
  const localPuuid = String(options.localPuuid || "").trim();
  if (!game || !localPuuid) return null;
  const participants = parseGameParticipants(game, options.champByNumeric);
  const local = participants.find((row) => row.puuid === localPuuid);
  if (!local || local.teamId == null) return null;
  const localTeam = Number(local.teamId);
  const players = new Map();
  for (const row of participants) {
    if (!row.puuid || row.puuid === localPuuid) continue;
    if (row.teamId == null) continue;
    const relation = Number(row.teamId) === localTeam ? "ally" : "enemy";
    const championName =
      String(row.championName || "").trim() || String(row.championId || "").trim() || "Unknown";
    players.set(row.puuid, {
      championName,
      championId: row.championId || "",
      championNumericId: row.championNumericId || 0,
      relation,
    });
  }
  if (!players.size) return null;
  return {
    gameId: String(game.gameId ?? game.matchId ?? ""),
    players,
  };
}

function lastGameLabel(info) {
  if (!info) return "";
  const champion = String(info.championName || info.championId || "Unknown").trim() || "Unknown";
  const relation = info.relation === "ally" ? "ally" : "enemy";
  return `Last: ${champion} · ${relation}`;
}

function lastGameLookupFromPayload(payload, options = {}) {
  const games = gamesFromPayload(payload);
  const game = selectLastCompletedGame(games, options);
  return buildLastGameLookup(game, options);
}

async function resolveLastGameLookupFromList(listPayload, options = {}) {
  const games = gamesFromPayload(listPayload);
  const picked = selectLastCompletedGame(games, options);
  if (!picked) return null;
  let game = picked;
  const gameId = String(picked.gameId ?? picked.matchId ?? "").trim();
  if (!gameHasFullRoster(picked) && gameId && typeof options.readGame === "function") {
    const detail = normalizeHistoryGamePayload(await options.readGame(gameId));
    if (detail && gameHasFullRoster(detail)) game = detail;
  }
  return buildLastGameLookup(game, options);
}

function attachLastGameToPlayers(players, lookup, options = {}) {
  const localPuuid = String(options.localPuuid || "").trim();
  if (!lookup || !(lookup.players instanceof Map) || !lookup.players.size) return;
  const list = Array.isArray(players) ? players : [];
  for (const player of list) {
    if (!player || player.you) continue;
    if (localPuuid && player.puuid === localPuuid) continue;
    if (player.hidden || player.anonymous) continue;
    const puuid = String(player.puuid || "").trim();
    if (!puuid) continue;
    const hit = lookup.players.get(puuid);
    if (!hit) continue;
    const scout = player.scout || {};
    scout.lastGame = {
      championName: hit.championName,
      championId: hit.championId,
      relation: hit.relation,
      label: lastGameLabel(hit),
    };
    player.scout = scout;
  }
}

module.exports = {
  gameRemake,
  gameHasFullRoster,
  normalizeHistoryGamePayload,
  parseGameParticipants,
  selectLastCompletedGame,
  buildLastGameLookup,
  lastGameLabel,
  lastGameLookupFromPayload,
  resolveLastGameLookupFromList,
  attachLastGameToPlayers,
};