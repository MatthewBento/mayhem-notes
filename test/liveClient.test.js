"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { fetchLiveClientData } = require("../src/main/liveClient");

test("live client fetch accepts the local self-signed certificate", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-cert-"));
  const key = path.join(dir, "key.pem");
  const cert = path.join(dir, "cert.pem");
  const made = spawnSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048",
    "-keyout", key, "-out", cert,
    "-days", "1", "-nodes", "-subj", "/CN=127.0.0.1",
  ]);
  assert.equal(made.status, 0, made.stderr && made.stderr.toString());

  const payload = {
    activePlayer: { summonerName: "Matthew" },
    allPlayers: [{ summonerName: "Matthew", championName: "Brand", level: 11, isDead: false, items: [] }],
    gameData: { gameMode: "KIWI", gameTime: 900, gameVersion: "16.24.1" },
  };
  const server = https.createServer(
    { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
    (req, res) => {
      assert.equal(req.url, "/liveclientdata/allgamedata");
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(payload));
    },
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const live = await fetchLiveClientData({ port, timeout: 2000 });
    assert.equal(live.isMayhem, true);
    assert.equal(live.championName, "Brand");
    assert.equal(live.level, 11);
  } finally {
    server.close();
  }
});
