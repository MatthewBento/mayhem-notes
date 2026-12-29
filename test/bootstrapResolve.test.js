"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { wirePackagedModules, verifyBareSpecifier } = require("../src/shared/bootstrapResolve");

const root = path.join(__dirname, "..");

test("bundled code paths can resolve production dependencies from packaged node_modules", () => {
  wirePackagedModules(root);
  const resolved = verifyBareSpecifier("tesseract.js", root);
  assert.ok(resolved.includes("tesseract.js"));
});