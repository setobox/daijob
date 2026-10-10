import { defineConfig } from "vite-plus";
export default defineConfig({
  pack: {
    entry: ["src/index.tsx"],
    format: "esm",
    platform: "node",
    target: "node22",
    outExtensions: () => ({ js: ".mjs" }),
  },
});
