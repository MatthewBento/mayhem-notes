#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export function extractZip(zipPath, dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (process.platform === "win32") {
    execFileSync("tar", ["-xf", zipPath, "-C", dest], { stdio: "inherit" });
    return;
  }
  execFileSync("unzip", ["-oq", zipPath, "-d", dest], { stdio: "inherit" });
}

export function createZip(sourceDir, zipPath) {
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  if (process.platform === "win32") {
    execFileSync("tar", ["-acf", zipPath, "-C", sourceDir, "."], { stdio: "inherit" });
    return;
  }
  execFileSync("zip", ["-qr", zipPath, "."], { cwd: sourceDir, stdio: "inherit" });
}