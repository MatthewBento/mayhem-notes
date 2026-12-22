"use strict";

const https = require("https");
const { interpretLiveData } = require("../shared/liveClient");

const LIVE_HOST = "127.0.0.1";
const LIVE_PORT = 2999;
const LIVE_PATH = "/liveclientdata/allgamedata";

function fetchLivePayload(options = {}) {
  const host = options.host || LIVE_HOST;
  const port = options.port || LIVE_PORT;
  const requestPath = options.path || LIVE_PATH;
  if (host !== "127.0.0.1" && host !== "localhost") {
    return Promise.reject(new Error("Live client host must be local"));
  }
  return new Promise((resolve, reject) => {
    const request = https.get(
      {
        host,
        port,
        path: requestPath,
        rejectUnauthorized: false,
        timeout: options.timeout || 800,
        headers: { Accept: "application/json" },
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          if (response.statusCode && response.statusCode >= 400) {
            reject(new Error(`Live client HTTP ${response.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(raw));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.on("timeout", () => {
      request.destroy(new Error("Live client timed out"));
    });
    request.on("error", reject);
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
