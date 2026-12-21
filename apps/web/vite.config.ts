import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv, type Plugin } from "vite-plus";
import { makeSite, root } from "../../tools/docs/site.ts";
import packageInfo from "./package.json" with { type: "json" };

function handbook(): Plugin {
  return {
    name: "daijob-handbook",
    generateBundle() {
      for (const [path, source] of makeSite(packageInfo.version)) {
        this.emitFile({ type: "asset", fileName: "docs/" + path, source });
      }
    },
    configureServer(server) {
      let files: ReturnType<typeof makeSite> | undefined;
      server.watcher.add([root + "/docs", root + "/tools/docs", root + "/CHANGELOG.md"]);
      server.watcher.on("all", () => {
        files = undefined;
      });
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0];
        if (path === "/docs") {
          res.writeHead(302, { Location: "/docs/" }).end();
          return;
        }
        if (!path?.startsWith("/docs/")) return next();
        const name = path.slice(6) || "index.html";
        files ??= makeSite(packageInfo.version);
        const file = files.get(name);
        if (file === undefined) {
          res.writeHead(404).end();
          return;
        }
        const types: Record<string, string> = {
          html: "text/html; charset=utf-8",
          js: "text/javascript; charset=utf-8",
          css: "text/css",
          svg: "image/svg+xml",
          png: "image/png",
        };
        res.setHeader(
          "Content-Type",
          types[name.split(".").pop() ?? ""] ?? "application/octet-stream",
        );
        res.end(file);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const { DAIJOB_API_URL } = loadEnv(mode, process.cwd(), "DAIJOB_");

  return {
    plugins: [tailwindcss(), handbook()],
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
