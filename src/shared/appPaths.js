"use strict";

const path = require("path");

function packagedRoot() {
  return process.env.MAYHEM_PACKAGED_ROOT || path.join(__dirname, "..", "..");
}

function appRoot() {
  return process.env.MAYHEM_APP_ROOT || packagedRoot();
}

function channelDir(userData) {
  return path.join(userData, "code-channel");
}

module.exports = {
  packagedRoot,
  appRoot,
  channelDir,
};