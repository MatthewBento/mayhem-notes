"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { app, desktopCapturer, screen, nativeImage } = require("electron");
const { resolveScan } = require("../shared/offerScan");
const { titleRegions, scaleRegion } = require("../shared/layout");
const { cardFrames } = require("../shared/cardFrames");
const { regionFingerprint, fingerprintsMatch, emptyOffer } = require("../shared/offerDetect");

let workerPromise = null;
let workerFailed = "";
let lastFingerprint = "";
let lastResult = null;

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

function warmWorker() {
  return getWorker().catch(() => null);
}

function captureSize(display) {
  const scale = display.scaleFactor || 1;
  const width = Math.round((display.size.width || display.bounds.width) * scale);
  const height = Math.round((display.size.height || display.bounds.height) * scale);
  const cap = 1920;
  if (width <= cap) return { width, height };
  const ratio = cap / width;
  return { width: cap, height: Math.max(1, Math.round(height * ratio)) };
}

async function captureGame(bounds, options = {}) {
  const display = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
  const size = options.thumbnailSize || captureSize(display);
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: size,
  });
  const source = sources.find((item) => String(item.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
  if (!source) throw new Error("No screen to read");
  if (!bounds) return source.thumbnail;
  const thumb = source.thumbnail.getSize();
  const sx = thumb.width / display.bounds.width;
  const sy = thumb.height / display.bounds.height;
  const crop = {
    x: Math.round((bounds.x - display.bounds.x) * sx),
    y: Math.round((bounds.y - display.bounds.y) * sy),
    width: Math.round(bounds.width * sx),
    height: Math.round(bounds.height * sy),
  };
  if (crop.x < 0 || crop.y < 0 || crop.x + crop.width > thumb.width || crop.y + crop.height > thumb.height) {
    throw new Error("Game must fit on one display");
  }
  return source.thumbnail.crop(crop);
}

async function scanRegions(worker, image, regions, pixelCoords = false) {
  const size = image.getSize();
  const slots = [];
  for (const rect of regions) {
    const region = pixelCoords ? rect : scaleRegion(rect, size.width, size.height);
    const cropped = image.crop(region);
    const input = cropped.resize({ height: 65, quality: "best" });
    const recognized = await worker.recognize(input.toPNG());
    const text = (recognized.data.text || "").replace(/\s+/g, " ").trim();
    slots.push({ text, confidence: recognized.data.confidence });
  }
  return slots;
}

function resetOfferCache() {
  lastFingerprint = "";
  lastResult = null;
}

async function readOfferFromImage(image, catalog, nudge, options = {}) {
  const size = image.getSize();
  const bitmap = image.toBitmap();
  const frame = cardFrames(bitmap, size.width, size.height);
  if (!frame) {
    resetOfferCache();
    return emptyOffer(null);
  }
  const fingerprint = regionFingerprint(bitmap, size.width, size.height, frame.regions);
  if (!options.force && fingerprintsMatch(lastFingerprint, fingerprint) && lastResult) {
    return { ...lastResult, frame, fingerprint, unchanged: true, present: true };
  }
  const worker = await getWorker();
  const primarySlots = await scanRegions(worker, image, frame.regions, true);
  let detected = resolveScan(primarySlots, catalog);
  if (!detected.confident) {
    const compactRegions = titleRegions(nudge).map(r => ({ ...r, y: r.y - 87, height: 36 }));
    const compact = resolveScan(await scanRegions(worker, image, compactRegions), catalog);
    if (compact.confident) detected = compact;
  }
  const result = {
    ...detected,
    frame,
    fingerprint,
    present: true,
    unchanged: false,
  };
  lastFingerprint = fingerprint;
  lastResult = result;
  return result;
}

async function readOfferFromScreen(catalog, nudge, bounds) {
  const image = await captureGame(bounds);
  return readOfferFromImage(image, catalog, nudge);
}

async function readOfferFromPng(file, catalog, nudge) {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new Error(`Could not read ${file}`);
  return readOfferFromImage(image, catalog, nudge, { force: true });
}

module.exports = {
  captureGame,
  captureSize,
  readOfferFromScreen,
  readOfferFromPng,
  readOfferFromImage,
  getWorker,
  warmWorker,
  resetOfferCache,
};
