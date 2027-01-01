"use strict";

const https = require("https");
const { interpretLiveData } = require("../shared/liveClient");

const LIVE_HOST = "127.0.0.1";
const LIVE_PORT = 2999;
const LIVE_PATH = "/liveclientdata/allgamedata";
const liveAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 4,
  rejectUnauthorized: false,
});

function fetchLivePayload(options = {}) {
  const host = options.host || LIVE_HOST;
  const port = options.port || LIVE_PORT;
  const requestPath = options.path || LIVE_PATH;
  if (host !== "127.0.0.1" && host !== "localhost") {
    return Promise.reject(new Error("Live client host must be local"));
  }
  return new Promise((resolve, reject) => {
    const timeoutMs = options.timeout || 800;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      fn(value);
    };
    const request = https.get(
      {
        host,
        port,
        path: requestPath,
        agent: liveAgent,
        rejectUnauthorized: false,
        timeout: timeoutMs,
        headers: { Accept: "application/json" },
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          if (response.statusCode && response.statusCode >= 400) {
            finish(reject, new Error(`Live client HTTP ${response.statusCode}`));
            return;
          }
          try {
            finish(resolve, JSON.parse(raw));
          } catch (error) {
            finish(reject, error);
          }
        });
        response.on("error", (error) => finish(reject, error));
      },
    );
    const hardTimer = setTimeout(() => {
      request.destroy();
      const error = new Error("Live client timed out");
      error.timedOut = true;
      finish(reject, error);
    }, timeoutMs + 200);
    request.on("timeout", () => {
      request.destroy();
      const error = new Error("Live client timed out");
      error.timedOut = true;
      finish(reject, error);
    });
    request.on("error", (error) => finish(reject, error));
  });
}

function fetchLiveClientData(options = {}) {
  return fetchLivePayload(options).then((payload) => interpretLiveData(payload));
}

module.exports = {
  fetchLiveClientData,
  fetchLivePayload,
  LIVE_HOST,
  LIVE_PORT,
  LIVE_PATH,
};
