import { defineConfig } from "vite-plus";
import vue from "@vitejs/plugin-vue";
import UnoCSS from "unocss/vite";
import { readFileSync } from "node:fs";
const metadata: unknown = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
if (
  !metadata ||
  typeof metadata !== "object" ||
  !("version" in metadata) ||
  typeof metadata.version !== "string"
)
  throw new Error("项目版本元数据无效");
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(metadata.version) },
  plugins: [vue(), UnoCSS()],
  server: {
    host: "127.0.0.1",
    port: 5177,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:4317" },
  },
});
