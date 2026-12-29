#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createReadStream } from "node:fs";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

function asset(fileName) {
  const file = path.join(root, "dist", fileName);
  if (!fs.existsSync(file)) return null;
  const stat = fs.statSync(file);
  return {
    name: fileName,
    size: stat.size,
    path: file,
  };
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const buildMeta = JSON.parse(fs.readFileSync(path.join(root, "build", "channel-build.json"), "utf8"));
  const fingerprint = JSON.parse(
    fs.readFileSync(path.join(root, "dist-channel", "runtime-fingerprint.json"), "utf8"),
  );
  const version = pkg.version;
  const tag = "continuous";
  const base = `https://github.com/MatthewBento/mayhem-notes/releases/download/${tag}`;
  const portableName = `MayhemNotes-Portable-${version}.exe`;
  const setupName = `MayhemNotes-Setup-${version}.exe`;
  const bundleName = `MayhemNotes-bundle-${buildMeta.commit.slice(0, 7)}.zip`;
  const portable = asset(portableName);
  const setup = asset(setupName);
  const bundlePath = path.join(root, "dist-channel", "MayhemNotes-bundle.zip");
  if (!portable || !fs.existsSync(bundlePath)) {
    console.error("Missing portable exe or bundle zip.");
    process.exit(1);
  }
  const manifest = {
    schema: 1,
    version,
    build: buildMeta.build,
    commit: buildMeta.commit,
    builtAt: buildMeta.builtAt,
    runtimeFingerprint: fingerprint.sha256,
    portable: {
      name: portableName,
      url: `${base}/${portableName}`,
      size: portable.size,
      sha256: await sha256(portable.path),
    },
    bundle: {
      name: bundleName,
      url: `${base}/${bundleName}`,
      size: fs.statSync(bundlePath).size,
      sha256: await sha256(bundlePath),
    },
  };
  if (setup) {
    manifest.setup = {
      name: setupName,
      url: `${base}/${setupName}`,
      size: setup.size,
      sha256: await sha256(setup.path),
    };
  }
  const outDir = path.join(root, "dist-channel");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});