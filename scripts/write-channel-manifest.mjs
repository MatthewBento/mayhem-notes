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

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const buildMeta = JSON.parse(fs.readFileSync(path.join(root, "build", "channel-build.json"), "utf8"));
  const version = pkg.version;
  const tag = "continuous";
  const base = `https://github.com/MatthewBento/mayhem-notes/releases/download/${tag}`;
  const commit7 = buildMeta.commit.slice(0, 7);
  const outDir = path.join(root, "dist-channel");
  async function stage(source) {
    const { name: stem, ext } = path.parse(source);
    const name = `${stem}-${commit7}${ext}`;
    const target = path.join(outDir, name);
    fs.copyFileSync(source, target);
    const size = fs.statSync(target).size;
    if (!size) throw new Error(`Empty channel asset: ${name}`);
    return { name, url: `${base}/${name}`, size, sha256: await sha256(target) };
  }
  const [setup, portable, bundle] = await Promise.all([
    stage(path.join(root, "dist", `MayhemNotes-Setup-${version}.exe`)),
    stage(path.join(root, "dist", `MayhemNotes-Portable-${version}.exe`)),
    stage(path.join(outDir, "MayhemNotes-bundle.zip")),
  ]);
  const manifest = {
    schema: 1,
    version,
    build: buildMeta.build,
    commit: buildMeta.commit,
    builtAt: buildMeta.builtAt,
    runtimeFingerprint: String(buildMeta.runtimeFingerprint || "").toLowerCase(),
    setup,
    portable,
    bundle,
  };
  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});