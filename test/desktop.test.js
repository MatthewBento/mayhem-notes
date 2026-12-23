"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { shortRegion, regionFromLocale, regionBadge } = require("../src/shared/region");
const { parseLockfile, parseClientArgs, lockfileCandidates, lcuAuthHeader } = require("../src/shared/lockfile");
const { profileUrls, isHiddenPlayer, displayRiotId, allowedExternalUrl } = require("../src/shared/profiles");
const { formatRank, parseRankedStats } = require("../src/shared/ranks");
const { interpretRoster, formatGameTime, gameModeLabel } = require("../src/shared/roster");
const {
  readFunBuilds,
  indexFunBuilds,
  indexItems,
  championMeta,
  searchChampions,
  searchAugments,
  buildsForChampion,
  buildsForAugment,
  trapsForChampion,
  ratingRank,
} = require("../src/shared/funBuilds");
const { indexData } = require("../src/shared/catalog");
const {
  bootDesktopPayload,
  liveDesktopPayload,
  createUiState,
  applyDesktopPayload,
} = require("../src/shared/desktopState");

const root = path.join(__dirname, "..");

test("maps platform and region codes to short profile regions", () => {
  assert.equal(shortRegion("na1"), "na");
  assert.equal(shortRegion("NA"), "na");
  assert.equal(shortRegion("euw1"), "euw");
  assert.equal(shortRegion("eun1"), "eune");
  assert.equal(shortRegion("kr"), "kr");
  assert.equal(shortRegion("oc1"), "oce");
  assert.equal(shortRegion("jp1"), "jp");
  assert.equal(shortRegion("br1"), "br");
  assert.equal(shortRegion("la1"), "lan");
  assert.equal(shortRegion("la2"), "las");
  assert.equal(shortRegion("tr1"), "tr");
  assert.equal(shortRegion("ru"), "ru");
  assert.equal(shortRegion("ph2"), "ph");
  assert.equal(shortRegion("sg2"), "sg");
  assert.equal(shortRegion("th2"), "th");
  assert.equal(shortRegion("tw2"), "tw");
  assert.equal(shortRegion("vn2"), "vn");
  assert.equal(regionFromLocale({ webRegion: "na", region: "NA" }), "na");
  assert.equal(regionFromLocale({ region: "EUW1" }), "euw");
  assert.equal(regionBadge("oc1"), "OCE");
});

test("parses a League client lockfile and process args", () => {
  const parsed = parseLockfile("LeagueClient:1234:52123:s3cret:https");
  assert.equal(parsed.port, 52123);
  assert.equal(parsed.password, "s3cret");
  assert.equal(parsed.protocol, "https");
  assert.equal(parseLockfile("bad"), null);
  const args = parseClientArgs(
    'LeagueClientUx.exe --install-directory="C:\\Riot Games\\League of Legends" --app-port=54321 --remoting-auth-token=abc123 --app-pid=99',
  );
  assert.equal(args.port, 54321);
  assert.equal(args.password, "abc123");
  assert.match(args.installDirectory, /League of Legends/);
  assert.ok(lockfileCandidates().some((file) => file.includes("League of Legends")));
  assert.equal(lcuAuthHeader("s3cret"), `Basic ${Buffer.from("riot:s3cret").toString("base64")}`);
});

test("builds OP.GG, U.GG and League of Graphs profile URLs", () => {
  const urls = profileUrls("na", "Bento Shot", "NA1");
  assert.equal(urls.opgg, "https://op.gg/lol/summoners/na/Bento%20Shot-NA1");
  assert.equal(urls.ugg, "https://u.gg/lol/profile/na/Bento%20Shot-NA1/overview");
  assert.equal(urls.log, "https://www.leagueofgraphs.com/summoner/na/Bento%20Shot-NA1");
  assert.equal(profileUrls("na", "", "NA1").opgg, "");
  assert.equal(allowedExternalUrl(urls.opgg), true);
  assert.equal(allowedExternalUrl("https://evil.example/steal"), false);
});

test("hides Streamer Mode players and disables profile links", () => {
  assert.equal(isHiddenPlayer({ riotIdGameName: "", riotIdTagLine: "", summonerName: "", puuid: "" }), true);
  assert.equal(isHiddenPlayer({ riotId: "Unknown", summonerName: "Unknown" }), true);
  assert.equal(isHiddenPlayer({ riotIdGameName: "BentoShot", riotIdTagLine: "NA1", puuid: "abc" }), false);
  assert.equal(displayRiotId({ riotIdGameName: "BentoShot", riotIdTagLine: "NA1" }), "BentoShot#NA1");

  const fixture = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-live.json"), "utf8"));
  const champions = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/champions.json"), "utf8"));
  const roster = interpretRoster(fixture, {
    region: "na1",
    patch: "26.24",
    ranksByPuuid: fixture.ranks,
    catalog: { champions: champions.rows },
    lcuReady: true,
  });
  assert.equal(roster.inGame, true);
  assert.equal(roster.gameMode, "ARAM Mayhem");
  assert.equal(roster.timer, "07:42");
  assert.equal(roster.regionBadge, "NA");
  assert.equal(roster.blue.length, 5);
  assert.equal(roster.red.length, 5);
  const you = roster.blue.find((player) => player.you);
  assert.equal(you.riotId, "BentoShot#NA1");
  assert.equal(you.championId, "Singed");
  const hidden = roster.red.find((player) => player.championName === "Miss Fortune");
  assert.equal(hidden.hidden, true);
  assert.equal(hidden.solo, "Hidden");
  assert.equal(hidden.flex, "Hidden");
  assert.equal(hidden.linksEnabled, false);
  assert.equal(hidden.links.opgg, "");
  const jarvan = roster.blue.find((player) => player.championName === "Jarvan IV");
  assert.equal(jarvan.championId, "JarvanIV");
  assert.equal(formatGameTime(462), "07:42");
  assert.equal(gameModeLabel("KIWI"), "ARAM Mayhem");
});

test("formats ranked solo and flex queues", () => {
  assert.equal(formatRank({ tier: "GOLD", division: "II", leaguePoints: 38 }), "Gold II 38 LP");
  assert.equal(formatRank({ tier: "NONE" }), "Unranked");
  assert.equal(formatRank({ tier: "MASTER", leaguePoints: 120 }), "Master 120 LP");
  const parsed = parseRankedStats({
    queueMap: {
      RANKED_SOLO_5x5: { tier: "EMERALD", division: "IV", leaguePoints: 55 },
      RANKED_FLEX_SR: { tier: "GOLD", rank: "III", leaguePoints: 20 },
    },
  });
  assert.equal(parsed.solo, "Emerald IV 55 LP");
  assert.equal(parsed.flex, "Gold III 20 LP");
});

test("loads, searches and groups the bundled fun builds", () => {
  const data = readFunBuilds();
  assert.equal(data.builds.length, 403);
  assert.equal(data.traps.length, 27);
  assert.equal(Object.keys(data.byAugment).length, 112);

  const augments = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/augments.json"), "utf8"));
  const descriptions = JSON.parse(fs.readFileSync(path.join(root, "bundled/descriptions.json"), "utf8"));
  const items = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/items.json"), "utf8"));
  const champions = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/champions.json"), "utf8"));
  const catalog = indexData(augments, descriptions);
  const index = indexFunBuilds(data, {
    catalogById: catalog.byId,
    catalogList: catalog.list,
    itemsByName: indexItems(items),
    champions: championMeta(champions),
  });

  const realChampions = index.champions.filter((champ) => champ.championId);
  assert.equal(realChampions.length, 142);
  assert.equal(index.augments.length, 112);

  const singed = buildsForChampion(index, "Singed");
  assert.equal(singed.length, 4);
  assert.ok(singed.every((build) => build.champion === "Singed"));
  assert.ok(singed.some((build) => build.title === "On-Hit Poison Singed"));
  assert.ok(singed[0].whyItWorks);
  assert.ok(singed[0].sourceUrl.startsWith("https://"));

  const mystic = buildsForAugment(index, "Mystic Punch");
  assert.equal(mystic.length, 23);
  assert.equal(new Set(mystic.map((build) => build.champion)).size, 19);

  const searchSinged = searchChampions(index, "singed");
  assert.ok(searchSinged.some((champ) => champ.name === "Singed"));
  const searchItem = searchChampions(index, "Ethereal Weapon");
  assert.ok(searchItem.some((champ) => champ.name === "Singed"));
  const searchAugment = searchAugments(index, "mystic punch");
  assert.ok(searchAugment.some((augment) => augment.name === "Mystic Punch"));
  const searchItemAugment = searchAugments(index, "Blade of The Ruined King");
  assert.ok(searchItemAugment.length > 0);

  const ambessaTraps = trapsForChampion(index, "Ambessa");
  assert.ok(ambessaTraps.length >= 1);
  assert.ok(ambessaTraps.every((trap) => trap.isTrap));

  const titles = new Set(data.builds.map((build) => build.title));
  for (const build of index.builds) {
    assert.ok(titles.has(build.title));
  }
});

test("Fun Builds keep real arammayhem.com ratings and list top-rated combos first", () => {
  const data = readFunBuilds();
  const augments = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/augments.json"), "utf8"));
  const descriptions = JSON.parse(fs.readFileSync(path.join(root, "bundled/descriptions.json"), "utf8"));
  const items = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/items.json"), "utf8"));
  const champions = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/champions.json"), "utf8"));
  const catalog = indexData(augments, descriptions);
  const index = indexFunBuilds(data, {
    catalogById: catalog.byId,
    catalogList: catalog.list,
    itemsByName: indexItems(items),
    champions: championMeta(champions),
  });

  const sourced = data.builds.filter((build) =>
    (build.sources || []).some((source) => source.site === "arammayhem.com"),
  );
  assert.equal(sourced.length, 388);
  for (const build of sourced) {
    const source = (build.sources || []).find((row) => row.site === "arammayhem.com");
    assert.match(source.url, /^https:\/\/arammayhem\.com\/combo\//);
    assert.ok(["S+", "S", "A", "B", "C"].includes(build.sourceRating), build.id);
    assert.match(source.title, new RegExp(`\\(${build.sourceRating.replace("+", "\\+")} on arammayhem\\.com\\)`));
  }

  const singed = buildsForChampion(index, "Singed");
  assert.deepEqual(
    singed.map((build) => build.id),
    [
      "singed-ethereal-weapon-812",
      "singed-infernal-conduit",
      "singed-shrink-engine-1038",
      "singed-slap-around-1031",
    ],
  );
  assert.ok(singed.every((build) => build.sourceRating === "S"));
  assert.ok(singed.every((build) => String(build.sourceUrl).startsWith("https://arammayhem.com/combo/")));
  assert.equal(singed[0].items[0].gameItemId, "3153");
  assert.ok(singed[0].augments[0].icon);

  for (const champ of index.champions) {
    const ranks = (champ.buildIds || []).map((id) => ratingRank(index.byId[id] && index.byId[id].sourceRating));
    assert.deepEqual(ranks, ranks.slice().sort((a, b) => a - b), champ.name);
  }
});

test("periodic roster updates do not reset tab, build mode, or selection", () => {
  const boot = bootDesktopPayload({
    tab: "live",
    patch: "26.24",
    roster: { inGame: true, timer: "07:42" },
    funIndex: {
      patch: "26.24",
      champions: [{ name: "Singed" }],
      trapOnlyChampions: [],
      augments: [{ name: "Mystic Punch" }],
      byId: {},
      trapsByChampion: {},
    },
    selectedChampion: "Singed",
    selectedAugment: "Mystic Punch",
    buildMode: "champion",
  });
  let ui = applyDesktopPayload(createUiState(), boot);
  assert.equal(ui.tab, "live");
  assert.equal(ui.buildMode, "champion");
  assert.equal(ui.selectedChampion, "Singed");
  assert.equal(ui.selectedAugment, "Mystic Punch");
  assert.ok(ui.funBuilds);

  ui.tab = "builds";
  ui.buildMode = "augment";
  ui.selectedChampion = "Jinx";
  ui.selectedAugment = "Infernal Soul";

  const live = liveDesktopPayload({
    patch: "26.24",
    roster: { inGame: true, timer: "07:45" },
  });
  assert.equal(live.tab, undefined);
  assert.equal(live.funBuilds, undefined);
  assert.equal(live.selectedChampion, undefined);
  assert.equal(live.selectedAugment, undefined);
  assert.equal(live.buildMode, undefined);

  ui = applyDesktopPayload(ui, live);
  assert.equal(ui.tab, "builds");
  assert.equal(ui.buildMode, "augment");
  assert.equal(ui.selectedChampion, "Jinx");
  assert.equal(ui.selectedAugment, "Infernal Soul");
  assert.equal(ui.roster.timer, "07:45");
  assert.equal(ui.rosterChanged, true);

  const staleFullPayload = {
    tab: "live",
    patch: "26.24",
    roster: { inGame: true, timer: "07:45" },
    funBuilds: boot.funBuilds,
    selectedChampion: "Singed",
    selectedAugment: "Mystic Punch",
    buildMode: "champion",
  };
  ui = applyDesktopPayload(ui, staleFullPayload);
  assert.equal(ui.tab, "builds");
  assert.equal(ui.buildMode, "augment");
  assert.equal(ui.selectedChampion, "Jinx");
  assert.equal(ui.selectedAugment, "Infernal Soul");
  assert.equal(ui.rosterChanged, false);
  assert.equal(ui.buildsChanged, false);

  ui = applyDesktopPayload(ui, bootDesktopPayload({
    tab: "history",
    patch: "26.24",
    roster: { inGame: true, timer: "07:48" },
    funIndex: boot.funBuilds,
    selectedChampion: "Singed",
    selectedAugment: "Mystic Punch",
    buildMode: "champion",
    forceTab: true,
  }));
  assert.equal(ui.tab, "history");
  assert.equal(ui.buildMode, "augment");
  assert.equal(ui.selectedChampion, "Jinx");
  assert.equal(ui.selectedAugment, "Infernal Soul");

  let early = applyDesktopPayload(createUiState(), liveDesktopPayload({
    patch: "26.24",
    roster: { inGame: false, waiting: true },
  }));
  assert.equal(early.booted, false);
  assert.equal(early.funBuilds, null);
  early = applyDesktopPayload(early, boot);
  assert.equal(early.booted, true);
  assert.equal(early.tab, "live");
  assert.ok(early.funBuilds);
});

test("periodic live updates keep the Players/Build toggle the user chose", () => {
  const boot = bootDesktopPayload({
    tab: "live",
    patch: "26.24",
    roster: { inGame: true, timer: "07:42" },
    liveView: "guide",
  });
  let ui = applyDesktopPayload(createUiState(), boot);
  assert.equal(ui.liveView, "guide");

  ui.liveView = "players";
  ui = applyDesktopPayload(ui, liveDesktopPayload({
    patch: "26.24",
    roster: { inGame: true, timer: "07:45" },
  }));
  assert.equal(ui.liveView, "players");
  assert.equal(ui.roster.timer, "07:45");

  ui = applyDesktopPayload(ui, liveDesktopPayload({
    patch: "26.24",
    roster: { inGame: true, timer: "07:48" },
  }));
  assert.equal(ui.liveView, "players");
  assert.equal(ui.roster.timer, "07:48");
});
