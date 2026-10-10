import { test, expect } from "vite-plus/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";

test("HTTP 资料流程及本机来源校验", async () => {
  const dir = await mkdtemp(join(tmpdir(), "daijob-http-"));
  const { app } = await createApp({ dataDir: dir });
  try {
    const denied = await app.inject({
      method: "POST",
      url: "http://127.0.0.1:4317/api/entries",
      headers: { origin: "https://example.com" },
      payload: { kind: "project", title: "x" },
    });
    expect(denied.statusCode).toBe(403);
    const bad = await app.inject({
      method: "POST",
      url: "http://127.0.0.1:4317/api/entries",
      payload: { kind: "missing" },
    });
    expect(bad.statusCode).toBe(400);
    const added = await app.inject({
      method: "POST",
      url: "http://127.0.0.1:4317/api/entries",
      payload: { kind: "project", title: "商城", body: "真实经历" },
    });
    expect(added.statusCode).toBe(200);
    const list = await app.inject("http://127.0.0.1:4317/api/entries");
    expect(list.json<unknown[]>()).toHaveLength(1);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
