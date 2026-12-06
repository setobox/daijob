import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite-plus";
import { startServer } from "../../server/dist/main.mjs";
import { seedFacts } from "./seed-facts.mjs";
import { importProvider, seedImports } from "./import-provider.mjs";

async function startPair(seed, providerStream) {
  const testHome = await mkdtemp(join(tmpdir(), "daijob-web-"));
  let api;
  let web;

  async function stopServices() {
    try {
      await web?.close();
    } finally {
      try {
        await api?.close();
      } finally {
        await rm(testHome, { recursive: true, force: true });
      }
    }
  }

  try {
    seed?.(testHome);
    const previousHome = process.env.DAIJOB_HOME;
    process.env.DAIJOB_HOME = testHome;
    try {
      api = await startServer({ port: 0, ...(providerStream && { providerStream }) });
    } finally {
      if (previousHome === undefined) delete process.env.DAIJOB_HOME;
      else process.env.DAIJOB_HOME = previousHome;
    }

    // 在同一进程关闭两个服务，避免 Windows 上清理子进程时依赖 taskkill。
    web = await createServer({
      root: fileURLToPath(new URL("../", import.meta.url)),
      server: { port: 0, proxy: { "/api": { target: api.url, changeOrigin: true } } },
    });
    await web.listen();
    const url = web.resolvedUrls?.local.at(0);
    if (!url) throw new Error("无法获取 Web 测试地址");
    return { url, stopServices };
  } catch (error) {
    await stopServices();
    throw error;
  }
}

export default async function startServices() {
  const services = [];
  async function stopServices() {
    const results = await Promise.allSettled(services.map((service) => service.stopServices()));
    const failure = results.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
  }
  try {
    const empty = await startPair();
    services.push(empty);
    const facts = await startPair(seedFacts);
    services.push(facts);
    const imports = await startPair(seedImports, importProvider);
    services.push(imports);
    process.env.DAIJOB_E2E_URL = empty.url;
    process.env.DAIJOB_E2E_FACTS_URL = facts.url;
    process.env.DAIJOB_E2E_IMPORTS_URL = imports.url;
    return stopServices;
  } catch (error) {
    await stopServices();
    throw error;
  }
}
