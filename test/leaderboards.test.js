"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  parseMayhemTierListFull,
  parseMayhemAugmentsPage,
  parseOpggMayhemFallback,
  parseOpggAramApi,
  mergeChampions,
  mergeAugments,
  aggregateBuildsAndItems,
  filterAndSortRows,
  formatRelativeTime,
} = require("../src/shared/leaderboards");
const { isFresh, TTL_MS } = require("../src/main/leaderboardsService");
const { groupTeamDuos } = require("../src/shared/lobbyScout");

test("parseMayhemTierListFull extracts champions, win rates, tiers, roles, and patch", () => {
  const html = `
    <div>Patch 26.24.</div>
    <a href="/build/tahmkench/" class="champion-card group" data-tags="tank,support" data-win-rate="55.21" data-hero-rank="1">
      <img src="https://cdn.example/tahmkench.jpg" alt="Tahm Kench" />
      <div class="champion-card-name">Tahm Kench</div>
      <span class="champion-tier-chip">S+</span>
      <span class="champion-role">Tank</span>
    </a>
    <a href="/build/ashe/" class="champion-card group" data-tags="marksman" data-win-rate="49.10" data-hero-rank="2">
      <img src="https://cdn.example/ashe.jpg" alt="Ashe" />
      <div class="champion-card-name">Ashe</div>
      <span class="champion-tier-chip">B</span>
      <span class="champion-role">Marksman</span>
    </a>
  `;
  const parsed = parseMayhemTierListFull(html);
  assert.equal(parsed.patch, "26.24");
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].name, "Tahm Kench");
  assert.equal(parsed.rows[0].winRate, 55.21);
  assert.equal(parsed.rows[0].tier, "S+");
  assert.equal(parsed.rows[0].role, "Tank");
  assert.equal(parsed.rows[1].tier, "B");
});

test("parseMayhemAugmentsPage extracts augments, rarity, tier, pick rate, and top champions", () => {
  const html = `
    <a href="/augments/weapon-of-destiny/" class="augment-rank-row" data-rarity="gold" data-availability="live" data-live-rank="1">
      <img src="/augments/weapon-of-destiny.webp" alt="Weapon of Destiny" />
      <div class="text-tier-s">S+</div>
      <div>51.93%</div>
      <img src="https://cdn.example/champions/icons/ashe/64.png" alt="Ashe" />
    </a>
    <a href="/augments/old-one/" class="augment-rank-row" data-rarity="silver" data-availability="retired" data-all-rank="99">
      <img src="/augments/old.webp" alt="Old One" />
      <div class="text-tier-d">D</div>
      <div>1.20%</div>
    </a>
  `;
  const parsed = parseMayhemAugmentsPage(html);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].iconUrl, "https://arammayhem.com/augments/weapon-of-destiny.webp");
  assert.equal(parsed.rows[0].pickRate, 51.93);
  assert.equal(parsed.rows[0].topChampions.length, 1);
  assert.equal(parsed.rows[0].topChampions[0].name, "Ashe");

  const merged = mergeAugments({
    augPageRows: parsed.rows,
    jsonAugs: [{ slug: "weapon-of-destiny", augmentId: "weapon_of_destiny", name: { en: "Weapon of Destiny" }, pickRate: 52.1 }],
  });
  // Retired augment excluded
  assert.equal(merged.length, 1);
  assert.equal(merged[0].pickRate, 52.1);
  assert.equal(merged[0].rank, 1);
});

test("mergeChampions joins primary tier rows with JSON pickRate and OP.GG games, and falls back to OP.GG", () => {
  const opgg = parseOpggAramApi({
    meta: { version: "16.24", match_count: 1000000 },
    data: [{ id: 223, average_stats: { play: 87204, win_rate: 0.541, pick_rate: 0.08, kda: 3.1, tier: 1, rank: 4 }, roles: [{ name: "TANK" }] }],
  });
  const merged = mergeChampions({
    tierRows: [{ slug: "tahmkench", championId: "tahmkench", name: "Tahm Kench", winRate: 55.21, tier: "S+", rank: 1, role: "Tank" }],
    jsonChamps: [{ slug: "tahmkench", championId: "TahmKench", name: { en: "Tahm Kench" }, pickRate: 13.37 }],
    opggAramByNumeric: opgg.byNumericId,
    numericBySlug: new Map([["tahmkench", 223]]),
  });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].games, 87204);
  assert.equal(merged[0].pickRate, 13.37);
  assert.equal(merged[0].winRate, 55.21);

  const payload = JSON.stringify('{"key":"tahmkench","name":"Tahm Kench","image_url":"https://opgg/tk.png","champion_id":223,"id":223,"tier":1,"rank":4}');
  const opggFallbackHtml = '<script>self.__next_f.push([1,' + payload + '])</script>';
  const fb = parseOpggMayhemFallback(opggFallbackHtml);
  assert.equal(fb.champions.length, 1);
  const fallbackMerged = mergeChampions({
    tierRows: [],
    opggFallback: fb.champions,
    opggAramByNumeric: opgg.byNumericId,
  });
  assert.equal(fallbackMerged.length, 1);
  assert.equal(fallbackMerged[0].winRate, 54.1);
  assert.equal(fallbackMerged[0].tier, "S");
});

test("aggregateBuildsAndItems ranks builds and computes weighted item win rates", () => {
  const { builds, items } = aggregateBuildsAndItems({
    champions: [
      { slug: "tahmkench", championId: "TahmKench", name: "Tahm Kench", portraitUrl: "https://cdn/tk.jpg", role: "Tank", tier: "S+", winRate: 55.2, games: 80000 },
    ],
    pagesBySlug: {
      tahmkench: {
        ways: [
          { items: [3084, 3065], pickRate: "4.0%", winRate: "58.0%", type: "tank" },
          { items: [3084, 3089], pickRate: "1.0%", winRate: "52.0%", type: "ap" },
        ],
        augments: [{ name: "Goliath", rarity: "prismatic", tier: "S+", winRate: "59.0%" }],
      },
    },
    itemsRows: [
      { itemId: "heartsteel", gameItemId: "3084", name: { en: "Heartsteel" }, category: "legendary", cost: 3000 },
      { itemId: "spirit_visage", gameItemId: "3065", name: { en: "Spirit Visage" }, category: "legendary", cost: 2700 },
      { itemId: "rabadons", gameItemId: "3089", name: { en: "Rabadon's Deathcap" }, category: "legendary", cost: 3600 },
    ],
    augments: [{ name: "Goliath", slug: "goliath", rarity: "prismatic", tier: "S+", iconUrl: "https://cdn/goliath.webp" }],
    ddragonVersion: "16.24.1",
  });

  assert.equal(builds.length, 2);
  assert.equal(builds[0].winRate, 58);
  assert.equal(builds[0].buildType, "Tank");
  assert.equal(builds[1].buildType, "AP");
  assert.equal(items.length, 3);
  const hs = items.find((i) => i.gameItemId === "3084");
  assert.ok(hs);
  assert.equal(hs.buildsCount, 2);
  // Weighted avg: (58*4 + 52*1) / 5 = 56.8
  assert.equal(hs.winRate, 56.8);
});

test("filterAndSortRows filters by query, tier, category and sorts best-to-worst", () => {
  const rows = [
    { rank: 1, name: "Tahm Kench", tier: "S+", role: "Tank", winRate: 55.2, pickRate: 13.3 },
    { rank: 2, name: "Brand", tier: "A", role: "Mage", winRate: 52.1, pickRate: 8.5 },
    { rank: 3, name: "Singed", tier: "S", role: "Tank", winRate: 54.0, pickRate: 4.1 },
  ];
  const tanks = filterAndSortRows(rows, { category: "Tank", sortBy: "winRate", sortDir: "desc" });
  assert.deepEqual(tanks.map((r) => r.name), ["Tahm Kench", "Singed"]);
  const search = filterAndSortRows(rows, { query: "bran" });
  assert.deepEqual(search.map((r) => r.name), ["Brand"]);
  const tierS = filterAndSortRows(rows, { tier: "S" });
  assert.deepEqual(tierS.map((r) => r.name), ["Singed"]);
});

test("isFresh and formatRelativeTime handle cache TTL and timestamps", () => {
  const now = Date.parse("2027-01-01T16:00:00Z");
  assert.equal(isFresh({ fetchedAt: "2027-01-01T15:30:00Z", champions: [{}] }, now), true);
  assert.equal(isFresh({ fetchedAt: new Date(now - TTL_MS - 1000).toISOString(), champions: [{}] }, now), false);
  assert.equal(formatRelativeTime("2027-01-01T15:59:30Z", now), "just now");
  assert.equal(formatRelativeTime("2027-01-01T15:48:00Z", now), "12m ago");
  assert.equal(formatRelativeTime("2027-01-01T13:00:00Z", now), "3h ago");
});

test("groupTeamDuos groups duos and trios cleanly per team side", () => {
  const players = [
    { puuid: "p1", championId: "Singed", championName: "Singed", riotId: "Foo#NA1", team: "blue" },
    { puuid: "p2", championId: "Brand", championName: "Brand", riotId: "Bar#NA1", team: "blue" },
    { puuid: "p3", championId: "Ashe", championName: "Ashe", riotId: "Baz#NA1", team: "blue" },
    { puuid: "p4", championId: "Lux", championName: "Lux", riotId: "Qux#NA1", team: "blue" },
    { puuid: "p5", championId: "Jinx", championName: "Jinx", riotId: "Quux#NA1", team: "blue" },
  ];
  const duos = [
    { side: "blue", first: "Singed", second: "Brand", firstPuuid: "p1", secondPuuid: "p2", games: 4 },
    { side: "blue", first: "Ashe", second: "Lux", firstPuuid: "p3", secondPuuid: "p4", games: 5 },
    { side: "blue", first: "Ashe", second: "Jinx", firstPuuid: "p3", secondPuuid: "p5", games: 6 },
    { side: "blue", first: "Lux", second: "Jinx", firstPuuid: "p4", secondPuuid: "p5", games: 4 },
    { side: "red", first: "Ahri", second: "Zed", firstPuuid: "e1", secondPuuid: "e2", games: 7 },
  ];
  const res = groupTeamDuos(players, duos, "blue");
  assert.equal(res.groups.length, 2);
  assert.equal(res.groups[0].label, "Trio");
  assert.equal(res.groups[0].games, 4);
  assert.equal(res.groups[1].label, "Duo");
  assert.equal(res.groups[1].games, 4);
  assert.equal(res.groups[1].members[0].championName, "Singed");
});
