import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  // Built for GitHub Pages at /StenfeldDwarvenChess/ (see
  // .github/workflows/deploy.yml). The dev server stays at / so the
  // CodeSandbox preview works unchanged.
  base: command === "build" ? "/StenfeldDwarvenChess/" : "/",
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
