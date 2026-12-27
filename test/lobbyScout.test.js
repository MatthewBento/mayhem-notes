"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { parseLcuMatchHistory, parseNormalizedHistory, countedMatches, durationSeconds } = require("../src/shared/matchHistory");
const {
  scoutPlayer,
  attachLobbyScout,
  currentStreak,
  formSummary,
  championStats,
} = require("../src/shared/lobbyScout");
const { isAnonymousChampSelectName, isAnonymousChampSelectPlayer } = require("../src/shared/profiles");
const { interpretChampSelectRoster, interpretRoster } = require("../src/shared/roster");
const { rankScore, rankScoreFromLabel, parseRankedStats } = require("../src/shared/ranks");
const { createLobbyHistory } = require("../src/main/lobbyHistory");

const root = path.join(__dirname, "..");

function match(win, extras = {}) {
  return {
    win,
    championName: extras.championName || "Ahri",
    championId: extras.championId || extras.championName || "Ahri",
    kills: extras.kills ?? 5,
    deaths: extras.deaths ?? 3,
    assists: extras.assists ?? 6,
    duration: extras.duration ?? 1500,
    remake: extras.remake,
    gameCreation: extras.gameCreation || 0,
  };
}

function history(rows) {
  return { status: "ok", matches: parseNormalizedHistory(rows) };
}

function player(extras = {}) {
  return {
    championName: extras.championName || "Ahri",
    championId: extras.championId || extras.championName || "Ahri",
    riotId: extras.riotId || "BentoShot#NA1",
    hidden: Boolean(extras.hidden),
    anonymous: Boolean(extras.anonymous),
    solo: extras.solo || "Gold II 38 LP",
    soloTier: extras.soloTier || "gold",
    soloWins: extras.soloWins,
    soloLosses: extras.soloLosses,
    soloScore: extras.soloScore,
    team: extras.team || "blue",
    you: Boolean(extras.you),
    puuid: extras.puuid || "p1",
  };
}

test("parses LCU match history for one PUUID and marks remakes", () => {
  const payload = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history.json"), "utf8"));
  const matches = parseLcuMatchHistory(payload, {
    puuid: "player-ahri",
    champByNumeric: {
      103: { championId: "Ahri", name: "Ahri" },
      64: { championId: "LeeSin", name: "Lee Sin" },
    },
  });
  assert.equal(matches.length, 4);
  assert.equal(matches[0].championName, "Ahri");
  assert.equal(matches[0].win, true);
  assert.equal(matches[0].kills, 8);
  assert.equal(matches[1].remake, true);
  assert.equal(matches[2].win, true);
  assert.equal(matches[3].championName, "Lee Sin");
  assert.equal(matches[3].duration, 1400);
  assert.equal(countedMatches(matches).length, 3);
  assert.equal(durationSeconds(180), 180);
});

test("does not guess a participant when the PUUID is missing from a full lobby history", () => {
  const payload = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history.json"), "utf8"));
  const matches = parseLcuMatchHistory(payload, { puuid: "missing-player" });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].championNumericId, 64);
});

test("excludes remakes under 5 minutes from streaks and win rate", () => {
  const rows = parseNormalizedHistory([
    match(false, { duration: 180, remake: true, gameCreation: 5 }),
    match(false, { gameCreation: 4 }),
    match(false, { gameCreation: 3 }),
    match(false, { gameCreation: 2 }),
    match(true, { gameCreation: 1 }),
  ]);
  const streak = currentStreak(rows);
  assert.equal(streak.side, "L");
  assert.equal(streak.count, 3);
  const form = formSummary(rows, 10);
  assert.equal(form.games, 4);
  assert.equal(form.wins, 1);
  assert.equal(form.losses, 3);
});

test("flags a 4-loss streak and a cold recent stretch with exact proof", () => {
  const scout = scoutPlayer(
    player({ championName: "Jinx" }),
    history([
      match(false, { championName: "Jinx", deaths: 9 }),
      match(false, { championName: "Jinx", deaths: 8 }),
      match(false, { championName: "Jinx", deaths: 10 }),
      match(false, { championName: "Jinx", deaths: 7 }),
      match(true, { championName: "Jinx", deaths: 4 }),
      match(false, { championName: "Caitlyn", deaths: 8 }),
      match(false, { championName: "Jinx", deaths: 9 }),
      match(true, { championName: "Jinx", deaths: 3 }),
      match(false, { championName: "Jinx", deaths: 8 }),
      match(false, { championName: "Jinx", deaths: 9 }),
    ]),
  );
  const labels = scout.tags.map((row) => row.label);
  assert.ok(labels.includes("4-game loss streak"));
  assert.ok(scout.tags.some((row) => row.proof.includes("2W–8L last 10")));
  assert.ok(scout.tags.some((row) => row.id === "heavy-deaths"));
});

test("does not flag a cold win rate without at least 6 counted games", () => {
  const scout = scoutPlayer(
    player(),
    history([match(false), match(false), match(true), match(false), match(false)]),
  );
  assert.equal(scout.tags.some((row) => row.id === "cold-form"), false);
  assert.equal(scout.form.games, 5);
});

test("flags an off-champion pick only after 10 recent games", () => {
  const pool = Array.from({ length: 9 }, (_, index) => match(index % 2 === 0, { championName: "Nautilus", gameCreation: 20 - index }));
  const short = scoutPlayer(player({ championName: "Yasuo", championId: "Yasuo" }), history(pool));
  assert.equal(short.tags.some((row) => row.id === "off-champ"), false);

  const long = scoutPlayer(
    player({ championName: "Yasuo", championId: "Yasuo" }),
    history([...pool, match(true, { championName: "Leona", gameCreation: 1 })]),
  );
  assert.ok(long.tags.some((row) => row.proof === "No recent games on Yasuo in the last 10"));
  assert.doesNotMatch(long.tags.map((row) => row.label + row.proof).join(" "), /0\/10/);
  const aram = scoutPlayer(
    player({ championName: "Yasuo", championId: "Yasuo" }),
    history([...pool, match(true, { championName: "Leona", gameCreation: 1 })]),
    { gameMode: "KIWI" },
  );
  assert.equal(aram.tags.some((row) => row.id === "off-champ"), false);
});

test("flags a weak champion record at or below 33% over 3 or more games", () => {
  const scout = scoutPlayer(
    player({ championName: "Lee Sin", championId: "LeeSin" }),
    history([
      match(true, { championName: "Lee Sin", championId: "LeeSin" }),
      match(false, { championName: "Lee Sin", championId: "LeeSin" }),
      match(false, { championName: "Lee Sin", championId: "LeeSin" }),
      match(false, { championName: "Lee Sin", championId: "LeeSin" }),
      match(false, { championName: "Lee Sin", championId: "LeeSin" }),
      match(true, { championName: "Vi" }),
    ]),
  );
  assert.ok(scout.tags.some((row) => row.proof.includes("1W–4L on Lee Sin")));
});

test("flags a 5-win heater and a hot recent stretch", () => {
  const scout = scoutPlayer(
    player({ championName: "Brand" }),
    history([
      match(true, { championName: "Brand" }),
      match(true, { championName: "Brand" }),
      match(true, { championName: "Lux" }),
      match(true, { championName: "Brand" }),
      match(true, { championName: "Brand" }),
      match(false, { championName: "Brand" }),
      match(true, { championName: "Brand" }),
      match(true, { championName: "Brand" }),
      match(false, { championName: "Brand" }),
      match(true, { championName: "Brand" }),
    ]),
  );
  assert.ok(scout.tags.some((row) => row.proof === "5W streak"));
  assert.ok(scout.tags.some((row) => row.proof.includes("8W–2L last 10")));
});

test("flags a champion specialist with win rate, record, and KDA proof", () => {
  const rows = [
    match(true, { championName: "Ahri", kills: 8, deaths: 2, assists: 9 }),
    match(true, { championName: "Ahri", kills: 7, deaths: 2, assists: 10 }),
    match(true, { championName: "Ahri", kills: 9, deaths: 1, assists: 8 }),
    match(true, { championName: "Ahri", kills: 6, deaths: 2, assists: 11 }),
    match(false, { championName: "Ahri", kills: 3, deaths: 4, assists: 5 }),
    match(true, { championName: "Ahri", kills: 10, deaths: 2, assists: 7 }),
    match(false, { championName: "Syndra", championId: "Syndra", kills: 2, deaths: 6, assists: 4 }),
    match(true, { championName: "Ahri", kills: 8, deaths: 3, assists: 6 }),
  ];
  const scout = scoutPlayer(player({ championName: "Ahri" }), history(rows));
  const specialist = scout.tags.find((row) => row.id === "specialist");
  assert.ok(specialist);
  assert.match(specialist.proof, /% WR/);
  assert.match(specialist.proof, /W–/);
  assert.match(specialist.proof, /KDA on Ahri/);
  const stats = championStats(parseNormalizedHistory(rows), player({ championName: "Ahri" }));
  assert.equal(stats.games, 7);
  assert.ok(stats.winRate >= 0.65);
});

test("does not flag a specialist under 4 games on the champion", () => {
  const scout = scoutPlayer(
    player({ championName: "Ahri" }),
    history([
      match(true, { championName: "Ahri" }),
      match(true, { championName: "Ahri" }),
      match(true, { championName: "Ahri" }),
      match(false, { championName: "Lux", championId: "Lux" }),
    ]),
  );
  assert.equal(scout.tags.some((row) => row.id === "specialist"), false);
});

test("flags Diamond+ rank with exact rank and ranked record", () => {
  const scout = scoutPlayer(
    player({
      solo: "Diamond IV 41 LP",
      soloTier: "diamond",
      soloWins: 62,
      soloLosses: 53,
      soloScore: rankScore({ tier: "DIAMOND", division: "IV", leaguePoints: 41 }),
    }),
    history([match(true), match(false), match(true), match(false), match(true), match(false)]),
  );
  const rank = scout.tags.find((row) => row.id === "high-rank");
  assert.ok(rank);
  assert.match(rank.proof, /Diamond IV 41 LP/);
  assert.match(rank.proof, /53\.9% WR \(62–53\)/);
});

test("marks Streamer Mode, anonymous champ select, and empty history without fake zeros", () => {
  const hidden = scoutPlayer(player({ hidden: true, riotId: "" }), history([match(true), match(true), match(true)]));
  assert.equal(hidden.status, "hidden");
  assert.equal(hidden.form, null);
  assert.deepEqual(hidden.tags, []);
  assert.match(hidden.reason, /Streamer Mode/);

  const anonymous = scoutPlayer(player({ anonymous: true, riotId: "Raptor" }), history([match(false), match(false), match(false)]));
  assert.equal(anonymous.status, "anonymous");
  assert.equal(anonymous.form, null);
  assert.match(anonymous.reason, /anonymous champ select/);

  const empty = scoutPlayer(player(), { status: "empty", matches: [] });
  assert.equal(empty.status, "empty");
  assert.equal(empty.form, null);
  assert.equal(empty.reason, "No recent games");
  assert.equal(empty.tags.some((row) => /0W/.test(row.label)), false);
});

test("detects Riot anonymous champ-select aliases", () => {
  assert.equal(isAnonymousChampSelectName("Raptor"), true);
  assert.equal(isAnonymousChampSelectName("Krug"), true);
  assert.equal(isAnonymousChampSelectName("Murk Wolf"), true);
  assert.equal(isAnonymousChampSelectName("Scuttle Crab"), true);
  assert.equal(isAnonymousChampSelectName("Gromp"), true);
  assert.equal(isAnonymousChampSelectPlayer({ gameName: "Raptor", puuid: "abc" }), true);
  assert.equal(isAnonymousChampSelectName("BentoShot"), false);
});

test("champ select roster hides anonymous teammates and still scouts visible names", () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-champ-select.json"), "utf8"));
  const roster = interpretChampSelectRoster(fixture.session, {
    region: "na",
    ranksByPuuid: fixture.ranks,
    champByNumeric: fixture.champByNumeric,
    gameModeLabel: fixture.gameModeLabel,
  });
  const gromp = roster.blue.find((row) => row.anonymous);
  assert.ok(gromp);
  assert.equal(gromp.riotId, "");
  assert.equal(gromp.solo, "Anonymous");
  assert.equal(gromp.linksEnabled, false);
  const histories = {};
  for (const [puuid, row] of Object.entries(fixture.histories)) {
    histories[puuid] = { status: "ok", matches: parseNormalizedHistory(row) };
  }
  attachLobbyScout(roster, histories);
  assert.equal(gromp.scout.status, "anonymous");
  assert.equal(gromp.scout.form, null);
  const ahri = roster.blue.find((row) => row.you);
  assert.equal(ahri.championName, "Ahri");
  assert.ok(ahri.scout.tags.some((row) => row.id === "specialist"));
  const yasuo = roster.blue.find((row) => row.championName === "Yasuo");
  assert.ok(yasuo.scout.tags.some((row) => row.id === "weak-champ" || row.id === "loss-streak" || row.id === "cold-form"));
  assert.equal(roster.red.length, 0);
  assert.equal(roster.scout.notable, true);
});

test("live sim fixture produces every requested callout type from real sample numbers", () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-live.json"), "utf8"));
  const scoutFile = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-scout.json"), "utf8"));
  const champions = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/champions.json"), "utf8"));
  const roster = interpretRoster(fixture, {
    region: "na",
    ranksByPuuid: fixture.ranks,
    catalog: { champions: champions.rows },
    lcuReady: true,
  });
  const histories = {};
  for (const [puuid, row] of Object.entries(scoutFile.histories)) {
    histories[puuid] = { status: "ok", matches: parseNormalizedHistory(row) };
  }
  attachLobbyScout(roster, histories, { gameMode: roster.gameModeRaw || "KIWI" });
  const ids = [...roster.blue, ...roster.red].flatMap((row) => (row.scout.tags || []).map((tag) => tag.id));
  assert.ok(ids.includes("loss-streak"));
  assert.equal(ids.includes("off-champ"), false);
  assert.ok(ids.includes("win-streak"));
  assert.ok(ids.includes("high-rank"));
  assert.ok(ids.includes("specialist"));
  const hidden = roster.red.find((row) => row.hidden);
  assert.equal(hidden.scout.status, "hidden");
  assert.equal(hidden.scout.form, null);
  const you = roster.blue.find((row) => row.you);
  assert.equal(you.scout.form.results.includes("L") || you.scout.form.results.includes("W"), true);
  assert.equal(you.scout.historyGames, 10);
});

test("rank helpers score divisions and parse ranked wins", () => {
  assert.equal(rankScore({ tier: "GOLD", division: "II", leaguePoints: 38 }), 3 * 400 + 200 + 38);
  assert.equal(rankScoreFromLabel("Diamond IV 41 LP", "diamond"), 6 * 400 + 41);
  const parsed = parseRankedStats({
    queueMap: {
      RANKED_SOLO_5x5: { tier: "EMERALD", division: "IV", leaguePoints: 55, wins: 40, losses: 35 },
    },
  });
  assert.equal(parsed.soloWins, 40);
  assert.equal(parsed.soloLosses, 35);
  assert.equal(parsed.soloScore, 5 * 400 + 55);
});

test("match history cache reuses a PUUID within the TTL and limits concurrency", async () => {
  let calls = 0;
  let active = 0;
  let maxActive = 0;
  const payload = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history.json"), "utf8"));
  const loader = createLobbyHistory({
    ttlMs: 60_000,
    concurrency: 2,
    readMatchHistory: async () => {
      calls += 1;
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      return payload;
    },
  });
  const players = [
    { puuid: "player-ahri" },
    { puuid: "player-ahri" },
    { puuid: "p2" },
    { puuid: "p3" },
    { puuid: "hidden", hidden: true },
  ];
  await loader.refresh({}, players, { 103: { championId: "Ahri", name: "Ahri" } });
  const firstCalls = calls;
  await loader.refresh({}, players, { 103: { championId: "Ahri", name: "Ahri" } });
  assert.equal(calls, firstCalls);
  assert.ok(maxActive <= 2);
  assert.equal(loader.snapshot()["player-ahri"].matches[0].championName, "Ahri");
});
