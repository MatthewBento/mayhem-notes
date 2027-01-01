"use strict";

const fs = require("fs");
const https = require("https");
const { execFile } = require("child_process");
const {
  parseLockfile,
  parseClientArgs,
  lockfileCandidates,
  lcuAuthHeader,
} = require("../shared/lockfile");

const { shouldCheckProcessFallback } = require("../shared/pollSchedule");

const LCU_HOST = "127.0.0.1";
const lcuAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 8,
  rejectUnauthorized: false,
});
let lastProcessScanAt = 0;

function readLockfile(file) {
  try {
    return parseLockfile(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

let clientDir = "";
function findLockfileAuth(extraDirs) {
  for (const file of lockfileCandidates(extraDirs)) {
    const parsed = readLockfile(file);
    if (parsed) {
      clientDir = require("path").dirname(file);
      return { ...parsed, source: file };
    }
  }
  return null;
}

function readProcessCommandLines() {
  return new Promise((resolve) => {
    if (process.platform !== "win32") {
      resolve([]);
      return;
    }
    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"name='LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine",
      ],
      { timeout: 2500, windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve([]);
          return;
        }
        resolve(
          String(stdout || "")
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        );
      },
    );
  });
}

async function findClientAuth(options = {}) {
  const fromFile = findLockfileAuth();
  if (fromFile) return fromFile;
  const now = Date.now();
  if (!options.forceProcessScan && !shouldCheckProcessFallback(lastProcessScanAt, now)) {
    return null;
  }
  lastProcessScanAt = now;
  const lines = await readProcessCommandLines();
  for (const line of lines) {
    const parsed = parseClientArgs(line);
    if (parsed && parsed.installDirectory) {
      const fromInstall = findLockfileAuth([parsed.installDirectory]);
      if (fromInstall) return fromInstall;
    }
    if (parsed && parsed.port && parsed.password) {
      clientDir = parsed.installDirectory || "";
      return { ...parsed, source: "process" };
    }
  }
  return null;
}

function lcuRequest(auth, method, apiPath, body, timeout = 2500) {
  return new Promise((resolve, reject) => {
    if (!auth || !auth.port || !auth.password) {
      reject(new Error("League client is not running"));
      return;
    }
    const verb = String(method || "GET").toUpperCase();
    const payload =
      body === undefined || body === null
        ? null
        : Buffer.from(typeof body === "string" || typeof body === "number" ? String(body) : JSON.stringify(body), "utf8");
    const headers = {
      Accept: "application/json",
      Authorization: lcuAuthHeader(auth.password),
    };
    if (payload) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = payload.length;
    }
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      fn(value);
    };
    const request = https.request(
      {
        host: LCU_HOST,
        port: auth.port,
        path: apiPath,
        method: verb,
        agent: lcuAgent,
        rejectUnauthorized: false,
        timeout,
        headers,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          if (response.statusCode && response.statusCode >= 400) {
            const error = new Error(`LCU HTTP ${response.statusCode}`);
            error.statusCode = response.statusCode;
            error.body = raw;
            finish(reject, error);
            return;
          }
          if (!raw) {
            finish(resolve, null);
            return;
          }
          try {
            finish(resolve, JSON.parse(raw));
          } catch (_error) {
            finish(resolve, raw);
          }
        });
        response.on("error", (error) => finish(reject, error));
      },
    );
    const hardTimer = setTimeout(() => {
      request.destroy();
      const error = new Error("League client timed out");
      error.timedOut = true;
      finish(reject, error);
    }, Math.max(250, Number(timeout) || 2500) + 150);
    request.on("timeout", () => {
      request.destroy();
      const error = new Error("League client timed out");
      error.timedOut = true;
      finish(reject, error);
    });
    request.on("error", (error) => finish(reject, error));
    if (payload) request.write(payload);
    request.end();
  });
}

function lcuGet(auth, requestPath, timeout = 1500) {
  return lcuRequest(auth, "GET", requestPath, null, timeout);
}

async function readRegion(auth) {
  try {
    return await lcuGet(auth, "/riotclient/region-locale");
  } catch (_error) {
    return null;
  }
}

async function readGameflow(auth, get = lcuGet) {
  let session = null;
  try {
    session = await get(auth, "/lol-gameflow/v1/session");
  } catch (_error) {
    // The full session can disappear before the next post-game poll.
  }
  if (session?.phase) return session;
  try {
    const phase = await get(auth, "/lol-gameflow/v1/gameflow-phase");
    if (typeof phase === "string" && phase) return { ...session, phase };
  } catch (_error) {
    // An unreachable client is not confirmation that the match ended.
  }
  return session;
}

async function readChampSelect(auth) {
  try {
    return await lcuGet(auth, "/lol-champ-select/v1/session");
  } catch (_error) {
    return null;
  }
}

async function readRankedStats(auth, puuid) {
  if (!puuid) return null;
  try {
    return await lcuGet(auth, `/lol-ranked/v1/ranked-stats/${encodeURIComponent(puuid)}`, 1800);
  } catch (_error) {
    return null;
  }
}

async function readMatchHistory(auth, puuid, begIndex = 0, endIndex = 19) {
  if (!puuid) return null;
  const path = `/lol-match-history/v1/products/lol/${encodeURIComponent(puuid)}/matches?begIndex=${begIndex}&endIndex=${endIndex}`;
  return lcuGet(auth, path, 2200);
}

async function readMatchHistoryGame(auth, gameId) {
  const id = String(gameId || "").trim();
  if (!id) return null;
  try {
    return await lcuGet(auth, `/lol-match-history/v1/games/${encodeURIComponent(id)}`, 2200);
  } catch (_error) {
    return null;
  }
}

function summonerPuuid(payload) {
  if (!payload || typeof payload !== "object") return "";
  return String(payload.puuid || (payload.alias && payload.alias.puuid) || "").trim();
}

async function readSummonerByPuuid(auth, puuid) {
  const id = String(puuid || "").trim();
  if (!id) return null;
  try {
    const payload = await lcuGet(auth, `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(id)}`, 1600);
    return payload && typeof payload === "object" ? payload : null;
  } catch (_error) {
    return null;
  }
}

async function readSummonerByRiotId(auth, gameName, tagLine) {
  const name = String(gameName || "").trim();
  const tag = String(tagLine || "").trim();
  if (!name) return null;
  const attempts = [];
  if (tag) {
    attempts.push(
      `/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent(name)}&tagLine=${encodeURIComponent(tag)}`,
    );
    attempts.push(`/lol-summoner/v1/summoners?name=${encodeURIComponent(`${name}#${tag}`)}`);
  }
  attempts.push(`/lol-summoner/v1/summoners?name=${encodeURIComponent(name)}`);
  for (const requestPath of attempts) {
    try {
      const payload = await lcuGet(auth, requestPath, 1600);
      const puuid = summonerPuuid(payload);
      if (puuid) return { ...payload, puuid };
    } catch (_error) {
      /* try the next lookup path */
    }
  }
  return null;
}

function watchLockfile(onChange) {
  const path = require("path");
  const dirs = new Set();
  for (const file of lockfileCandidates(clientDir ? [clientDir] : [])) {
    const dir = path.dirname(file);
    try {
      if (fs.existsSync(dir)) dirs.add(dir);
    } catch {
      /* ignore inaccessible directory */
    }
  }
  const watchers = [];
  let timer = null;
  const notify = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        onChange();
      } catch {
        /* ignore */
      }
    }, 80);
  };
  for (const dir of dirs) {
    try {
      const watcher = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
        if (!filename || String(filename).toLowerCase() === "lockfile") notify();
      });
      watcher.on("error", () => {});
      watchers.push(watcher);
    } catch {
      /* ignore watch failures */
    }
  }
  return () => {
    if (timer) clearTimeout(timer);
    for (const watcher of watchers) {
      try {
        watcher.close();
      } catch {
        /* ignore */
      }
    }
  };
}

function resetAuthThrottleForTests() {
  lastProcessScanAt = 0;
}

module.exports = {
  clientDirectory: () => clientDir,
  LCU_HOST,
  findLockfileAuth,
  findClientAuth,
  lcuGet,
  lcuRequest,
  readRegion,
  readGameflow,
  readChampSelect,
  readRankedStats,
  readMatchHistory,
  readMatchHistoryGame,
  readSummonerByRiotId,
  readSummonerByPuuid,
  summonerPuuid,
  watchLockfile,
  resetAuthThrottleForTests,
};
