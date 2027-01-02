"use strict";

const MAYHEM_MODE = "KIWI";

function samePlayer(active, player) {
  if (!active || !player) return false;
  const activeId = fullRiotId(active);
  const playerId = fullRiotId(player);
  if (activeId && playerId) return activeId === playerId;
  const playerNames = namesFor(player);
  return namesFor(active).some((name) => playerNames.includes(name));
}

function namesFor(player) {
  return [player.summonerName, player.summonerInternalName, player.riotId, player.riotIdGameName,
    player.gameName, fullRiotId(player).split("#")[0]]
    .filter(Boolean)
    .map((value) => String(value).trim().toLowerCase()).filter(Boolean);
}

function fullRiotId(player) {
  if (typeof player.riotId === "string" && player.riotId.includes("#")) return player.riotId.toLowerCase();
  const name = player.riotIdGameName || player.gameName;
  const tag = player.riotIdTagLine || player.tagLine;
  if (name && tag) return `${name}#${tag}`.toLowerCase();
  return "";
}

function findActivePlayer(active, players) {
  if (!active) return null;
  if (active.puuid) {
    const exact = players.find(player => player?.puuid === active.puuid);
    if (exact) return exact;
    players = players.filter(player => !player?.puuid);
  }
  const activeId = fullRiotId(active);
  if (activeId) {
    const exact = players.find((player) => player && fullRiotId(player) === activeId);
    if (exact) return exact;
  }
  const matches = players.filter((player) => samePlayer(active, player));
  return matches.length === 1 ? matches[0] : null;
}

function score(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function abilityRanks(abilities) {
  const ranks = {};
  for (const key of ["Q", "W", "E", "R"]) {
    const slot = abilities && abilities[key];
    const level = slot && (slot.abilityLevel ?? slot.level);
    ranks[key] = level != null && Number.isInteger(Number(level)) && Number(level) >= 0 ? Number(level) : null;
  }
  return ranks;
}

// Live Client reports equipped spells, without cast times or remaining cooldowns.
function teammateSpells(self, players) {
  if (!self?.team) return [];
  function spellName(spell) {
    return typeof spell?.displayName === "string" ? spell.displayName.trim() : "";
  }
  return players
    .filter(player => player !== self && player?.team === self.team && player.championName)
    .map(player => ({
      champion: player.championName,
      first: spellName(player.summonerSpells?.summonerSpellOne),
      second: spellName(player.summonerSpells?.summonerSpellTwo),
    }))
    .filter(row => row.first || row.second);
}

function interpretLiveData(payload) {
  if (!payload || typeof payload !== "object") {
    return { inGame: false, isMayhem: false };
  }
  const gameData = payload.gameData || {};
  const active = payload.activePlayer || {};
  const players = Array.isArray(payload.allPlayers) ? payload.allPlayers : [];
  if (!gameData.gameMode && !players.some(player => player?.championName)) {
    return { inGame: false, isMayhem: false, items: [], abilities: {} };
  }
  const self = findActivePlayer(active, players);
  const mode = String(gameData.gameMode || "");
  const items = Array.isArray(self && self.items)
    ? self.items
        .filter((item) => item && (item.itemID || item.itemId || item.displayName || item.name))
        .map((item) => ({
          id: item.itemID ?? item.itemId ?? null,
          name: item.displayName || item.name || "",
          slot: Number.isInteger(item.slot) ? item.slot : null,
          count: item.count || 1,
        }))
    : [];
  const scores = (self && self.scores) || {};
  const augments = []
    .concat((self && (self.augments || self.cherryAugments || self.playerAugments)) || [])
    .concat(payload.augments || [])
    .map((entry) => (typeof entry === "string" ? entry : entry && (entry.name || entry.augmentName || entry.id)))
    .filter(Boolean);
  return {
    inGame: true,
    gameMode: mode,
    isMayhem: mode.toUpperCase() === MAYHEM_MODE,
    championName: (self && self.championName) || "",
    level: Number(active.level ?? (self && self.level) ?? 0) || 0,
    gold: Number.isFinite(active.currentGold) ? Math.floor(active.currentGold) : null,
    damage: scores.totalDamageDealtToChampions ?? self?.totalDamageDealtToChampions ?? null,
    dead: Boolean(self && (self.isDead || self.dead)),
    gameTime: Number(gameData.gameTime) || 0,
    gameVersion: gameData.gameVersion || "",
    mapName: gameData.mapName || "",
    items,
    teamSpells: teammateSpells(self, players),
    inventoryKnown: Array.isArray(self?.items),
    abilities: abilityRanks(active.abilities),
    abilityNames: Object.fromEntries(["Q", "W", "E"].map(key => [key, active.abilities?.[key]?.displayName || ""])),
    summonerName: active.summonerName || active.riotIdGameName || "",
    kills: score(scores.kills),
    deaths: score(scores.deaths),
    assists: score(scores.assists),
    // Keep only scoreboard data for local history, without player identifiers.
    scoreboard: self?.team ? players
      .filter(player => player?.team && player.championName)
      .map(player => ({
        championName: player.championName,
        side: player.team === self.team ? "ally" : "enemy",
        you: player === self,
        kills: score(player.scores?.kills),
        deaths: score(player.scores?.deaths),
        assists: score(player.scores?.assists),
      })) : [],
    augments,
  };
}

/** A fresh gameflow phase here rules out both champ select and live play. */
const INACTIVE_GAMEFLOW_PHASES = new Set([
  "None",
  "Lobby",
  "Matchmaking",
  "ReadyCheck",
  "WaitingForStats",
  "EndOfGame",
  "TerminatedInError",
  "PreEndOfGame",
]);

const STALE_LIVE_CLIENT_PHASES = new Set([...INACTIVE_GAMEFLOW_PHASES, "ChampSelect"]);

const ACTIVE_LIVE_CLIENT_PHASES = new Set([
  "InProgress",
  "Reconnect",
  "GameStart",
]);

/**
 * Whether Live Client Data (port 2999) should drive the current roster.
 * During champ select and other pre-game phases the client often still serves the last game.
 */
function trustLiveClientForPhase(session, live) {
  if (!live || !live.inGame) return false;
  const phase = session && session.phase;
  if (!phase) return true;
  if (STALE_LIVE_CLIENT_PHASES.has(phase)) return false;
  if (phase === "GameStart" && Number(live.gameTime) > 45) return false;
  if (ACTIVE_LIVE_CLIENT_PHASES.has(phase)) return true;
  return false;
}

/** Skip port 2999 while champ select is open unless gameflow already moved in-game. */
function shouldFetchLiveClient(session, champSelect) {
  const phase = session && session.phase;
  if (phase && STALE_LIVE_CLIENT_PHASES.has(phase)) return false;
  const champActive =
    champSelect &&
    Array.isArray(champSelect.myTeam) &&
    champSelect.myTeam.length > 0;
  if (
    champActive &&
    phase !== "InProgress" &&
    phase !== "GameStart" &&
    phase !== "Reconnect"
  ) {
    return false;
  }
  return true;
}

module.exports = {
  INACTIVE_GAMEFLOW_PHASES,
  MAYHEM_MODE,
  interpretLiveData,
  samePlayer,
  findActivePlayer,
  STALE_LIVE_CLIENT_PHASES,
  ACTIVE_LIVE_CLIENT_PHASES,
  trustLiveClientForPhase,
  shouldFetchLiveClient,
};
