import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: "http://127.0.0.1:4397",
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node tools/e2e-server.mjs",
    url: "http://127.0.0.1:4397/api/health",
    reuseExistingServer: false,
    timeout: 30000,
  },
});
