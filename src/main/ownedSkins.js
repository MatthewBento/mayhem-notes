"use strict";

const current = "/lol-summoner/v1/current-summoner";

async function readOwnedSkins(openClient, connected) {
  if (!connected()) return { status: "disconnected" };
  let status = "unverified";
  try {
    const { request } = await openClient();
    if (!request || !connected()) return { status: "disconnected" };
    const account = await request("GET", current);
    const id = account?.summonerId;
    if (!Number.isSafeInteger(id) || id <= 0 || typeof account.puuid !== "string" || !account.puuid.trim()) {
      return { status };
    }
    if (!connected()) return { status: "disconnected" };
    status = "unavailable";
    const skins = await request("GET", `/lol-champions/v1/inventories/${id}/skins-minimal`);
    if (!Array.isArray(skins) || skins.some(s => !Number.isSafeInteger(s?.id) || s.id <= 0 ||
      typeof s.ownership?.owned !== "boolean")) return { status };

    // A sign-out or account switch can race the inventory request.
    if (!connected()) return { status: "disconnected" };
    status = "unverified";
    const after = await request("GET", current);
    if (!connected()) return { status: "disconnected" };
    if (after?.summonerId !== id || after.puuid !== account.puuid) return { status };
    const ids = skins.filter(s => s.ownership.owned && !s.isBase && s.id % 1000 !== 0)
      .map(s => s.id);
    return { status: "ready", ids };
  } catch {
    return { status };
  }
}

module.exports = { readOwnedSkins };
