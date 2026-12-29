"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { channelDir } = require("../src/shared/appPaths");
const { writeJson } = require("../src/shared/channelState");
const {
  rollbackActive,
  rememberFailedCommit,
  readFailedCommits,
} = require("../src/shared/channelRollback");

test("rollbackActive consumes previous.json and skips failed commits", () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-rollback-"));
  const root = channelDir(userData);
  for (const commit of ["aaaa", "bbbb"]) {
    fs.mkdirSync(path.join(root, "bundles", commit, "src", "main"), { recursive: true });
    fs.writeFileSync(path.join(root, "bundles", commit, "src", "main", "main.js"), "// ok");
  }
  writeJson(path.join(root, "active.json"), {
    commit: "bbbb",
    build: 2,
    version: "0.6.8",
    watching: true,
  });
  writeJson(path.join(root, "previous.json"), {
    commit: "aaaa",
    build: 1,
    version: "0.6.8",
    watching: false,
  });
  try {
    const restored = rollbackActive(userData);
    assert.equal(restored.commit, "aaaa");
    assert.equal(fs.existsSync(path.join(root, "previous.json")), false);
    writeJson(path.join(root, "active.json"), {
      commit: "cccc",
      build: 3,
      version: "0.6.8",
      watching: true,
    });
    writeJson(path.join(root, "previous.json"), {
      commit: "aaaa",
      build: 1,
      version: "0.6.8",
      watching: false,
    });
    rememberFailedCommit(userData, "aaaa");
    const failed = rollbackActive(userData);
    assert.equal(failed, null);
    assert.deepEqual([...readFailedCommits(userData)].sort(), ["aaaa", "bbbb", "cccc"].sort());
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }
});