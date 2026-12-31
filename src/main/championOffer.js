"use strict";

const { detectGameMode } = require("../shared/gameMode");

async function readChampionOffer(gameflow, session, request) {
  if (gameflow?.phase !== "ChampSelect" || !session ||
      !detectGameMode({ gameflow, champSelect: session }).isMayhem) return null;
  const game = gameflow.gameData?.gameId || session.gameId;
  if (!game || (session.gameId && String(session.gameId) !== String(game))) return null;
  const cell = session.localPlayerCellId;
  if (!Number.isInteger(cell) || cell < 0) return null;
  const player = session.myTeam?.find(p => p.cellId === cell);
  if (!player) return null;
  const subset = session.allowSubsetChampionPicks === true;
  const timerPhase = session.timer?.phase;
  if (subset && timerPhase && timerPhase !== "BAN_PICK") return null;
  const picks = session.actions?.flat().filter(a => a?.actorCellId === cell &&
    a.type === "pick" && (subset && timerPhase === "BAN_PICK" ? a.completed !== true && a.isInProgress !== false :
      a.isInProgress === true && a.completed === false));
  if (picks?.length !== 1) return null;
  const action = picks[0];
  if (!Number.isSafeInteger(action.id) || action.id < 0) return null;

  // Only a small, local choice set qualifies. Never substitute the shared
  // bench, a teammate's cards, or the full list of owned champions.
  const rows = subset
    ? await request("GET", "/lol-lobby-team-builder/champ-select/v1/subset-champion-list")
    : action.championChoices ?? player.championChoices ??
    action.pickableChampionIds ?? player.pickableChampionIds ??
    session.championChoices ?? session.pickableChampionIds ??
    await request("GET", "/lol-champ-select/v1/pickable-champion-ids");
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 3) return null;
  if (rows.some(row => row?.cellId != null && row.cellId !== cell)) return null;
  const ids = rows.map(row => row?.championId ?? row);
  if (new Set(ids).size !== ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0 ||
    (!subset && session.benchChampions?.some(b => b.championId === id)))) return null;
  const actionKey = [game, cell, action.id].join("-");
  const key = [actionKey, ...ids.slice().sort((a, b) => a - b)].join("-");
  return { key, actionKey, actionId: action.id, ids };
}

function createChampionPicker(currentOffer, refreshOffer) {
  let busy = false;
  let submitted = "";
  const expired = { ok: false, message: "This offer changed. Check champ select in League." };
  return async function pickChampion(key, id) {
    const current = currentOffer();
    if (busy || !key || current?.key !== key ||
        !current.champions.some(c => c.numericId === id)) return expired;
    busy = true;
    try {
      const { offer, request } = await refreshOffer();
      if (offer?.key !== key || submitted === offer.actionKey || !offer.ids.includes(id) || currentOffer()?.key !== key) return expired;
      const pick = pickChampionRequest(offer, id);
      if (!pick) return expired;
      await request(pick.method, pick.path, pick.body);
      submitted = offer.actionKey;
      return { ok: true, message: "Pick sent to League." };
    } catch {
      return { ok: false, message: "Couldn’t confirm the pick. Check League before retrying." };
    } finally {
      busy = false;
    }
  };
}

function pickChampionRequest(offer, championId) {
  if (!offer || !Number.isSafeInteger(offer.actionId) || offer.actionId < 0) return null;
  const id = Number(championId) || 0;
  if (!Number.isSafeInteger(id) || id <= 0 || !Array.isArray(offer.ids) || !offer.ids.includes(id)) return null;
  return {
    method: "PATCH",
    path: "/lol-champ-select/v1/session/actions/" + offer.actionId,
    body: { championId: id, completed: true },
  };
}

module.exports = { readChampionOffer, createChampionPicker, pickChampionRequest };
