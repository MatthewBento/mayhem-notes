"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { skipPortableHandoff } = require("../src/shared/portableHandoff");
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

test("the Windows build upgrades 0.7.0 and reports the packaged version after installation", () => {
  const { version } = require("../package.json");
  const lock = require("../package-lock.json");
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);

  const portable = { ...sampleManifest.portable, name: `MayhemNotes-Portable-${version}.exe` };
  const manifest = { ...sampleManifest, version, portable };
  const previous = { version: "0.7.0", build: manifest.build + 1 };
  const offer = interpretChannelManifest(manifest, previous, "portable");
  assert.equal(offer.available, true);
  assert.equal(offer.currentVersion, previous.version);
  assert.equal(offer.latestVersion, version);
  assert.notEqual(offer.latestVersion, offer.currentVersion);

  const installed = interpretChannelManifest(manifest, manifest, "portable");
  assert.equal(installed.currentVersion, version);
  assert.equal(installed.available, false);
});

test("full updates stay with the installed distribution, even with a portable download on disk", () => {
  const current = { version: "0.6.7" };
  const setup = {
    name: "MayhemNotes-Setup-0.6.8-aaaaaaa.exe",
    url: "https://example.test/setup.exe",
    size: 1234,
    sha256: "e".repeat(64),
  };
  const manifest = { ...sampleManifest, setup };
  for (const kind of ["setup", "portable", "dev"]) {
    const offer = interpretChannelManifest(manifest, current, kind);
    const asset = kind === "setup" ? setup : sampleManifest.portable;
    assert.equal(offer.downloadUrl, asset.url);
    assert.equal(offer.assetName, asset.name);
  }
  assert.equal(skipPortableHandoff([], {}), true);
  assert.equal(skipPortableHandoff([], { PORTABLE_EXECUTABLE_FILE: "Portable.exe" }), false);
});

test("missing or corrupt Setup never redirects installed users to Portable", () => {
  const current = { version: "0.6.7" };
  for (const setup of [undefined, { ...sampleManifest.portable, sha256: "" }]) {
    const manifest = { ...sampleManifest, setup };
    assert.equal(interpretChannelManifest(manifest, current, "setup").ok, false);
    const compatible = interpretChannelManifest(manifest, current, "setup", manifest.runtimeFingerprint);
    assert.equal(compatible.canBundle, true);
    assert.equal(compatible.downloadUrl, "");
    assert.equal(interpretChannelManifest(manifest, current, "portable").available, true);
  }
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
