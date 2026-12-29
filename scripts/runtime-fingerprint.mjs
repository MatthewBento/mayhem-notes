#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fp = require(path.join(root, "src/shared/runtimeFingerprint.js"));
const meta = JSON.parse(fs.readFileSync(path.join(root, "build", "channel-build.json"), "utf8"));
const sha256 = meta.runtimeFingerprint || fp.computeRuntimeFingerprint(root);
const out = { sha256, inputs: fp.runtimeFingerprintInputs(root) };
const outDir = path.join(root, "dist-channel");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "runtime-fingerprint.json"), JSON.stringify(out, null, 2));
console.log(sha256);