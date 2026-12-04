import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite-plus";

export default defineConfig(({ mode }) => {
  const { DAIJOB_API_URL } = loadEnv(mode, process.cwd(), "DAIJOB_");

  return {
    plugins: [tailwindcss()],
    server: {
      host: "127.0.0.1",
      proxy: {
        "/api": { target: DAIJOB_API_URL || "http://127.0.0.1:4318", changeOrigin: true },
      },
    },
  };
});
