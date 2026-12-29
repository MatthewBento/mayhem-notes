"use strict";

const Module = require("module");
const path = require("path");
const fs = require("fs");

function wirePackagedModules(packagedRoot) {
  const nodeModules = path.join(packagedRoot, "node_modules");
  if (!fs.existsSync(nodeModules)) return;
  const roots = [nodeModules];
  if (!Module.globalPaths.includes(nodeModules)) {
    Module.globalPaths.push(nodeModules);
  }
  const original = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith(".") || path.isAbsolute(request)) {
      return original.call(this, request, parent, isMain, options);
    }
    for (const root of roots) {
      try {
        return original.call(
          this,
          request,
          parent,
          isMain,
          { ...(options || {}), paths: [root, ...((options && options.paths) || [])] },
        );
      } catch (_error) {
        /* try next */
      }
    }
    return original.call(this, request, parent, isMain, options);
  };
}

function verifyBareSpecifier(specifier, packagedRoot) {
  const nodeModules = path.join(packagedRoot, "node_modules");
  const original = Module._resolveFilename;
  return original.call(Module, specifier, { paths: [nodeModules] }, false, { paths: [nodeModules] });
}

module.exports = {
  wirePackagedModules,
  verifyBareSpecifier,
};