"use strict";

function emptyChampOfferForegroundState() {
  return { lobbyKey: "", foregrounded: false };
}

function resetChampOfferForegroundState(state, lobbyKey = "") {
  const next = String(lobbyKey || "");
  if (state.lobbyKey !== next) {
    state.lobbyKey = next;
    state.foregrounded = false;
  }
  return state;
}

function shouldForegroundChampOffer(state, { lobbyKey = "", hasOffer = false, enabled = true } = {}) {
  if (enabled === false || !hasOffer) return false;
  resetChampOfferForegroundState(state, lobbyKey || state.lobbyKey);
  if (!state.lobbyKey) return false;
  return !state.foregrounded;
}

function markChampOfferForegrounded(state) {
  state.foregrounded = true;
  return state;
}

module.exports = {
  emptyChampOfferForegroundState,
  resetChampOfferForegroundState,
  shouldForegroundChampOffer,
  markChampOfferForegrounded,
};