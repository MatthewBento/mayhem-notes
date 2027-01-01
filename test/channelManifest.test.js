"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseManifest,
  isNewerChannelBuild,
  interpretChannelManifest,
  buildLabel,
} = require("../src/shared/channelManifest");

const sampleManifest = {
  schema: 1,
  version: "0.6.8",
  build: 12,
  commit: "a".repeat(40),
  builtAt: "2026-12-29T00:00:00.000Z",
  runtimeFingerprint: "a".repeat(64),
  portable: {
    name: "MayhemNotes-Portable-0.6.8.exe",
    url: "https://example.test/portable.exe",
    size: 1000,
    sha256: "b".repeat(64),
  },
  bundle: {
    name: "MayhemNotes-bundle-abc1234.zip",
    url: "https://example.test/bundle.zip",
    size: 200,
    sha256: "c".repeat(64),
  },
};

test("the gallery build upgrades 0.6.10 and reports the packaged version after installation", () => {
  const { version } = require("../package.json");
  const lock = require("../package-lock.json");
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);

  const portable = { ...sampleManifest.portable, name: `MayhemNotes-Portable-${version}.exe` };
  const manifest = { ...sampleManifest, version, portable };
  const previous = { version: "0.6.10", build: manifest.build - 1 };
  const offer = interpretChannelManifest(manifest, previous, "portable");
  assert.equal(offer.available, true);
  assert.equal(offer.currentVersion, previous.version);
  assert.equal(offer.latestVersion, version);
  assert.notEqual(offer.latestVersion, offer.currentVersion);

  const installed = interpretChannelManifest(manifest, manifest, "portable");
  assert.equal(installed.currentVersion, version);
  assert.equal(installed.available, false);
});

test("channel manifest parsing and ordering never downgrade", () => {
  const parsed = parseManifest(sampleManifest);
  assert.ok(parsed);
  assert.equal(parsed.shortCommit, "aaaaaaa");
  assert.equal(isNewerChannelBuild(parsed, { version: "0.6.8", build: 11 }), true);
  assert.equal(isNewerChannelBuild(parsed, { version: "0.6.8", build: 12 }), false);
  assert.equal(isNewerChannelBuild(parsed, { version: "0.6.9", build: 1 }), false);
  assert.equal(isNewerChannelBuild({ version: "0.6.7", build: 99 }, { version: "0.6.8", build: 1 }), false);
  const interpreted = interpretChannelManifest(sampleManifest, { version: "0.6.8", build: 10 }, "portable", "a".repeat(64));
  assert.equal(interpreted.available, true);
  assert.equal(interpreted.message, "Mayhem Notes 0.6.8 is out.");
  const current = interpretChannelManifest(sampleManifest, { version: "0.6.8", build: 12 }, "portable");
  assert.equal(current.message, "You're on the latest build (0.6.8).");
  assert.equal(interpreted.updateMode, undefined);
  assert.equal(interpreted.canBundle, true);
  assert.equal(interpretChannelManifest(sampleManifest, { version: "0.6.8", build: 12 }, "portable", "a".repeat(64)).available, false);
  assert.equal(
    interpretChannelManifest(sampleManifest, { version: "0.6.8", build: 10 }, "portable", "d".repeat(64)).canBundle,
    false,
  );
  const bad = interpretChannelManifest(null, { version: "0.6.8", build: 1 }, "portable", "a".repeat(64));
  assert.equal(bad.ok, false);
  assert.equal(buildLabel({ version: "0.6.8", build: 12, commit: "abc1234" }), "0.6.8");
});