import { resolve } from "node:path";
import { ProfileStore, type ProviderStream } from "@daijob/core";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { dataDirectoryId } from "./data-dir.ts";
import { errorResponse } from "./errors.ts";
import { healthRoutes } from "./routes/health.ts";
import { agentRoutes, type ModelDiscoverer } from "./routes/agent.ts";
import { jobRoutes } from "./routes/jobs.ts";
import { profileRoutes } from "./routes/profile.ts";
import { importRoutes } from "./routes/imports.ts";
import { providerRoutes } from "./routes/provider.ts";
import { resumeRoutes } from "./routes/resumes.ts";
import { AgentSettingsStore } from "./ai/agent-store.ts";

export function createApp(options: {
  dataDir: string;
  staticDir?: string;
  createStore?: (dataDir: string) => ProfileStore;
  providerStream?: ProviderStream;
  discoverModels?: ModelDiscoverer;
}) {
  const app = new Hono<{ Bindings: { port: number | undefined } }>();
  const createStore = options.createStore ?? ((dataDir) => new ProfileStore(dataDir));
  const agentStore = new AgentSettingsStore(options.dataDir);
  let store: ProfileStore | undefined;
  let isClosed = false;

  function getStore() {
    if (isClosed) throw new Error("应用已关闭");
    store ??= createStore(options.dataDir);
    return store;
  }

  app.use("*", async (context, next) => {
    const host = context.req.header("host");
    const match = /^(?:127\.0\.0\.1|localhost):([1-9][0-9]{0,4})$/i.exec(host ?? "");
    const port = Number(match?.[1]);
    const listeningPort = context.env?.port;
    if (!match || port > 65_535 || (listeningPort !== undefined && listeningPort !== port)) {
      return errorResponse(context, "INVALID_HOST");
    }
    try {
      await next();
    } catch {
      // Hono 的 onError 仅处理 Error 实例。
      return errorResponse(context, "INTERNAL_ERROR");
    }
  });

  app.onError((_error, context) => errorResponse(context, "INTERNAL_ERROR"));
  app.notFound((context) => errorResponse(context, "NOT_FOUND"));

  app.route("/api", healthRoutes(dataDirectoryId(options.dataDir)));
  app.route("/api", profileRoutes(getStore));
  app.route("/api", jobRoutes(getStore, options.dataDir, agentStore));
  const imports = importRoutes(getStore, options.providerStream);
  app.route("/api", imports);
  app.route("/api", providerRoutes(getStore));
  app.route("/api", agentRoutes(getStore, agentStore, options.discoverModels));
  app.route("/api", resumeRoutes(getStore, options.dataDir, agentStore));

  if (options.staticDir !== undefined) {
    const root = resolve(options.staticDir);
    app.get("/docs", (context) => context.redirect("/docs/"));
    app.get("/docs/*", serveStatic({ root }), (context) =>
      context.html(
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>未找到文档 · Daijob</title><p>未找到这篇文档。<a href="/docs/index.html">返回使用手册</a></p></html>',
        404,
      ),
    );
    app.get(
      "*",
      (context, next) => {
        const path = context.req.path;
        if (path === "/api" || path.startsWith("/api/")) return context.notFound();
        return next();
      },
      serveStatic({ root }),
      serveStatic({ root, path: "index.html" }),
    );
  }

  return Object.assign(app, {
    close() {
      if (isClosed) return;
      isClosed = true;
      imports.close();
      store?.close();
      store = undefined;
    },
  });
}
