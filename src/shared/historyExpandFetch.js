"use strict";

const { shapeFallbackFromMatch } = require("./historyGameDetail");

function savedHistoryDetail(match) {
  if (!match || !Array.isArray(match.scoreboard) || !match.scoreboard.length) return null;
  return shapeFallbackFromMatch(match);
}

function runHistoryExpandFetch({
  open,
  gameId,
  match,
  hasDetail,
  partial,
  fetchDetail,
  attemptRef,
  onLoading,
  onSuccess,
  onError,
}) {
  if (!open || (hasDetail && !partial) || !gameId) return;

  const attempt = ++attemptRef.current;
  onLoading();

  fetchDetail(gameId, match)
    .then((payload) => {
      if (attempt !== attemptRef.current) return;
      if (payload?.detail) {
        onSuccess(payload);
        return;
      }
      onError(payload?.error || "Could not load match details.");
    })
    .catch(() => {
      if (attempt !== attemptRef.current) return;
      onError("Could not load match details.");
    });
}

module.exports = {
  savedHistoryDetail,
  runHistoryExpandFetch,
};
