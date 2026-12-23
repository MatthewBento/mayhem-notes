import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  root: path.join(rootDir, "src/renderer/desktop-app"),
  publicDir: false,
  build: {
    outDir: path.join(rootDir, "src/renderer/dist"),
    emptyOutDir: true,
    assetsDir: "assets",
    sourcemap: false,
  },
  resolve: {
    alias: {
      "@shared": path.join(rootDir, "src/shared"),
    },
  },
});
