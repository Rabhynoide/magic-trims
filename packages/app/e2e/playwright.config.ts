import { defineConfig } from "@playwright/test";

// Les tests lancent l'appli Electron construite : `npm run build -w @magic-trims/app` d'abord,
// puis `npm run e2e -w @magic-trims/app` (sous Linux : `xvfb-run -a npm run e2e …`).
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 60_000,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "../e2e-resultats",
  use: { trace: "off" },
});
