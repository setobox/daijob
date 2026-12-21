import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentConnectionViewSchema } from "@daijob/core";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createApp } from "../src/app.ts";
import type { ModelDiscoverer } from "../src/routes/agent.ts";

let dataDir: string;

const localHeaders = {
  host: "127.0.0.1:4318",
  origin: "http://127.0.0.1:4318",
  "content-type": "application/json",
};

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "daijob-agent-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("智能体连接与本机密钥密封路由", () => {
  it("密封保存密钥、响应不含密钥明文，并支持切换监督方式与移除密钥", async () => {
    const discover: ModelDiscoverer = async ({ providerId }) => ({
      ok: true,
      models:
        providerId === "anthropic" ? ["claude-sonnet-4-5", "claude-haiku-4-5"] : ["gpt-4.1-mini"],
    });
    const app = createApp({ dataDir, discoverModels: discover });
    try {
      const secret = "sk-ant-api03-super-secret-value-123456";
      const connect = await app.request("/api/agent/connect", {
        method: "POST",
        headers: localHeaders,
        body: JSON.stringify({ providerId: "anthropic", apiKey: secret }),
      });
      expect(connect.status).toBe(200);
      const bodyText = await connect.text();
      expect(bodyText).not.toContain(secret);
      const payload = JSON.parse(bodyText);
      expect(payload.connection.connected).toBe(true);
      expect(payload.connection.activeProvider).toBe("anthropic");
      expect(payload.connection.model).toBe("claude-sonnet-4-5");
      expect(payload.connection.activeModelVision).toBe(true);
      expect(payload.connection.credential).toEqual({ kind: "sealed", hasKey: true });

      // 磁盘密文文件不含明文密钥
      const encryptedFile = await readFile(join(dataDir, "secrets.enc"), "utf8");
      expect(encryptedFile).not.toContain(secret);

      const patch = await app.request("/api/agent/connection", {
        method: "PATCH",
        headers: localHeaders,
        body: JSON.stringify({ oversight: "strict", thinkingEffort: "high" }),
      });
      expect(patch.status).toBe(200);
      const updated = AgentConnectionViewSchema.parse(await patch.json());
      expect(updated.oversight).toBe("strict");
      expect(updated.thinkingEffort).toBe("high");

      const removed = await app.request("/api/agent/key/anthropic", {
        method: "DELETE",
        headers: localHeaders,
      });
      expect(removed.status).toBe(200);
      const afterRemove = AgentConnectionViewSchema.parse(await removed.json());
      expect(afterRemove.connected).toBe(false);
      expect(afterRemove.savedProviders).toEqual([]);
    } finally {
      app.close();
    }
  });

  it("拒绝公网明文 HTTP 自定义地址并支持免密本机地址", async () => {
    const discover: ModelDiscoverer = async ({ customEndpoint }) => ({
      ok: true,
      models: ["qwen2.5:14b"],
      resolvedEndpoint: `${customEndpoint?.replace(/\/$/, "")}/v1`,
    });
    const app = createApp({ dataDir, discoverModels: discover });
    try {
      const bad = await app.request("/api/agent/connect", {
        method: "POST",
        headers: localHeaders,
        body: JSON.stringify({ providerId: "custom", customEndpoint: "http://example.com/v1" }),
      });
      expect(bad.status).toBe(400);

      const ok = await app.request("/api/agent/connect", {
        method: "POST",
        headers: localHeaders,
        body: JSON.stringify({
          providerId: "custom",
          customEndpoint: "http://127.0.0.1:11434",
          noKey: true,
        }),
      });
      expect(ok.status).toBe(200);
      const raw = (await ok.json()) as { connection: unknown };
      const conn = AgentConnectionViewSchema.parse(raw.connection);
      expect(conn.connected).toBe(true);
      expect(conn.customEndpoint).toBe("http://127.0.0.1:11434/v1");
      expect(conn.model).toBe("qwen2.5:14b");
    } finally {
      app.close();
    }
  });
});
