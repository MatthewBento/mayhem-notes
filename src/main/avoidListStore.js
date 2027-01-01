"use strict";

const fs = require("fs");
const path = require("path");
const { normalizeAvoidList } = require("../shared/avoidList");

let memory = null;
let memoryDir = "";

function avoidFile(userDataDir) {
  return path.join(userDataDir, "avoid-list.json");
}

function readAvoidList(userDataDir) {
  if (memory && memoryDir === userDataDir) return memory.map((entry) => ({ ...entry }));
  let list = [];
  try {
    list = normalizeAvoidList(JSON.parse(fs.readFileSync(avoidFile(userDataDir), "utf8")));
  } catch (_error) {
    list = [];
  }
  memory = list;
  memoryDir = userDataDir;
  return list.map((entry) => ({ ...entry }));
}

function writeAvoidList(userDataDir, list) {
  const next = normalizeAvoidList(list);
  fs.mkdirSync(userDataDir, { recursive: true });
  const file = avoidFile(userDataDir);
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, players: next }, null, 2));
  fs.renameSync(tmp, file);
  memory = next;
  memoryDir = userDataDir;
  return next.map((entry) => ({ ...entry }));
}

function resetAvoidListCache() {
  memory = null;
  memoryDir = "";
}

module.exports = { avoidFile, readAvoidList, writeAvoidList, resetAvoidListCache };
