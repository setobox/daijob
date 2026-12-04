import { defineConfig } from "vite-plus";
export default defineConfig({
  pack: {
    entry: ["src/index.ts", "src/schema.ts"],
    dts: false,
    format: "esm",
    platform: "node",
    target: "node22",
    outExtensions: () => ({ js: ".mjs" }),
  },
});
