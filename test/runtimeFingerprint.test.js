"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  computeRuntimeFingerprint,
  runtimeFingerprintInputs,
  readChannelBuildMeta,
} = require("../src/shared/runtimeFingerprint");

const root = path.join(__dirname, "..");

test("runtime fingerprint is content-based and stable for unchanged inputs", () => {
  const first = computeRuntimeFingerprint(root);
  const second = computeRuntimeFingerprint(root);
  assert.equal(first, second);
  assert.match(first, /^[a-f0-9]{64}$/);
  const inputs = runtimeFingerprintInputs(root);
  assert.ok(inputs.some((line) => line.startsWith("electron:")));
  assert.ok(inputs.some((line) => line.startsWith("deps:")));
  assert.ok(inputs.some((line) => line.startsWith("scripts/GameWindow.cs:")));
  assert.ok(!inputs.some((line) => line.startsWith("build/GameWindow.exe:")));
});

test("runtime fingerprint ignores compiled GameWindow.exe", () => {
  const exePath = path.join(root, "build", "GameWindow.exe");
  if (!fs.existsSync(exePath)) {
    assert.ok(true, "GameWindow.exe is built in Windows CI");
    return;
  }
  const before = computeRuntimeFingerprint(root);
  const original = fs.readFileSync(exePath);
  try {
    fs.writeFileSync(exePath, Buffer.from(`nondeterministic-${Date.now()}`));
    assert.equal(computeRuntimeFingerprint(root), before);
  } finally {
    fs.writeFileSync(exePath, original);
  }
});

test("channel build metadata carries stamped fingerprint", () => {
  const metaFile = path.join(root, "build", "channel-build.json");
  if (!fs.existsSync(metaFile)) {
    assert.ok(true, "channel-build.json is generated in CI");
    return;
  }
  const meta = readChannelBuildMeta(root);
  assert.ok(meta);
  assert.ok(meta.runtimeFingerprint);
});