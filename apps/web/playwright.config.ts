import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  outputDir: fileURLToPath(new URL("../../test-results/playwright", import.meta.url)),
  globalSetup: "./e2e/start-services.mjs",
  workers: 1,
  ...(process.env.CI && { timeout: 60_000, expect: { timeout: 10_000 } }),
  use: {
    channel: "msedge",
  },
});
