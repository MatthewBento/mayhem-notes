"use strict";

const { interpretChampSelectRoster, emptyRoster } = require("./roster");

const PRE_GAME_LOBBY_PHASES = new Set(["Lobby", "Matchmaking", "ReadyCheck"]);

function interpretLobbyRoster(lobby, options = {}) {
  const members = lobby && Array.isArray(lobby.members)
    ? lobby.members.filter((member) => member && typeof member === "object")
    : [];
  if (!members.length) {
    return {
      ...emptyRoster(options),
      lobby: true,
      status: "Lobby",
      message: "Players appear when League reveals the lobby.",
    };
  }
  const local = lobby.localMember || {};
  const localIndex = members.findIndex((member) =>
    member.isLocalMember === true ||
    Boolean(local.puuid && member.puuid === local.puuid) ||
    Boolean(local.summonerId && member.summonerId === local.summonerId),
  );
  const custom = Boolean(lobby.gameConfig && lobby.gameConfig.isCustom);
  const localTeam = localIndex >= 0 ? members[localIndex].teamId : 0;
  const mine = [];
  const others = [];
  members.forEach((member, index) => {
    const player = { ...member, cellId: index, championId: 0, championPickIntent: 0 };
    if (custom && localTeam && member.teamId && member.teamId !== localTeam) others.push(player);
    else mine.push(player);
  });
  const roster = interpretChampSelectRoster(
    { myTeam: mine, theirTeam: others, localPlayerCellId: localIndex },
    options,
  );
  for (const player of [...roster.blue, ...roster.red]) {
    player.championName = "Lobby";
  }
  return {
    ...roster,
    inGame: false,
    champSelect: false,
    lobby: true,
    custom,
    enemiesKnown: roster.red.length > 0,
    status: options.phase === "Matchmaking" ? "In queue" : options.phase === "ReadyCheck" ? "Match found" : "Lobby",
  };
}

module.exports = { PRE_GAME_LOBBY_PHASES, interpretLobbyRoster };
