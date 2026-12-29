#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const TAG = "continuous";
const KEEP = Number(process.env.CHANNEL_BUNDLE_KEEP || 10);

const json = execFileSync("gh", ["release", "view", TAG, "--json", "assets"], { encoding: "utf8" });
const assets = JSON.parse(json).assets || [];
const bundles = assets
  .filter((asset) => /^MayhemNotes-bundle-[a-f0-9]{7}\.zip$/i.test(asset.name))
  .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

for (const asset of bundles.slice(KEEP)) {
  execFileSync("gh", ["release", "delete-asset", TAG, asset.name, "--yes"], { stdio: "inherit" });
}
console.log(`Kept ${Math.min(bundles.length, KEEP)} bundle assets, pruned ${Math.max(0, bundles.length - KEEP)}.`);