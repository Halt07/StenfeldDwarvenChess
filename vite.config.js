import { defineConfig } from "vite";
import { mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { MODES } from "./src/rules.js";

// Each game mode but Standard is played at its own address, e.g.
// /StenfeldDwarvenChess/Endless (the game reads the mode from it). The dev
// server and preview already serve the game page for such addresses; for
// GitHub Pages, the build puts a copy of the page in a folder per mode.
const modePages = {
  name: "mode-pages",
  apply: "build",
  writeBundle({ dir }) {
    for (const [key, { name }] of Object.entries(MODES)) {
      if (key === "standard") continue;
      mkdirSync(join(dir, name), { recursive: true });
      copyFileSync(join(dir, "index.html"), join(dir, name, "index.html"));
    }
  },
};

export default defineConfig(({ command, isPreview }) => ({
  // Built for GitHub Pages at /StenfeldDwarvenChess/ (see
  // .github/workflows/deploy.yml), and previewed there too (pnpm preview
  // counts as "serve", not "build"). The dev server stays at / so the
  // CodeSandbox preview works unchanged.
  base: command === "build" || isPreview ? "/StenfeldDwarvenChess/" : "/",
  plugins: [modePages],
  build: {
    chunkSizeWarningLimit: 700, // p5 alone is ~600 kB minified
    // The game, and the Rules & Strategy Guide
    rollupOptions: {
      input: { main: "index.html", guide: "guide.html" },
    },
  },
  server: {
    port: 1234, // the port CodeSandbox previews (.codesandbox/tasks.json)
    strictPort: true,
  },
}));
