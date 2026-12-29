#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, "dist-channel");
const bundleZip = path.join(outDir, "MayhemNotes-bundle.zip");

fs.mkdirSync(outDir, { recursive: true });
const staging = path.join(outDir, "bundle-staging");
fs.rmSync(staging, { recursive: true, force: true });
fs.mkdirSync(staging, { recursive: true });

for (const rel of [
  "src/main",
  "src/shared",
  "src/renderer",
  "bundled",
  "fixtures",
  "build/channel-build.json",
  "package.json",
]) {
  const src = path.join(root, rel);
  if (!fs.existsSync(src)) {
    console.error(`Missing bundle input: ${rel}`);
    process.exit(1);
  }
  const dest = path.join(staging, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

if (process.platform === "win32") {
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${staging.replace(/'/g, "''")}\\*' -DestinationPath '${bundleZip.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: "inherit" },
  );
} else {
  execFileSync("zip", ["-qr", bundleZip, "."], { cwd: staging, stdio: "inherit" });
}

fs.rmSync(staging, { recursive: true, force: true });
console.log(`Wrote ${bundleZip}`);