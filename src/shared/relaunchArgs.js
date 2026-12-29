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

module.exports = { sanitizeRelaunchArgs, UPDATE_ONLY_ARGS };