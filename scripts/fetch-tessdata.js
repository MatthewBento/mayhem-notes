"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");

const destDir = path.join(__dirname, "..", "bundled", "tessdata");
const dest = path.join(destDir, "eng.traineddata.gz");
const url = "https://github.com/naptha/tessdata/raw/gh-pages/4.0.0/eng.traineddata.gz";

if (fs.existsSync(dest) && fs.statSync(dest).size > 1000000) {
  console.log(`tessdata already at ${dest}`);
  process.exit(0);
}

fs.mkdirSync(destDir, { recursive: true });
const file = fs.createWriteStream(dest);

function get(target, redirects) {
  https
    .get(target, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        if (redirects > 5) throw new Error("Too many redirects");
        get(response.headers.location, redirects + 1);
        return;
      }
      if (response.statusCode !== 200) {
        throw new Error(`Tessdata download failed: ${response.statusCode}`);
      }
      response.pipe(file);
      file.on("finish", () => {
        file.close();
        console.log(`wrote ${dest}`);
      });
    })
    .on("error", (error) => {
      console.error(error);
      process.exit(1);
    });
}

get(url, 0);
