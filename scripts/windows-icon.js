"use strict";

const fs = require("fs");
const path = require("path");
const { NtExecutable, NtExecutableResource, Resource, Data } = require("resedit");

// Stamp only our unsigned Windows build. This avoids needing symlink privileges
// to unpack electron-builder's cross-platform signing tools.
module.exports = async function windowsIcon({electronPlatformName, appOutDir, packager}) {
  if (electronPlatformName !== "win32") return;
  const file = path.join(appOutDir, packager.appInfo.productFilename + ".exe");
  const exe = NtExecutable.from(fs.readFileSync(file));
  const resources = NtExecutableResource.from(exe);
  const source = path.join(__dirname, "../src/renderer/mayhem.ico");
  const images = Data.IconFile.from(fs.readFileSync(source)).icons.map(i=>i.data);
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, 1033, images);
  resources.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
};
