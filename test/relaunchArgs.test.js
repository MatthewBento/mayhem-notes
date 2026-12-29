"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { sanitizeRelaunchArgs } = require("../src/shared/relaunchArgs");

test("sanitizeRelaunchArgs strips update-only tokens", () => {
  const argv = [
    "Mayhem Notes.exe",
    "--confirm-start",
    "abc123",
    "--watch-start",
    "def456",
    "--sim-desktop",
    "overlay",
    "--screenshot",
    "C:\\tmp\\shot.png",
  ];
  assert.deepEqual(sanitizeRelaunchArgs(argv), ["Mayhem Notes.exe", "--sim-desktop", "overlay"]);
});