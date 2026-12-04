import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/main.ts"],
    dts: false,
    format: "esm",
    platform: "node",
    target: "node22",
    outExtensions: () => ({ js: ".mjs" }),
  },
});
