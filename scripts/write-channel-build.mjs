#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { computeRuntimeFingerprint, readElectronVersion } = require(
  path.join(root, "src/shared/runtimeFingerprint.js"),
);

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const build = Number(process.argv[2]);
const commit = String(process.argv[3] || "").trim().toLowerCase();
if (!Number.isFinite(build)) {
  console.error("usage: write-channel-build.mjs <build> <commit>");
  process.exit(1);
}
const runtimeFingerprint = computeRuntimeFingerprint(root);
const out = {
  version: pkg.version,
  build,
  commit,
  builtAt: new Date().toISOString(),
  electronVersion: readElectronVersion(root),
  runtimeFingerprint,
};
fs.mkdirSync(path.join(root, "build"), { recursive: true });
fs.writeFileSync(path.join(root, "build", "channel-build.json"), JSON.stringify(out));
console.log(JSON.stringify(out));