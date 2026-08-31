import { defineConfig } from "vite-plus/pack";

export default defineConfig({
  entry: "src/index.ts",
  platform: "node",
  format: "esm",
  dts: {
    tsgo: true,
  },
  clean: true,
});
