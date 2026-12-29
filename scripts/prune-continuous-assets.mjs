#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const TAG = "continuous";
const KEEP = Number(process.env.CHANNEL_BUNDLE_KEEP || 10);
const repo = process.env.GITHUB_REPOSITORY;

const json = execFileSync("gh", ["release", "view", TAG, "--json", "assets"], { encoding: "utf8" });
const assets = JSON.parse(json).assets || [];
const bundles = assets
  .filter((asset) => /^MayhemNotes-bundle-[a-f0-9]{7}\.zip$/i.test(asset.name))
  .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

for (const asset of bundles.slice(KEEP)) {
  if (repo) {
    execFileSync("gh", ["api", "-X", "DELETE", `/repos/${repo}/releases/assets/${asset.id}`], { stdio: "inherit" });
  }
}
console.log(`Kept ${Math.min(bundles.length, KEEP)} bundle assets, pruned ${Math.max(0, bundles.length - KEEP)}.`);