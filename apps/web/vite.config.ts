import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite-plus";

export default defineConfig(({ mode }) => {
  const { DAIJOB_API_URL } = loadEnv(mode, process.cwd(), "DAIJOB_");

  return {
    plugins: [tailwindcss()],
    build: {
      // Served from 127.0.0.1, so a larger first chunk costs little. Keep the
      // framework in its own chunk so app updates do not invalidate it.
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          manualChunks: (id: string) =>
            /node_modules\/(react|react-dom|scheduler|react-router)\//.test(id)
              ? "framework"
              : undefined,
        },
      },
    },
    server: {
      host: "127.0.0.1",
      proxy: {
        "/api": { target: DAIJOB_API_URL || "http://127.0.0.1:4318", changeOrigin: true },
      },
    },
  };
});
