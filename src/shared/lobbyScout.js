"use strict";

const { countedMatches, champKey, HISTORY_LIMIT } = require("./matchHistory");
const { isAnonymousChampSelectName } = require("./profiles");
const { attachLastGameToPlayers } = require("./lastGameLobby");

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
  const complete = rows.filter(row=>[row.kills,row.deaths,row.assists].every(n=>Number.isFinite(n) && n>=0));
  const total = key=>complete.reduce((sum,row)=>sum+row[key],0);
  const kda = complete.length ? kdaValue(total("kills"),total("deaths"),total("assists")) : null;
  const deathAvg = deaths.length ? deaths.reduce((sum, value) => sum + value, 0) / deaths.length : null;
  return {
    games: rows.length,
    wins,
    losses,
    results: rows.map((row) => (row.win ? "W" : "L")),
    text: rows.length ? `${recordText(wins, losses)} last ${rows.length}` : "",
    shortText: rows.length ? recordText(wins, losses) : "",
    kda, kdaGames:complete.length,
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

function scoutMatchWindowContext(matches, options = {}) {
  const recent = countedMatches(matches).slice(0, HISTORY_LIMIT);
  const mayhem = /kiwi|mayhem/i.test(options.gameMode || options.gameModeRaw || "");
  const sameMode = recent.filter((row) => row.gameMode === "KIWI" || row.queueId === 2400);
  const useMayhem = mayhem && sameMode.length >= MIN_FORM_GAMES;
  return {
    window: useMayhem ? sameMode : recent,
    scope: useMayhem ? "Mayhem" : "All modes",
  };
}

function scoutMatchWindow(matches, options = {}) {
  return scoutMatchWindowContext(matches, options).window;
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
  const { window: counted, scope } = scoutMatchWindowContext(matches, options);
  const form = formSummary(counted, 10);
  form.scope = scope;
  const tags = [];
  const streak = currentStreak(counted);

  if (streak.side === "L" && streak.count >= MIN_STREAK) {
    tags.push(tag("loss-streak", "threat", `${streak.count}-game loss streak`, `${streak.count}L streak`));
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
  if (form.kdaGames >= MIN_FORM_GAMES) {
    const proof = formatKda(form.kda) + " KDA over " + form.kdaGames + " games";
    if (form.kda <= 1.25) tags.push(tag("low-kda","threat","Low KDA",proof));
    if (form.kda >= 4) tags.push(tag("high-kda","good","High KDA",proof));
  }
  // Deaths alone are weak evidence, particularly for engage tanks.
  if (form.deathSamples >= MIN_FORM_GAMES && form.deathAvg >= HEAVY_DEATHS &&
      form.kdaGames >= MIN_FORM_GAMES && form.kda < 2 && form.wins < form.losses) {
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
    tags.push(tag("win-streak", "good", `${streak.count}-game win streak`, `${streak.count}W streak`));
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
    champion: championStats(counted,player),
    confidence: form.games>=10?"10 games":form.games>=6?"Moderate sample":"Limited sample",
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

function assess(player, side) {
  const scout = player.scout || {};
  const tags = scout.tags || [];
  const get = id=>tags.find(t=>t.id===id);
  if (player.you || player.hidden || player.anonymous || !side) return null;
  const enemy = player.team !== side;
  const strong = get("high-kda") || get("hot-form");
  const weak = get("low-kda") || get("cold-form") || get("heavy-deaths");
  const positive = [
    [strong, enemy ? "Major threat" : "Carry potential"],
    [get("win-streak"), "Win streak"], [get("specialist"), "Specialist"],
    [get("high-rank"), "High rank"],
  ];
  const negative = [
    [weak, enemy ? "Struggling" : "At risk"],
    [get("loss-streak"), "Cold streak"], [get("weak-champ"), "Weak record"],
    [get("off-champ"), "Off champion"],
  ];
  const match = (enemy ? positive.concat(negative) : negative.concat(positive)).find(([t])=>t);
  if (!match) return null;
  const [item,label] = match;
  const danger = enemy === Boolean(positive.some(([t])=>t===item));
  const tone = item.id==="high-rank" ? "rank" : item.id==="specialist" ? "specialist" :
    danger ? (item.id.includes("streak") ? "warn" : "threat") : "good";
  const proof = [item,get("win-streak"),get("loss-streak")].filter((t,i,a)=>t && a.indexOf(t)===i)
    .map(t=>t.proof).join(" · ");
  return {side:enemy?"enemy":"ally",tone,label,proof,
    text:playerLabel(player)+" · "+proof};
}

function lobbySummary(players, roster) {
  const rows = Array.isArray(players) ? players : [];
  const yourSide = rows.find(p=>p.you)?.team || (roster?.champSelect ? "blue" : "");
  const flags = [];
  for (const player of rows) {
    const assessment = assess(player,yourSide);
    if (player.scout) player.scout.assessment = assessment;
    if (assessment) flags.push(assessment);
  }
  const others = rows.filter(p=>!p.you);
  const pending = others.some(p=>p.scout?.status==="pending");
  const missing = others.filter(p=>!p.scout?.form?.games).length;
  const status = pending ? "Checking recent games…" : !yourSide ? "Waiting for team assignments" :
    missing ? "History unavailable for " + missing + " players" :
    !others.length ? "Waiting for players" : "";
  return {flags, notable:flags.some(f=>f.tone!=="good"), status,
    emptyText:status || "No major threats detected"};
}

function attachBenchHistory(player, history, pending, scoutOptions = {}) {
  if (!player || !player.you) return;
  const availability = scoutAvailability(player);
  if (availability.status !== "ok") {
    player.benchHistory = {
      status: availability.status,
      reason: availability.reason,
      matches: [],
      matchWindow: [],
      pending: false,
    };
    return;
  }
  const source = history && typeof history === "object" ? history : null;
  if (!source && pending) {
    player.benchHistory = {
      status: "pending",
      reason: "Loading",
      matches: [],
      matchWindow: [],
      pending: true,
    };
    return;
  }
  if (!source) {
    player.benchHistory = {
      status: "unavailable",
      reason: player.puuid ? "History unavailable" : "History unavailable · waiting for player ID",
      matches: [],
      matchWindow: [],
      pending: false,
    };
    return;
  }
  if (source.status === "unavailable" || source.status === "error") {
    player.benchHistory = {
      status: "unavailable",
      reason: source.reason || "History unavailable",
      matches: [],
      matchWindow: [],
      pending: false,
    };
    return;
  }
  const matches = Array.isArray(source.matches) ? source.matches : Array.isArray(history) ? history : [];
  player.benchHistory = {
    status: source.status || "ok",
    reason: source.reason || "",
    matches,
    matchWindow: scoutMatchWindow(matches, scoutOptions),
    pending: false,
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
    attachBenchHistory(player, history, pending, { gameMode, gameModeRaw: roster.gameModeRaw });
  }
  roster.scout = lobbySummary(players, roster);
  const visible = players.filter(p => !p.hidden && !p.anonymous && p.puuid && p.scout.status === "ok");
  const games = visible.map(player => {
    player.scout.shared = [];
    const history = historiesByPuuid[player.puuid];
    const matches = Array.isArray(history) ? history : history?.matches || [];
    return new Map(matches.filter(m => m.gameId && m.teamId && !m.remake).map(m => [String(m.gameId), m]));
  });
  const duos = [];
  for (const [i, player] of visible.entries()) {
    for (let j = i + 1; j < visible.length; j++) {
      const other = visible[j];
      const teammates = player.team && player.team === other.team;
      if (!teammates && !player.you && !other.you) continue;
      const common = [...games[j].values()].filter(m => games[i].has(String(m.gameId)));
      if ((player.you || other.you) && common.length) {
        const peer = player.you ? other : player;
        const mine = player.you ? games[i] : games[j];
        const wins = common.filter(m => mine.get(String(m.gameId)).win === true).length;
        peer.scout.shared.push(`Met ${common.length}× · you won ${wins}`);
      }
      if (!teammates) continue;
      const together = common.filter(m => games[i].get(String(m.gameId)).teamId === m.teamId).length;
      if (together >= 3) {
        const label = (row) => row.championName || row.riotId || "Picking";
        duos.push({
          side: player.team,
          first: label(player),
          second: label(other),
          firstPuuid: player.puuid,
          secondPuuid: other.puuid,
          games: together,
        });
      }
    }
  }
  roster.scout.duos = duos.sort((a, b) => b.games - a.games);
  roster.scoutAverage = average;
  const local = players.find((player) => player && player.you);
  attachLastGameToPlayers(players, options.lastGameLookup, {
    localPuuid: (local && local.puuid) || options.localPuuid || "",
  });
  return roster;
}


function groupTeamDuos(players = [], duos = [], side = "") {
  const ids = players.map((player) => player && player.puuid);
  const pairs = new Map();
  for (const duo of duos || []) {
    if (!duo || (side && duo.side !== side) || !(duo.games >= 3) || !duo.firstPuuid || !duo.secondPuuid) continue;
    const a = ids.indexOf(duo.firstPuuid);
    const b = ids.indexOf(duo.secondPuuid);
    if (a < 0 || b < 0 || a === b) continue;
    const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
    if (!pairs.has(key) || pairs.get(key).games < duo.games) {
      pairs.set(key, duo);
    }
  }
  if (!pairs.size) return { groups: [], pairs: [] };

  const candidates = [];
  function extend(members, start, games) {
    if (members.length >= 2) candidates.push({ members, games });
    if (members.length === 5) return;
    for (let i = start; i < ids.length; i++) {
      const links = members.map((j) => pairs.get(`${j}-${i}`));
      if (links.every(Boolean)) {
        extend([...members, i], i + 1, games + links.reduce((sum, link) => sum + link.games, 0));
      }
    }
  }
  extend([], 0, 0);

  candidates.sort((a, b) => b.members.length - a.members.length || b.games - a.games);
  const overlaps = (a, b) => a.members.some((i) => b.members.includes(i));
  let best = [];
  let bestGames = 0;
  for (const group of candidates) {
    if (group.members.length < candidates[0].members.length) break;
    const partner = candidates.find((other) => !overlaps(group, other));
    const choice = partner ? [group, partner] : [group];
    const games = group.games + (partner ? partner.games : 0);
    if (choice.length > best.length || (choice.length === best.length && games > bestGames)) {
      best = choice;
      bestGames = games;
    }
  }

  const labels = { 2: "Duo", 3: "Trio", 4: "4-Stack", 5: "5-Stack" };
  const groups = best.map((group) => {
    const size = group.members.length;
    const pairGames = [];
    for (let x = 0; x < size; x++) {
      for (let y = x + 1; y < size; y++) {
        const p = pairs.get(`${group.members[x]}-${group.members[y]}`);
        if (p) pairGames.push(p.games);
      }
    }
    const minGames = pairGames.length ? Math.min(...pairGames) : group.games;
    const maxGames = pairGames.length ? Math.max(...pairGames) : group.games;
    return {
      members: group.members.map((idx) => players[idx]).filter(Boolean),
      memberIndices: group.members,
      size,
      label: labels[size] || `${size}-Stack`,
      games: size === 2 ? group.games : minGames,
      maxGames,
      ambiguous: candidates.some((other) => other !== group && other.members.length === size && overlaps(group, other)),
    };
  });

  return {
    groups,
    pairs: [...pairs.values()].sort((a, b) => b.games - a.games),
  };
}

module.exports = {
  MIN_STREAK,
  MIN_FORM_GAMES,
  MIN_OFF_CHAMP_POOL,
  MIN_CHAMP_GAMES_WEAK,
  MIN_CHAMP_GAMES_SPECIALIST,
  currentStreak,
  formSummary,
  scoutMatchWindow,
  scoutMatchWindowContext,
  championStats,
  scoutAvailability,
  scoutPlayer,
  lobbyAverageScore,
  lobbySummary,
  attachLobbyScout,
  groupTeamDuos,
  rankScoreFromPlayer,
  randomChampionMode,
};
