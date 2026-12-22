"use strict";

const path = require("path");

function parseLockfile(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const parts = raw.split(":");
  if (parts.length < 5) return null;
  const port = Number(parts[2]);
  const password = parts[3];
  const protocol = parts[4] || "https";
  if (!Number.isFinite(port) || port <= 0 || !password) return null;
  return {
    name: parts[0],
    pid: Number(parts[1]) || 0,
    port,
    password,
    protocol,
  };
}

function parseClientArgs(commandLine) {
  const text = String(commandLine || "");
  if (!text) return null;
  const read = (flag) => {
    const match = text.match(new RegExp(`${flag}=(?:"([^"]+)"|(\\S+))`));
    return match ? match[1] || match[2] || "" : "";
  };
  const port = Number(read("--app-port"));
  const password = read("--remoting-auth-token");
  const install = read("--install-directory");
  if (!Number.isFinite(port) || port <= 0 || !password) {
    return install ? { installDirectory: install } : null;
  }
  return {
    port,
    password,
    protocol: "https",
    installDirectory: install,
    pid: Number(read("--app-pid")) || 0,
  };
}

function lockfileCandidates(extraDirs) {
  const dirs = [
    "C:\\Riot Games\\League of Legends",
    "C:\\Program Files\\Riot Games\\League of Legends",
    "C:\\Program Files (x86)\\Riot Games\\League of Legends",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Riot Games", "League of Legends") : "",
    process.env.PROGRAMDATA ? path.join(process.env.PROGRAMDATA, "Riot Games", "League of Legends") : "",
    ...(extraDirs || []),
  ].filter(Boolean);
  return dirs.map((dir) => path.join(dir, "lockfile"));
}

function lcuAuthHeader(password) {
  return `Basic ${Buffer.from(`riot:${password}`, "utf8").toString("base64")}`;
}

module.exports = {
  parseLockfile,
  parseClientArgs,
  lockfileCandidates,
  lcuAuthHeader,
};
