#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const TAG = "continuous";
const KEEP = Number(process.env.CHANNEL_BUNDLE_KEEP || 10);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const manifestPath = path.join(root, "dist-channel", "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const protectedNames = new Set(
  [manifest.setup?.name, manifest.portable?.name, manifest.bundle?.name].filter(Boolean),
);

const json = execFileSync("gh", ["release", "view", TAG, "--json", "assets"], { encoding: "utf8" });
const assets = JSON.parse(json).assets || [];

function prune(pattern) {
  const matches = assets
    .filter((asset) => pattern.test(asset.name))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  for (const asset of matches.slice(KEEP)) {
    if (protectedNames.has(asset.name)) continue;
    execFileSync("gh", ["release", "delete-asset", TAG, asset.name, "--yes"], { stdio: "inherit" });
  }
  const kept = Math.min(matches.length, KEEP);
  console.log(`Kept ${kept} assets matching ${pattern}, pruned ${Math.max(0, matches.length - kept)}.`);
}

prune(/^MayhemNotes-bundle-[a-f0-9]{7}\.zip$/i);
prune(/^MayhemNotes-Portable-.*-[a-f0-9]{7}\.exe$/i);
prune(/^MayhemNotes-Setup-.*-[a-f0-9]{7}\.exe$/i);
