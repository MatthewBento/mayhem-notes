"use strict";

function validStat(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function contribution(players) {
  if (players?.length !== 5) return null;
  const locals = players.filter(player => player.you);
  if (locals.length !== 1) return null;
  const [you] = locals;

  function share(field, amount) {
    if (!players.every(player => validStat(player[field]))) return null;
    const total = players.reduce((sum, player) => sum + player[field], 0);
    if (!total || amount > total) return null;
    return { amount, total, percent: amount / total * 100 };
  }

  const participation = validStat(you.assists) ? share("kills", you.kills + you.assists) : null;
  const damage = share("championDamage", you.championDamage);
  return participation || damage ? { participation, damage } : null;
}

function previousParticipation(match, matches) {
  if (!match.gameMode || match.gameMode === "League") return null;
  const previous = matches.filter(row =>
    row.gameMode === match.gameMode && row.endedAt < match.endedAt &&
    row.id !== match.id && (!match.gameId || String(row.gameId) !== String(match.gameId))
  ).sort((a, b) => b.endedAt - a.endedAt);
  const values = [];
  for (const row of previous) {
    const allies = row.scoreboard?.filter(player => player.side === "ally");
    const stat = contribution(allies)?.participation;
    if (stat) values.push(stat.percent);
    if (values.length === 5) break;
  }
  if (!values.length) return null;
  return { count: values.length, average: values.reduce((sum, value) => sum + value, 0) / values.length };
}

module.exports = { contribution, previousParticipation };
