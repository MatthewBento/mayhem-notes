"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { app, desktopCapturer, screen, nativeImage } = require("electron");
const { resolveScan } = require("../shared/offerScan");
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
      const options = { cachePath, errorHandler: error => console.warn("OCR worker:", error) };
      // langPath hangs inside Electron. The language file is unpacked into cachePath instead.
      // A packaged app has to point the worker at the unpacked copy, outside app.asar.
      if (app.isPackaged) {
        options.workerPath = nodeModules("tesseract.js", "src", "worker-script", "node", "index.js");
        // Verify the actual unpacked dependency tree before spawning a worker.
        const workerRequire = require("module").createRequire(options.workerPath);
        workerRequire.resolve("node-fetch");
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

async function captureGame(bounds) {
  const display = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
  const width = Math.round(display.size.width * display.scaleFactor);
  const height = Math.round(display.size.height * display.scaleFactor);
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width, height },
  });
  const source = sources.find((item) => String(item.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
  if (!source) throw new Error("No screen to read");
  if (!bounds) return source.thumbnail;
  const size = source.thumbnail.getSize();
  const sx = size.width / display.bounds.width;
  const sy = size.height / display.bounds.height;
  const crop = {
    x: Math.round((bounds.x - display.bounds.x) * sx),
    y: Math.round((bounds.y - display.bounds.y) * sy),
    width: Math.round(bounds.width * sx),
    height: Math.round(bounds.height * sy),
  };
  if (crop.x < 0 || crop.y < 0 || crop.x + crop.width > size.width || crop.y + crop.height > size.height) {
    throw new Error("Game must fit on one display");
  }
  return source.thumbnail.crop(crop);
}

async function readOfferFromImage(image, catalog, nudge) {
  const size = image.getSize();
  const worker = await getWorker();
  async function scan(regions, pixelCoords = false) {
    const slots = [];
    for (const rect of regions) {
      const region = pixelCoords ? rect : scaleRegion(rect, size.width, size.height);
      const cropped = image.crop(region);
      const input = pixelCoords ? cropped.resize({ height: 65, quality: "best" }) : cropped;
      const recognized = await worker.recognize(input.toPNG());
      const text = (recognized.data.text || "").replace(/\s+/g, " ").trim();
      slots.push({ text, confidence: recognized.data.confidence });
    }
    return resolveScan(slots, catalog);
  }
  const frame = require("../shared/cardFrames").cardFrames(image.toBitmap(), size.width, size.height);
  if (frame) {
    const detected = await scan(frame.regions, true);
    if (detected.confident) return { ...detected, frame };
  }
  const regions = titleRegions(nudge);
  const primary = await scan(regions);
  if (primary.confident) return primary;
  // A compact card layout puts the title just below the icon.
  const compact = await scan(regions.map(r => ({ ...r, y: r.y - 87, height: 36 })));
  return compact.confident ? compact : primary;
}

async function readOfferFromScreen(catalog, nudge, bounds) {
  const image = await captureGame(bounds);
  return readOfferFromImage(image, catalog, nudge);
}

async function readOfferFromPng(file, catalog, nudge) {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new Error(`Could not read ${file}`);
  return readOfferFromImage(image, catalog, nudge);
}

module.exports = {
  captureGame,
  readOfferFromScreen,
  readOfferFromPng,
  getWorker,
};
