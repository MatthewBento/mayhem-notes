"use strict";

const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = require("../shared/supabaseConfig");

const actions = new Set(["sync", "send", "once", "ongoing", "deny", "block", "unblock", "revoke", "cancel", "stop"]);
const grants = new Set(["once", "ongoing"]);

// Observe every successful live poll, including boundaries between heartbeats.
// A new process never resumes a single-game grant for an unidentified match.
function createPresence() {
  let key, previousId, seconds, presence, observed;
  return {
    observe({ live, gameId, mode }) {
      const id = gameId && gameId !== "pending" ? String(gameId) : null;
      const playing = live?.inGame;
      if (!playing || Date.now() - observed >= 30000 ||
          (id && previousId && id !== previousId) || live.gameTime + 8 < seconds) {
        key = previousId = null;
      }
      observed = Date.now();
      seconds = live?.gameTime || 0;
      presence = {};
      if (playing) {
        key ||= randomUUID();
        previousId = id || previousId;
        presence = {
          key,
          champion: live.championName?.slice(0, 40) || null,
          queue: (live.isMayhem ? "ARAM Mayhem" : mode?.label || live.gameMode)?.slice(0, 40) || null,
        };
      }
    },
    read() {
      return Date.now() - observed < 30000 ? presence : {};
    },
  };
}

class FriendError extends Error {}
class ExpiredSession extends FriendError {}

function sessionStore(dir, safeStorage) {
  const file = path.join(dir, "friends-session.bin");
  return {
    load() {
      if (!fs.existsSync(file)) return null;
      return JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    },
    save(session) {
      if (!session) return fs.rmSync(file, { force: true });
      if (!safeStorage.isEncryptionAvailable()) throw new FriendError("Secure sign-in storage is unavailable.");
      fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(session)), { mode: 0o600 });
    },
  };
}

async function request(route, body, token) {
  const response = await fetch(SUPABASE_URL + route, {
    method: "POST",
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  let data = null;
  if (typeof response.text === "function") {
    const raw = await response.text();
    if (raw) { try { data = JSON.parse(raw); } catch { data = null; } }
  } else if (typeof response.json === "function") {
    try { data = await response.json(); } catch { data = null; }
  }
  if (response.ok) return data;
  if (route.startsWith("/auth/v1/token") && [400, 401, 403].includes(response.status)) {
    throw new ExpiredSession("Session expired. Sign in again.");
  }
  if (route.startsWith("/auth/") && response.status === 429) {
    throw new FriendError("Too many email requests. Wait a minute and try again.");
  }
  if (route.startsWith("/auth/")) throw new FriendError("Check your email and code or try again later.");
  if (["23505", "22023", "P0001"].includes(data?.code)) throw new FriendError(data.message);
  throw new FriendError("Friends unavailable. Refresh to check your sharing permissions.");
}

function createFriends({ store, presence, post = request }) {
  let refresh, access, expires, email;
  let state = { signedIn: false, rows: [] };
  let queue = Promise.resolve();
  const paused = new Set();

  function persist(token) {
    store.save({ token, paused: [...paused] });
  }

  function remember(session) {
    if (!session?.refresh_token || !session.access_token) throw new FriendError("Sign in again.");
    persist(session.refresh_token);
    refresh = session.refresh_token;
    access = session.access_token;
    expires = Date.now() + (session.expires_in - 60) * 1000;
  }

  async function run(action, value) {
    if (refresh === undefined) {
      const saved = store.load();
      refresh = saved?.token || null;
      for (const id of saved?.paused || []) paused.add(id);
    }
    // Pause before token refresh too, since it can fail independently.
    const logout = action === "logout";
    if (logout) action = "stop";
    if (action === "stop" || action === "block" || action === "revoke") {
      if (action === "stop") paused.add("all");
      else if (value) paused.add(value);
      if (refresh) {
        try {
          persist(refresh);
        } catch {
          // Still attempt the server revocation with the current session.
          try { store.save(null); } catch { /* Keep the in-memory pause while retrying online. */ }
        }
      }
    }
    if (!refresh) {
      if (action === "email" && typeof value === "string" && value.trim()) {
        await post("/auth/v1/otp", { email: value.trim(), create_user: true });
        email = value.trim();
        return { ...state, codeSent: true, pendingEmail: email };
      }
      if (action !== "verify" || !email) return { ...state, codeSent: !!email, pendingEmail: email || null };
      remember(await post("/auth/v1/verify", { email, token: String(value).trim(), type: "email" }));
      email = null;
      action = "sync";
    }
    if (!access || Date.now() >= expires) {
      try {
        remember(await post("/auth/v1/token?grant_type=refresh_token", { refresh_token: refresh }));
      } catch (error) {
        if (error instanceof ExpiredSession) {
          // A new email sign-in must still confirm any failed revocations.
          if (paused.size) persist(null);
          else store.save(null);
          refresh = access = null;
          state = { signedIn: false, rows: [] };
        }
        throw error;
      }
    }
    if (action === "claim") {
      await post("/rest/v1/rpc/claim_username", { p_username: String(value).trim() }, access);
      action = "sync";
    }
    if (!actions.has(action)) throw new FriendError("Unknown Friends action.");
    const args = { p_action: action };
    if (action === "send") args.p_username = String(value).trim();
    else if (value && !["sync", "stop"].includes(action)) args.p_id = value;
    if (paused.size && grants.has(action)) throw new FriendError("Finish revoking access before sharing again.");
    if (!paused.size && (grants.has(action) || state.rows.some(r => r.incoming && grants.has(r.status)))) {
      args.p_presence = presence.read();
    }
    const result = await post("/rest/v1/rpc/friend_sync", args, access);
    state = { signedIn: true, username: result.username, rows: result.rows };
    const previousSize = paused.size;
    for (const id of paused) {
      if (!state.rows.some(row => row.incoming && grants.has(row.status) &&
          (id === "all" || row.id === id))) paused.delete(id);
    }
    if (paused.size !== previousSize && !logout) persist(refresh);
    if (paused.size) state.error = "Publishing paused. Retry revoking access or stop all sharing.";
    if (logout) {
      store.save(null);
      refresh = access = null;
      state = { signedIn: false, rows: [] };
    }
    return state;
  }

  // Serialize token rotation, heartbeats and permission changes.
  return (action = "sync", value) => {
    queue = queue.then(() => run(action, value)).catch(error => ({
      ...state,
      signedIn: state.signedIn || !!refresh,
      awaitingSync: !!refresh && !state.signedIn,
      codeSent: !!email,
      pendingEmail: email || null,
      rows: state.rows.map(row => ({ ...row, live: null })),
      paused: paused.size > 0,
      error: paused.size && state.signedIn
        ? "Publishing paused. Refresh to confirm access or retry stopping sharing."
        : error instanceof FriendError ? error.message : "Friends connection failed. Refresh to verify sharing.",
    }));
    return queue;
  };
}

module.exports = { createFriends, createPresence, sessionStore };
