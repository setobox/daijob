import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  outputDir: fileURLToPath(new URL("../../test-results/w0.3-playwright", import.meta.url)),
  globalSetup: "./e2e/start-services.mjs",
  workers: 1,
  use: {
    channel: "msedge",
  },
});
