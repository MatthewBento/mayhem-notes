#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const build = Number(process.argv[2]);
const commit = String(process.argv[3] || "").trim();
if (!Number.isFinite(build)) {
  console.error("usage: write-channel-build.mjs <build> <commit>");
  process.exit(1);
}
const out = {
  version: pkg.version,
  build,
  commit: commit.toLowerCase(),
  builtAt: new Date().toISOString(),
};
fs.mkdirSync(path.join(root, "build"), { recursive: true });
fs.writeFileSync(path.join(root, "build", "channel-build.json"), JSON.stringify(out));
console.log(JSON.stringify(out));