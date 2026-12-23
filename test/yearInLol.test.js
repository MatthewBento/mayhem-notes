"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  YEARIN_CURRENT_YEAR,
  YEARIN_RECAP_YEARS,
  yearInLolProfileSlug,
  yearInLolRecapUrl,
  normalizeYearInAccount,
  resolveYearInAccount,
  parseRiotIdInput,
  normalizeRecapYear,
  accountFromRoster,
  isYearInLolUrl,
} = require("../src/shared/yearInLol");

test("builds YearIn.LoL profile slugs like OP.GG", () => {
  assert.equal(yearInLolProfileSlug("Bento Shot", "NA1"), "Bento%20Shot-NA1");
  assert.equal(yearInLolProfileSlug("", "NA1"), "");
});

test("builds recap URLs with optional region and yil query for prior years", () => {
  assert.equal(
    yearInLolRecapUrl({ gameName: "Bento Shot", tagLine: "NA1", region: "na1", year: 2026 }),
    "https://yearin.lol/profile/na/Bento%20Shot-NA1",
  );
  assert.equal(
    yearInLolRecapUrl({ gameName: "Faker", tagLine: "KR1", region: "kr", year: 2025 }),
    "https://yearin.lol/profile/kr/Faker-KR1?yil=2025",
  );
  assert.equal(yearInLolRecapUrl({ gameName: "opgg", tagLine: "7827", year: 2024 }), "https://yearin.lol/profile/opgg-7827?yil=2024");
});

test("normalizes accounts from roster and settings", () => {
  const roster = {
    waiting: false,
    region: "euw",
    blue: [{ you: true, gameName: "Test", tagLine: "EUW", riotId: "Test#EUW" }],
    red: [],
  };
  assert.deepEqual(accountFromRoster(roster), {
    gameName: "Test",
    tagLine: "EUW",
    region: "euw",
    riotId: "Test#EUW",
  });
  const resolved = resolveYearInAccount({
    settingsAccount: { gameName: "Saved", tagLine: "123", region: "na" },
    roster,
  });
  assert.equal(resolved.source, "settings");
  assert.equal(resolved.riotId, "Saved#123");
});

test("parses riot id input and recap years", () => {
  assert.deepEqual(parseRiotIdInput("My Name#TAG"), { gameName: "My Name", tagLine: "TAG", riotId: "My Name#TAG" });
  assert.equal(parseRiotIdInput("no-tag"), null);
  assert.equal(normalizeRecapYear(2025), 2025);
  assert.equal(normalizeRecapYear(1999), YEARIN_CURRENT_YEAR);
  assert.ok(YEARIN_RECAP_YEARS.includes(YEARIN_CURRENT_YEAR));
  assert.deepEqual(normalizeYearInAccount({ riotId: "A#B", region: "NA1" }), {
    gameName: "A",
    tagLine: "B",
    region: "na",
    riotId: "A#B",
  });
});

test("allows YearIn.LoL hosts for embedded navigation", () => {
  assert.equal(isYearInLolUrl("https://yearin.lol/profile/foo-bar"), true);
  assert.equal(isYearInLolUrl("https://cdn.yearin.lol/yil-2026/y/abc"), true);
  assert.equal(isYearInLolUrl("https://evil.example/"), false);
});