"use strict";

const { fetchLivePayload } = require("./liveClient");
const { findClientAuth, readRegion, readGameflow, readRankedStats } = require("./lcu");
const { interpretLiveData } = require("../shared/liveClient");
const { interpretRoster, emptyRoster, lcuPlayers } = require("../shared/roster");
const { regionFromLocale } = require("../shared/region");
const { parseRankedStats } = require("../shared/ranks");
const { isHiddenPlayer } = require("../shared/profiles");

function createLiveMatch(options = {}) {
  const ranksByPuuid = {};
  let matchKey = "";
  let region = "";
  let catalog = options.catalog || { champions: [] };

  function setCatalog(next) {
    catalog = next || catalog;
  }

  function resetMatch(nextKey) {
    if (nextKey === matchKey) return;
    matchKey = nextKey;
    for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
  }

  async function refreshRanks(auth, session) {
    const players = lcuPlayers(session);
    const jobs = [];
    for (const player of players) {
      const puuid = player && player.puuid;
      if (!puuid || ranksByPuuid[puuid]) continue;
      if (isHiddenPlayer({ ...player, requirePuuid: false }) && !player.summonerName && !player.gameName && !player.riotId) {
        continue;
      }
      jobs.push(
        readRankedStats(auth, puuid).then((payload) => {
          ranksByPuuid[puuid] = payload ? parseRankedStats(payload) : { solo: "—", flex: "—", soloTier: "", flexTier: "" };
        }),
      );
    }
    if (jobs.length) await Promise.all(jobs);
  }

  async function poll() {
    let payload = null;
    try {
      payload = await fetchLivePayload();
    } catch (_error) {
      payload = null;
    }

    let auth = null;
    let session = null;
    try {
      auth = await findClientAuth();
      if (auth) {
        const locale = await readRegion(auth);
        const nextRegion = regionFromLocale(locale);
        if (nextRegion) region = nextRegion;
        session = await readGameflow(auth);
      }
    } catch (_error) {
      auth = null;
    }

    const live = payload ? interpretLiveData(payload) : { inGame: false, isMayhem: false, items: [], abilities: {} };
    if (!payload) {
      resetMatch("");
      return {
        live,
        roster: emptyRoster({ region, patch: options.patch || "26.24" }),
      };
    }

    const gameId = (session && session.gameData && session.gameData.gameId) || live.gameTime || "live";
    resetMatch(String(gameId));
    if (auth && session) {
      try {
        await refreshRanks(auth, session);
      } catch (_error) {
        /* keep the table even if ranks fail */
      }
    }

    return {
      live,
      roster: interpretRoster(payload, {
        region,
        patch: options.patch || "26.24",
        session,
        ranksByPuuid,
        catalog,
        lcuReady: Boolean(auth),
      }),
    };
  }

  return { poll, setCatalog, ranksByPuuid };
}

module.exports = {
  createLiveMatch,
};
