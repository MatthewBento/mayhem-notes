"use strict";

const UPDATE_ONLY_ARGS = new Set(["--watch-start", "--confirm-start", "--screenshot"]);

function sanitizeRelaunchArgs(argv) {
  const out = [];
  const list = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < list.length; i++) {
    const arg = String(list[i]);
    if (UPDATE_ONLY_ARGS.has(arg)) {
      if (arg === "--screenshot" || arg === "--confirm-start" || arg === "--watch-start") i++;
      continue;
    }
    if (arg.startsWith("--watch-start=") || arg.startsWith("--confirm-start=")) continue;
    if (arg.startsWith("--screenshot=")) continue;
    out.push(arg);
  }
  return out;
}

function scrubEphemeralEnv(env = process.env) {
  const next = { ...env };
  delete next.MAYHEM_SMOKE_ASYNC_FAIL;
  return next;
}

module.exports = { sanitizeRelaunchArgs, scrubEphemeralEnv, UPDATE_ONLY_ARGS };