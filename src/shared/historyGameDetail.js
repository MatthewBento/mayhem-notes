"use strict";

const { normalizeHistoryGamePayload } = require("./lastGameLobby");
const { championFromLookup, champKey } = require("./matchHistory");
const { resolveChampionPortraitId, bundledChampByNumeric } = require("./championPortrait");

function asNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function itemIdsFromStats(stats) {
  if (!stats || typeof stats !== "object") return [];
  const ids = [];
  for (let slot = 0; slot <= 6; slot += 1) {
    const id = asNumber(stats[`item${slot}`]);
    if (id && id > 0) ids.push(id);
  }
  return ids;
}

function itemSlotsFromStats(stats) {
  if (!stats || typeof stats !== "object") return [];
  const slots = [];
  let any = false;
  for (let slot = 0; slot <= 6; slot += 1) {
    const id = asNumber(stats[`item${slot}`]);
    if (id && id > 0) {
      slots.push({ id, name: "" });
      any = true;
    } else {
      slots.push(null);
    }
  }
  return any ? slots : [];
}

function puuidFromRow(participant, identity) {
  const player = (identity && identity.player) || {};
  return String(player.puuid || (participant && participant.puuid) || "").trim();
}

function augmentsFromParticipant(participant, stats) {
  const raw = []
    .concat(Array.isArray(participant?.playerAugments) ? participant.playerAugments : [])
    .concat(Array.isArray(participant?.augments) ? participant.augments : [])
    .concat(Array.isArray(stats?.playerAugments) ? stats.playerAugments : []);
  for (let index = 1; index <= 4; index += 1) {
    const key = stats && stats[`playerAugment${index}`];
    if (key != null && key !== "") raw.push(key);
  }
  return raw
    .map((entry) => {
      if (typeof entry === "string" || typeof entry === "number") {
        const scalar = String(entry).trim();
        return scalar ? { augmentId: scalar, name: "" } : null;
      }
      if (!entry || typeof entry !== "object") return null;
      const augmentId = String(entry.augmentId || entry.id || entry.augment || "").trim();
      const name = String(entry.name || entry.augmentName || "").trim();
      if (!augmentId && !name) return null;
      return { augmentId, name: name || augmentId };
    })
    .filter(Boolean);
}

function riotIdFromIdentity(identity) {
  const player = (identity && identity.player) || {};
  const gameName = String(player.gameName || player.summonerName || "").trim();
  const tagLine = String(player.tagLine || "").trim();
  if (gameName && tagLine) return `${gameName}#${tagLine}`;
  const riotId = String(player.riotId || "").trim();
  return riotId || gameName || "";
}

function isValidHistoryGame(payload) {
  const game = normalizeHistoryGamePayload(payload);
  if (!game || !Array.isArray(game.participants) || !game.participants.length) return false;
  const participantIds = new Set();
  for (const participant of game.participants) {
    if (!participant || typeof participant !== "object" || Array.isArray(participant)) return false;
    const teamId = asNumber(participant.teamId);
    if (teamId == null || teamId <= 0) return false;
    const championId = participant.championId;
    const numericChampion = asNumber(championId);
    const hasChampion =
      (numericChampion != null && numericChampion > 0) ||
      (numericChampion == null && typeof championId === "string" && championId.trim() !== "") ||
      (typeof participant.championName === "string" && participant.championName.trim() !== "");
    if (!hasChampion) return false;
    const stats = participant.stats || participant;
    if (typeof stats !== "object" || Array.isArray(stats)) return false;
    if (!["win", "kills", "deaths", "assists", "totalDamageDealtToChampions", "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS", "totalDamageDealt"]
      .some((key) => stats[key] != null)) return false;
    const id = String(participant.participantId ?? "").trim();
    if (id) {
      if (participantIds.has(id)) return false;
      participantIds.add(id);
    }
  }
  if (Array.isArray(game.participantIdentities)) {
    for (const identity of game.participantIdentities) {
      const id = String(identity?.participantId ?? "").trim();
      if (id && !participantIds.has(id)) return false;
    }
  }
  return true;
}

function participantChampionKey(participant, champByNumeric) {
  const champ = championFromLookup(participant.championId, participant.championName, champByNumeric);
  return (
    resolveChampionPortraitId({
      championId: champ.championId,
      championName: champ.championName,
      championNumericId: champ.championNumericId,
    }) || champKey(champ.championName || champ.championId)
  );
}

function resolveLocalParticipant(game, localHint = {}, champByNumeric = bundledChampByNumeric) {
  const participants = Array.isArray(game.participants) ? game.participants : [];
  const puuid = String(localHint.puuid || "").trim();
  if (puuid) {
    const identities = Array.isArray(game.participantIdentities) ? game.participantIdentities : [];
    const matchedIds = new Set(
      identities
        .filter((identity) => identity?.player && String(identity.player.puuid || "").trim() === puuid)
        .map((identity) => String(identity.participantId ?? "").trim())
        .filter(Boolean),
    );
    const byPuuid = participants.filter((participant) => {
      const id = String(participant.participantId ?? "").trim();
      return (id && matchedIds.has(id)) || String(participant.puuid || "").trim() === puuid;
    });
    if (byPuuid.length === 1) return byPuuid[0];
    if (byPuuid.length > 1) return null;
  }

  const hintName = String(localHint.championName || "").trim();
  const hintId = String(localHint.championId || "").trim();
  const wanted =
    (hintName && resolveChampionPortraitId({ championName: hintName })) ||
    (hintId && resolveChampionPortraitId({ championId: hintId })) ||
    champKey(hintName || hintId);
  if (!wanted) return null;

  let candidates = participants.filter(
    (participant) => participantChampionKey(participant, champByNumeric) === wanted,
  );
  if (candidates.length === 1) return candidates[0];
  if (!candidates.length) return null;

  const teamId = asNumber(localHint.teamId);
  if (teamId != null) {
    candidates = candidates.filter((participant) => asNumber(participant.teamId) === teamId);
    if (candidates.length === 1) return candidates[0];
  }

  const scoreKeys = ["kills", "deaths", "assists"];
  if (scoreKeys.every((key) => asNumber(localHint[key]) != null)) {
    candidates = candidates.filter((participant) => {
      const stats = participant.stats || participant;
      return scoreKeys.every(
        (key) => asNumber(stats[key]) != null && asNumber(stats[key]) === asNumber(localHint[key]),
      );
    });
    if (candidates.length === 1) return candidates[0];
  }
  return null;
}

function teamWin(participants, teamId) {
  const row = participants.find((player) => Number(player.teamId) === Number(teamId));
  if (!row) return null;
  const stats = row.stats || row;
  if (stats.win === true || stats.win === 1) return true;
  if (stats.win === false || stats.win === 0) return false;
  const text = String(stats.win || "").toLowerCase();
  if (text === "win") return true;
  if (text === "fail" || text === "loss") return false;
  return null;
}

function normalizePlayerRow(row, options = {}) {
  const stats = row.participant.stats || row.participant;
  const damage = asNumber(
    stats.totalDamageDealtToChampions ?? stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS ?? stats.totalDamageDealt,
  );
  const champ = championFromLookup(
    row.participant.championId,
    row.participant.championName,
    options.champByNumeric,
  );
  let augments = augmentsFromParticipant(row.participant, stats);
  if (row.you && Array.isArray(options.localAugments) && options.localAugments.length) {
    augments = options.localAugments.map((augment) => ({
      augmentId: String(augment.augmentId || augment.id || augment.name || "").trim(),
      name: String(augment.name || augment.augmentId || "").trim(),
    })).filter((augment) => augment.augmentId || augment.name);
  }
  const items = itemIdsFromStats(stats).map((id) => ({ id, name: "" }));
  const itemSlots = itemSlotsFromStats(stats);
  const championPortraitId = resolveChampionPortraitId({
    championId: champ.championId,
    championName: champ.championName,
    championNumericId: champ.championNumericId,
  });
  return {
    participantId: row.participantId,
    teamId: row.participant.teamId,
    championId: champ.championId || champ.championName,
    championNumericId: champ.championNumericId || 0,
    championPortraitId,
    championName: champ.championName || String(row.participant.championName || "").trim(),
    riotId: row.riotId,
    kills: asNumber(stats.kills),
    deaths: asNumber(stats.deaths),
    assists: asNumber(stats.assists),
    damage,
    championDamage: asNumber(stats.totalDamageDealtToChampions ?? stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS),
    items,
    itemSlots,
    augments,
    puuid: row.puuid || "",
    you: row.you === true,
    side: row.side,
  };
}

function shapeMatchHistoryGame(payload, options = {}) {
  if (!isValidHistoryGame(payload)) return null;
  const game = normalizeHistoryGamePayload(payload);
  const champByNumeric = options.champByNumeric || bundledChampByNumeric;
  const localParticipant = resolveLocalParticipant(game, options.localHint || {}, champByNumeric);
  if (!localParticipant) return null;
  const localTeamId = asNumber(localParticipant.teamId);
  if (localTeamId == null || game.participants.some((participant) => asNumber(participant.teamId) == null)) {
    return null;
  }
  const identities = Array.isArray(game.participantIdentities) ? game.participantIdentities : [];
  const identityByParticipantId = new Map(
    identities
      .filter(Boolean)
      .map((identity) => [String(identity.participantId ?? "").trim(), identity]),
  );
  const rows = [];
  for (const participant of game.participants) {
    const participantId = String(participant.participantId ?? "").trim();
    const identity = identityByParticipantId.get(participantId);
    rows.push({
      participant,
      participantId,
      riotId: riotIdFromIdentity(identity),
      puuid: puuidFromRow(participant, identity),
      you: participant === localParticipant,
      side: asNumber(participant.teamId) === localTeamId ? "ally" : "enemy",
    });
  }
  rows.sort((a, b) => Number(a.participantId) - Number(b.participantId));
  const players = rows.map((row) =>
    normalizePlayerRow(row, {
      champByNumeric,
      localAugments: row.you ? options.localHint?.augments : null,
    }),
  );
  const allyTeamId = players.find((player) => player.side === "ally")?.teamId;
  const allyWin =
    allyTeamId != null ? teamWin(game.participants, allyTeamId) : options.localHint?.win ?? null;
  const maxDamage = Math.max(1, ...players.map((player) => player.damage || 0));
  const stamped = players.map((player) => ({
    ...player,
    damagePct: player.damage == null ? 0 : Math.round((player.damage / maxDamage) * 100),
  }));
  return {
    gameId: String(game.gameId ?? game.matchId ?? options.gameId ?? ""),
    gameMode: String(game.gameMode || options.localHint?.gameMode || ""),
    duration: asNumber(game.gameDuration ?? game.duration),
    queueId: asNumber(game.queueId) || 0,
    ally: {
      win: allyWin,
      players: stamped.filter((player) => player.side === "ally"),
    },
    enemy: {
      win: allyWin == null ? null : !allyWin,
      players: stamped.filter((player) => player.side === "enemy"),
    },
    maxDamage,
  };
}

function shapeFallbackFromMatch(match) {
  if (!match || typeof match !== "object") return null;
  const localAugments = Array.isArray(match.augments) ? match.augments : [];
  const board = Array.isArray(match.scoreboard) ? match.scoreboard : [];
  const players = board.map((row) => ({
    championId: row.championId || row.championName || "",
    championPortraitId: resolveChampionPortraitId({
      championId: row.championId,
      championName: row.championName,
    }),
    championName: row.championName || "",
    riotId: row.riotId || "",
    kills: asNumber(row.kills),
    deaths: asNumber(row.deaths),
    assists: asNumber(row.assists),
    damage:
      row.you === true && asNumber(row.damage) == null ? asNumber(match.damage) : asNumber(row.damage),
    items:
      row.you === true && (!Array.isArray(row.items) || row.items.length === 0)
        ? Array.isArray(match.items) ? match.items : []
        : Array.isArray(row.items) ? row.items : [],
    augments: row.you ? localAugments : [],
    you: row.you === true,
    side: row.side === "enemy" ? "enemy" : "ally",
    damagePct: 0,
  }));
  if (!players.length && match.championName) {
    players.push({
      championId: match.championId || match.championName,
      championPortraitId: resolveChampionPortraitId({
        championId: match.championId,
        championName: match.championName,
      }),
      championName: match.championName,
      riotId: "",
      kills: asNumber(match.kills),
      deaths: asNumber(match.deaths),
      assists: asNumber(match.assists),
      damage: asNumber(match.damage),
      items: Array.isArray(match.items) ? match.items : [],
      augments: localAugments,
      you: true,
      side: "ally",
      damagePct: 100,
    });
  }
  const maxDamage = Math.max(1, ...players.map((player) => player.damage || 0), match.damage || 0);
  const stamped = players.map((player) => ({
    ...player,
    damagePct: player.damage == null ? 0 : Math.round((player.damage / maxDamage) * 100),
  }));
  const allyWin = match.win === true ? true : match.win === false ? false : null;
  return {
    gameId: String(match.gameId || ""),
    gameMode: String(match.gameMode || ""),
    duration: asNumber(match.duration),
    queueId: 0,
    ally: {
      win: allyWin,
      players: stamped.filter((player) => player.side === "ally"),
    },
    enemy: {
      win: allyWin == null ? null : !allyWin,
      players: stamped.filter((player) => player.side === "enemy"),
    },
    maxDamage,
    partial: true,
  };
}

function localHintFromMatch(match) {
  if (!match || typeof match !== "object") return {};
  return {
    championId: match.championId,
    championName: match.championName,
    kills: match.kills,
    deaths: match.deaths,
    assists: match.assists,
    win: match.win,
    gameMode: match.gameMode,
    augments: match.augments,
    teamId: match.teamId,
  };
}

module.exports = {
  asNumber,
  isValidHistoryGame,
  itemIdsFromStats,
  itemSlotsFromStats,
  augmentsFromParticipant,
  shapeMatchHistoryGame,
  shapeFallbackFromMatch,
  localHintFromMatch,
};
