#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { rolldown } = require("rolldown");

const root = path.join(__dirname, "..");
const outDir = process.argv[2] || path.join("/opt/cursor/artifacts");
const styles = fs.readFileSync(path.join(root, "src/renderer/desktop-app/styles.css"), "utf8");

async function loadChampionOffer() {
  const bundle = await rolldown({
    input: path.join(root, "src/renderer/desktop-app/App.jsx"),
    platform: "node",
    external: [/^react($|\/)/, "lucide-react"],
    plugins: [{
      name: "expose-champion-offer",
      transform(code, id) {
        if (id.endsWith("App.jsx")) return `${code}\nexport { ChampionOffer };`;
      },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: "cjs", exports: "named" });
    const mod = { exports: {} };
    new Function("module", "exports", "require", output[0].code)(mod, mod.exports, require);
    return mod.exports.ChampionOffer;
  } finally {
    await bundle.close();
  }
}

function shell(body, label) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
:root { --color-line: rgba(255,255,255,0.08); --color-gold: #e5b858; --color-gold-soft: rgba(229,184,88,0.12); }
body { margin: 0; background: #0b1014; font-family: system-ui, sans-serif; color: #eef2f6; }
.preview-shell { max-width: 720px; margin: 24px auto; padding: 0 16px; }
.preview-shell.narrow { max-width: 380px; }
${styles}
</style></head><body>
<div class="preview-shell"><p style="font-size:12px;color:#6d7684;margin:0 0 10px">${label} (wide)</p>${body}</div>
<div class="preview-shell narrow" style="margin-top:28px"><p style="font-size:12px;color:#6d7684;margin:0 0 10px">${label} (narrow)</p>${body}</div>
<p class="guide-empty-muted" style="margin-top:16px">No verified build available for this champion.</p>
</body></html>`;
}

async function main() {
  const ChampionOffer = await loadChampionOffer();
  fs.mkdirSync(outDir, { recursive: true });
  const samples = [
    {
      file: "champion-offer-2-choices.html",
      label: "2 choices",
      offer: {
        key: "preview-2",
        champions: [
          { numericId: 86, championId: "Garen", name: "Garen", winRateLabel: "45.70%", tierLabel: "C" },
          { numericId: 99, championId: "Lux", name: "Lux", winRateLabel: "49.02%", tierLabel: "B", best: true },
        ],
      },
    },
    {
      file: "champion-offer-3-choices.html",
      label: "3 choices",
      offer: {
        key: "preview-3",
        champions: [
          { numericId: 86, championId: "Garen", name: "Garen", winRateLabel: "45.70%", tierLabel: "C" },
          { numericId: 99, championId: "Lux", name: "Lux", winRateLabel: "49.02%", tierLabel: "B" },
          { numericId: 157, championId: "Yasuo", name: "Yasuo", winRateLabel: "47.10%", tierLabel: "B", best: true },
        ],
      },
    },
  ];
  for (const sample of samples) {
    const body = renderToStaticMarkup(createElement(ChampionOffer, { offer: sample.offer }));
    const htmlPath = path.join(outDir, sample.file);
    fs.writeFileSync(htmlPath, shell(body, sample.label));
    console.log("Wrote", htmlPath);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});