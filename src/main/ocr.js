"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { app, desktopCapturer, screen, nativeImage } = require("electron");
const { matchAugmentName } = require("../shared/matchName");
const { titleRegions, scaleRegion } = require("../shared/layout");

let workerPromise = null;
let workerFailed = "";

function nodeModules(...parts) {
  const unpacked = path.join(process.resourcesPath || "", "app.asar.unpacked", "node_modules", ...parts);
  if (fs.existsSync(unpacked)) return unpacked;
  return path.join(__dirname, "..", "..", "node_modules", ...parts);
}

function langPath() {
  const packaged = path.join(process.resourcesPath || "", "tessdata");
  if (fs.existsSync(path.join(packaged, "eng.traineddata.gz"))) return packaged;
  const bundled = path.join(__dirname, "..", "..", "bundled", "tessdata");
  if (fs.existsSync(path.join(bundled, "eng.traineddata.gz"))) return bundled;
  return undefined;
}

function ensureLanguage(cachePath) {
  const dest = path.join(cachePath, "eng.traineddata");
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000000) return;
  const gzip = path.join(langPath() || "", "eng.traineddata.gz");
  if (!fs.existsSync(gzip)) return;
  fs.mkdirSync(cachePath, { recursive: true });
  fs.writeFileSync(dest, zlib.gunzipSync(fs.readFileSync(gzip)));
}

async function getWorker() {
  if (workerFailed) throw new Error(workerFailed);
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = require("tesseract.js");
      const cachePath = path.join(app.getPath("userData"), "tesscache");
      fs.mkdirSync(cachePath, { recursive: true });
      ensureLanguage(cachePath);
      const options = { cachePath };
      // langPath hangs inside Electron. The language file is unpacked into cachePath instead.
      // A packaged app has to point the worker at the unpacked copy, outside app.asar.
      if (app.isPackaged) {
        options.workerPath = nodeModules("tesseract.js", "src", "worker-script", "node", "index.js");
        const core = nodeModules("tesseract.js-core", "tesseract-core.wasm.js");
        if (fs.existsSync(core)) options.corePath = core;
      }
      return createWorker("eng", 1, options);
    })().catch((error) => {
      workerPromise = null;
      workerFailed = error.message || String(error);
      throw error;
    });
  }
  return workerPromise;
}

async function capturePrimary() {
  const display = screen.getPrimaryDisplay();
  const width = Math.round(display.size.width * display.scaleFactor);
  const height = Math.round(display.size.height * display.scaleFactor);
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width, height },
  });
  const source = sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
  if (!source) throw new Error("No screen to read");
  return { image: source.thumbnail, width, height };
}

async function readOfferFromImage(image, catalog, nudge) {
  const size = image.getSize();
  const worker = await getWorker();
  const regions = titleRegions(nudge).map((region) => scaleRegion(region, size.width, size.height));
  const slots = [];
  for (const region of regions) {
    const cropped = image.crop(region);
    const recognized = await worker.recognize(cropped.toPNG());
    const text = (recognized.data.text || "").replace(/\s+/g, " ").trim();
    const match = matchAugmentName(text, catalog);
    slots.push({
      text,
      augmentId: match ? match.augmentId : "",
      name: match ? match.name : "",
    });
  }
  const recognized = slots.filter((slot) => slot.augmentId);
  return {
    slots,
    confident: recognized.length >= 2,
  };
}

async function readOfferFromScreen(catalog, nudge) {
  const shot = await capturePrimary();
  return readOfferFromImage(shot.image, catalog, nudge);
}

async function readOfferFromPng(file, catalog, nudge) {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new Error(`Could not read ${file}`);
  return readOfferFromImage(image, catalog, nudge);
}

module.exports = {
  readOfferFromScreen,
  readOfferFromPng,
  getWorker,
};
