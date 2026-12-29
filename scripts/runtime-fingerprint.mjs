#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const electronPkg = JSON.parse(
  fs.readFileSync(path.join(root, "node_modules", "electron", "package.json"), "utf8"),
);
const parts = [pkg.version, `electron:${electronPkg.version}`];
const helper = path.join(root, "build", "GameWindow.exe");
if (fs.existsSync(helper)) {
  const stat = fs.statSync(helper);
  parts.push(`gamewindow:${stat.size}:${Math.floor(stat.mtimeMs)}`);
}
const sha256 = crypto.createHash("sha256").update(parts.join("|")).digest("hex");
const out = { sha256, parts };
const outDir = path.join(root, "dist-channel");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "runtime-fingerprint.json"), JSON.stringify(out, null, 2));
console.log(sha256);