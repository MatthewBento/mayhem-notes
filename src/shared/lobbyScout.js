"use strict";

const { countedMatches, champKey, HISTORY_LIMIT } = require("./matchHistory");
const { isAnonymousChampSelectName } = require("./profiles");

const MIN_STREAK = 3;
const MIN_FORM_GAMES = 6;
const MIN_OFF_CHAMP_POOL = 10;
const MIN_CHAMP_GAMES_WEAK = 3;
const MIN_CHAMP_GAMES_SPECIALIST = 4;
const COLD_WR = 0.3;
const HOT_WR = 0.7;
const WEAK_CHAMP_WR = 1 / 3;
const SPECIALIST_WR = 0.65;
const SPECIALIST_KDA = 3.5;
const SPECIALIST_PICK_SHARE = 0.4;
const HEAVY_DEATHS = 7;
const HIGH_ELO_TIERS = new Set(["diamond", "master", "grandmaster", "challenger"]);
const RANK_GAP = 700;

function pct(wins, games) {
  if (!games) return null;
  return wins / games;
}

function formatPct(wins, games) {
  if (!games) return "";
  const value = (wins / games) * 100;
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`;
}

function recordText(wins, losses) {
  return `${wins}W–${losses}L`;
}

function kdaValue(kills, deaths, assists) {
  if (kills == null || deaths == null || assists == null) return null;
  return (kills + assists) / Math.max(deaths, 1);
}

function formatKda(value) {
  if (value == null || !Number.isFinite(value)) return "";
  return value.toFixed(1);
}

function currentStreak(matches) {
  const rows = countedMatches(matches);
  if (!rows.length) return { side: "", count: 0 };
  const win = rows[0].win;
  let count = 0;
  for (const row of rows) {
    if (row.win !== win) break;
    count += 1;
  }
  return { side: win ? "W" : "L", count };
}

function formSummary(matches, windowSize = 10) {
  const rows = countedMatches(matches).slice(0, windowSize);
  const wins = rows.filter((row) => row.win).length;
  const losses = rows.length - wins;
  const deaths = rows.map((row) => row.deaths).filter((value) => value != null);
  const deathAvg = deaths.length ? deaths.reduce((sum, value) => sum + value, 0) / deaths.length : null;
  return {
    games: rows.length,
    wins,
    losses,
    results: rows.map((row) => (row.win ? "W" : "L")),
    text: rows.length ? `${recordText(wins, losses)} last ${rows.length}` : "",
    shortText: rows.length ? recordText(wins, losses) : "",
    deathAvg,
    deathSamples: deaths.length,
  };
}

function sameChampion(match, player) {
  if (!match || !player) return false;
  if (player.championNumericId && match.championNumericId && Number(player.championNumericId) === Number(match.championNumericId)) {
    return true;
  }
  const playerKeys = [player.championId, player.championName].map(champKey).filter(Boolean);
  const matchKeys = [match.championId, match.championName].map(champKey).filter(Boolean);
  return playerKeys.some((key) => matchKeys.includes(key));
}

function pickedChampion(player) {
  const name = String((player && player.championName) || "").trim();
  if (!name) return false;
  const lowered = name.toLowerCase();
  return lowered !== "picking" && lowered !== "not picked" && lowered !== "unknown champion";
}

function championStats(matches, player) {
  const rows = countedMatches(matches).filter((match) => sameChampion(match, player));
  const wins = rows.filter((row) => row.win).length;
  const losses = rows.length - wins;
  const kills = rows.reduce((sum, row) => sum + (row.kills || 0), 0);
  const deaths = rows.reduce((sum, row) => sum + (row.deaths || 0), 0);
  const assists = rows.reduce((sum, row) => sum + (row.assists || 0), 0);
  const kdaReady = rows.length > 0 && rows.every((row) => row.kills != null && row.deaths != null && row.assists != null);
  return {
    games: rows.length,
    wins,
    losses,
    winRate: pct(wins, rows.length),
    kda: kdaReady ? kdaValue(kills, deaths, assists) : null,
    pickShare: countedMatches(matches).length ? rows.length / countedMatches(matches).length : 0,
  };
}

function tag(id, tone, label, proof) {
  return { id, tone, label, proof: proof || label };
}

function scoutAvailability(player) {
  if (!player) return { status: "unavailable", reason: "History unavailable" };
  if (player.anonymous || isAnonymousChampSelectName(player.riotId || player.gameName || player.summonerName)) {
    return { status: "anonymous", reason: "History unavailable · anonymous champ select" };
  }
  if (player.hidden) return { status: "hidden", reason: "History unavailable · Streamer Mode" };
  return { status: "ok", reason: "" };
}

function rankScoreFromPlayer(player) {
  if (!player) return null;
  if (Number.isFinite(player.soloScore)) return player.soloScore;
  if (Number.isFinite(player.flexScore)) return player.flexScore;
  return null;
}

function preferredRank(player) {
  if (!player) return null;
  if (player.solo && player.solo !== "—" && player.solo !== "Hidden" && player.solo !== "Unranked") {
    return {
      queue: "Solo/Duo",
      text: player.solo,
      tier: String(player.soloTier || "").toLowerCase(),
      wins: player.soloWins,
      losses: player.soloLosses,
      score: Number.isFinite(player.soloScore) ? player.soloScore : null,
    };
  }
  if (player.flex && player.flex !== "—" && player.flex !== "Hidden" && player.flex !== "Unranked") {
    return {
      queue: "Flex",
      text: player.flex,
      tier: String(player.flexTier || "").toLowerCase(),
      wins: player.flexWins,
      losses: player.flexLosses,
      score: Number.isFinite(player.flexScore) ? player.flexScore : null,
    };
  }
  return null;
}

function rankProof(rank) {
  if (!rank) return "";
  const games = (Number(rank.wins) || 0) + (Number(rank.losses) || 0);
  const wr = games ? ` · ${formatPct(rank.wins, games)} WR (${rank.wins}–${rank.losses})` : "";
  return `${rank.text}${wr}`;
}

function lobbyAverageScore(players) {
  const scores = (players || []).map(rankScoreFromPlayer).filter((value) => Number.isFinite(value));
  if (scores.length < 3) return null;
  return scores.reduce((sum, value) => sum + value, 0) / scores.length;
}

function randomChampionMode(mode) {
  const value = String(mode || "").toLowerCase();
  return (
    value === "aram" ||
    value === "kiwi" ||
    value === "mayhem" ||
    value === "custom-aram" ||
    value === "custom-mayhem" ||
    value.includes("aram")
  );
}

function scoutPlayer(player, history, options = {}) {
  const availability = scoutAvailability(player);
  const champName = pickedChampion(player) ? player.championName : "";
  if (availability.status !== "ok") {
    return {
      status: availability.status,
      reason: availability.reason,
      form: null,
      tags: [],
      historyGames: 0,
    };
  }
  const source = history && typeof history === "object" ? history : {};
  if (!history) {
    if (options.pending) {
      return {
        status: "pending",
        reason: "Loading recent games",
        form: null,
        tags: rankTags(player, options),
        historyGames: 0,
      };
    }
    return {
      status: "unavailable",
      reason: player && player.puuid ? "History unavailable" : "History unavailable · waiting for player ID",
      form: null,
      tags: rankTags(player, options),
      historyGames: 0,
    };
  }
  if (source.status === "unavailable" || source.status === "error") {
    return {
      status: "unavailable",
      reason: source.reason || "History unavailable",
      form: null,
      tags: rankTags(player, options),
      historyGames: 0,
    };
  }
  const matches = Array.isArray(source.matches) ? source.matches : Array.isArray(history) ? history : [];
  const counted = countedMatches(matches).slice(0, HISTORY_LIMIT);
  const form = formSummary(counted, 10);
  const tags = [];
  const streak = currentStreak(counted);

  if (streak.side === "L" && streak.count >= MIN_STREAK) {
    tags.push(tag("loss-streak", "threat", `${streak.count}L streak`, `${streak.count}L streak`));
  }
  if (form.games >= MIN_FORM_GAMES && pct(form.wins, form.games) <= COLD_WR) {
    tags.push(
      tag(
        "cold-form",
        "threat",
        `${recordText(form.wins, form.losses)} last ${form.games}`,
        `${recordText(form.wins, form.losses)} last ${form.games} · ${formatPct(form.wins, form.games)} WR`,
      ),
    );
  }
  if (form.deathSamples >= MIN_FORM_GAMES && form.deathAvg != null && form.deathAvg >= HEAVY_DEATHS) {
    tags.push(
      tag(
        "heavy-deaths",
        "threat",
        `${form.deathAvg.toFixed(1)} deaths/game`,
        `${form.deathAvg.toFixed(1)} deaths/game last ${form.deathSamples}`,
      ),
    );
  }

  if (champName && counted.length >= MIN_OFF_CHAMP_POOL && !randomChampionMode(options.gameMode || options.gameModeRaw)) {
    const onChamp = championStats(counted, player);
    if (onChamp.games === 0) {
      tags.push(
        tag(
          "off-champ",
          "warn",
          `No recent games on ${champName}`,
          `No recent games on ${champName} in the last ${counted.length}`,
        ),
      );
    }
  }
  if (champName) {
    const onChamp = championStats(counted, player);
    if (onChamp.games >= MIN_CHAMP_GAMES_WEAK && onChamp.winRate != null && onChamp.winRate <= WEAK_CHAMP_WR) {
      tags.push(
        tag(
          "weak-champ",
          "warn",
          `${recordText(onChamp.wins, onChamp.losses)} on ${champName}`,
          `${recordText(onChamp.wins, onChamp.losses)} on ${champName} · ${formatPct(onChamp.wins, onChamp.games)} WR`,
        ),
      );
    }
    const specialistWr = onChamp.games >= MIN_CHAMP_GAMES_SPECIALIST && onChamp.winRate != null && onChamp.winRate >= SPECIALIST_WR;
    const specialistKda =
      onChamp.games >= MIN_CHAMP_GAMES_SPECIALIST &&
      onChamp.kda != null &&
      onChamp.kda >= SPECIALIST_KDA &&
      onChamp.pickShare >= SPECIALIST_PICK_SHARE &&
      onChamp.winRate != null &&
      onChamp.winRate >= 0.55;
    if (specialistWr || specialistKda) {
      const kdaText = onChamp.kda != null ? ` · ${formatKda(onChamp.kda)} KDA` : "";
      tags.push(
        tag(
          "specialist",
          "good",
          `${formatPct(onChamp.wins, onChamp.games)} on ${champName} (${onChamp.wins}–${onChamp.losses})`,
          `${formatPct(onChamp.wins, onChamp.games)} WR · ${recordText(onChamp.wins, onChamp.losses)}${kdaText} on ${champName}`,
        ),
      );
    }
  }

  if (streak.side === "W" && streak.count >= MIN_STREAK) {
    tags.push(tag("win-streak", "good", `${streak.count}W heater`, `${streak.count}W streak`));
  }
  if (form.games >= MIN_FORM_GAMES && pct(form.wins, form.games) >= HOT_WR) {
    tags.push(
      tag(
        "hot-form",
        "good",
        `${recordText(form.wins, form.losses)} last ${form.games}`,
        `${recordText(form.wins, form.losses)} last ${form.games} · ${formatPct(form.wins, form.games)} WR`,
      ),
    );
  }

  tags.push(...rankTags(player, options));

  if (!counted.length) {
    return {
      status: source.status === "empty" || matches.length === 0 ? "empty" : "ok",
      reason: counted.length ? "" : matches.length ? "Only remakes in recent history" : "No recent games",
      form: form.games ? form : null,
      tags,
      historyGames: counted.length,
    };
  }

  return {
    status: "ok",
    reason: "",
    form,
    tags,
    historyGames: counted.length,
    source: source.source || "lcu",
  };
}

function rankTags(player, options = {}) {
  const rank = preferredRank(player);
  if (!rank) return [];
  const highElo = HIGH_ELO_TIERS.has(rank.tier);
  const average = options.lobbyAverageScore;
  const aboveLobby = Number.isFinite(rank.score) && Number.isFinite(average) && rank.score >= average + RANK_GAP;
  if (!highElo && !aboveLobby) return [];
  const proof = rankProof(rank);
  const label = highElo ? rank.text : `${rank.text} · above lobby`;
  return [tag("high-rank", "rank", label, proof)];
}

function playerLabel(player) {
  if (!player) return "Unknown player";
  if (player.hidden) return "Hidden player";
  if (player.anonymous) return "Anonymous teammate";
  return player.riotId || player.championName || "Unknown player";
}

function lobbySummary(players, roster) {
  const rows = Array.isArray(players) ? players : [];
  const you = rows.find((player) => player.you);
  const yourSide = you ? you.team : roster && roster.champSelect ? "blue" : "";
  const flags = [];
  for (const player of rows) {
    const scout = player.scout || {};
    for (const item of scout.tags || []) {
      const teammate = yourSide && player.team === yourSide;
      const enemy = yourSide && player.team !== yourSide;
      const threat = item.tone === "threat" || item.id === "off-champ" || item.id === "weak-champ";
      const positive = item.tone === "good" || item.id === "high-rank";
      if (teammate && threat) {
        flags.push({
          side: "ally",
          tone: item.tone,
          text: `${playerLabel(player)} · ${item.proof}`,
        });
      } else if (enemy && (positive || item.id === "specialist" || item.id === "win-streak" || item.id === "hot-form" || item.id === "high-rank")) {
        flags.push({
          side: "enemy",
          tone: item.tone,
          text: `${playerLabel(player)} · ${item.proof}`,
        });
      } else if (!yourSide && (threat || positive)) {
        flags.push({
          side: player.team || "",
          tone: item.tone,
          text: `${playerLabel(player)} · ${item.proof}`,
        });
      }
    }
  }
  const unique = [];
  const seen = new Set();
  for (const flag of flags) {
    if (seen.has(flag.text)) continue;
    seen.add(flag.text);
    unique.push(flag);
  }
  unique.sort((a, b) => {
    const rank = (flag) => (flag.side === "ally" ? 0 : flag.side === "enemy" ? 1 : 2);
    return rank(a) - rank(b);
  });
  return {
    flags: unique.slice(0, 8),
    notable: unique.length > 0,
    emptyText: "No major threats detected",
  };
}

function attachLobbyScout(roster, historiesByPuuid = {}, options = {}) {
  if (!roster || roster.waiting) return roster;
  const players = [...(roster.blue || []), ...(roster.red || [])];
  const average = lobbyAverageScore(players);
  const pendingIds = options.pendingPuuids instanceof Set ? options.pendingPuuids : new Set(options.pendingPuuids || []);
  const resolvingIds = Boolean(options.resolvingIds);
  const gameMode = options.gameMode || roster.gameModeRaw || roster.gameMode || "";
  for (const player of players) {
    const history = player.puuid ? historiesByPuuid[player.puuid] : null;
    const pending = Boolean(
      (player.puuid && pendingIds.has(player.puuid)) ||
        (!player.puuid && resolvingIds && !player.hidden && !player.anonymous),
    );
    player.scout = scoutPlayer(player, history, {
      lobbyAverageScore: average,
      pending: pending && !history,
      gameMode,
      gameModeRaw: roster.gameModeRaw,
    });
  }
  roster.scout = lobbySummary(players, roster);
  roster.scoutAverage = average;
  return roster;
}

module.exports = {
  MIN_STREAK,
  MIN_FORM_GAMES,
  MIN_OFF_CHAMP_POOL,
  MIN_CHAMP_GAMES_WEAK,
  MIN_CHAMP_GAMES_SPECIALIST,
  currentStreak,
  formSummary,
  championStats,
  scoutAvailability,
  scoutPlayer,
  lobbyAverageScore,
  lobbySummary,
  attachLobbyScout,
  rankScoreFromPlayer,
  randomChampionMode,
};
