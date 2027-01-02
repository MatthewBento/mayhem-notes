"use strict";

function visibleTeamSpells({ live, enabled, focused, missingLive, visible, sim }) {
  if (!enabled || !focused || missingLive || visible || sim || !live?.inGame) return [];
  return live.teamSpells || [];
}

function overlayShouldShow(state = {}) {
  if (state.sim) return true;
  if (state.visible || state.teamSpells?.length) return true;
  if (state.skillHighlight && state.skillHighlight.visible && state.skillHighlight.ability) return true;
  return false;
}

function overlayHasStatusBox(html, js) {
  const markup = String(html || "");
  const script = String(js || "");
  if (/id=["']status["']/.test(markup)) return true;
  if (/Stats updated/.test(markup) || /Stats updated/.test(script)) return true;
  if (/Data: arammayhem.com/.test(markup)) return true;
  return false;
}

module.exports = {
  visibleTeamSpells,
  overlayShouldShow,
  overlayHasStatusBox,
};
