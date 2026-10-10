import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { ProviderService, providerFileSchema, type Provider } from "../src/providers/service.js";
import { LocalDataStore } from "../src/storage/index.js";
import { nodeDataFileSystem } from "../src/storage/file-system.js";
import { createApplicationRuntime } from "../src/bootstrap.js";

const local: Provider = { type: "none", baseURL: "http://localhost:11434/v1", modelId: "local" };
async function fixture(
  run: (
    service: ProviderService,
    store: LocalDataStore,
    environment: NodeJS.ProcessEnv,
  ) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "daijob-provider-"));
  try {
    const store = new LocalDataStore(root);
    await store.initialize();
    const environment: NodeJS.ProcessEnv = {};
    const service = new ProviderService(store, environment);
    await service.load();
    await run(service, store, environment);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("supports Chinese names, add/edit/activate, duplicate rejection and restart", async () => {
  await fixture(async (service, store) => {
    expect(service.resolve().status).toBe("needs-input");
    await service.save("本地模型", local);
    await service.save("工作模型", { ...local, modelId: "work" });
    await expect(service.save("本地模型", local)).rejects.toThrow("已存在");
    await service.activate("本地模型");
    await service.save("本地模型", { ...local, modelId: "updated" }, "本地模型");
    const restarted = new ProviderService(store, {});
    await restarted.load();
    expect(restarted.resolve()).toMatchObject({ status: "ready", config: { modelId: "updated" } });
    const file = await store.readJson("provider.json", providerFileSchema);
    expect(Object.keys(file.providers)).toEqual(["工作模型", "本地模型"]);
    expect(file.providers["本地模型"]).not.toHaveProperty("key");
  });
});

test("file wins over legacy env; references resolve once, missing refs never become literal keys", async () => {
  await fixture(async (service, _store, environment) => {
    environment.DAIJOB_MODEL = "legacy";
    environment.DAIJOB_BASE_URL = "http://localhost:11434/v1";
    expect(service.resolve()).toMatchObject({ config: { modelId: "legacy" } });
    await service.save("工作", { ...local, type: "api_key", key: "MY_API_KEY" });
    environment.DAIJOB_API_KEY = "sk-not-a-fallback";
    expect(service.resolve()).toMatchObject({ status: "needs-input" });
    environment.MY_API_KEY = "  ";
    expect(service.resolve()).toMatchObject({ status: "needs-input" });
    environment.MY_API_KEY = "SECOND_KEY";
    environment.SECOND_KEY = "sk-do-not-resolve-twice";
    expect(service.resolve()).toMatchObject({ config: { apiKey: "SECOND_KEY", modelId: "local" } });
    expect(await readFile(service.path, "utf8")).not.toContain("sk-not-a-fallback");
    await service.save("直接", { ...local, type: "api_key", key: "sk-direct-test" });
    expect(service.resolve()).toMatchObject({ config: { apiKey: "sk-direct-test" } });
  });
});

test.each([
  "{broken sk-private",
  JSON.stringify({ schemaVersion: 2 }),
  JSON.stringify({ schemaVersion: 1, activeProvider: "missing", providers: { local } }),
])("does not fall back or overwrite invalid provider files: %s", async (content) => {
  await fixture(async (service, _store, environment) => {
    environment.DAIJOB_MODEL = "valid-legacy";
    environment.DAIJOB_BASE_URL = "http://localhost/v1";
    await writeFile(service.path, content);
    expect(await service.load()).toMatchObject({ status: "invalid" });
    expect(service.resolve().status).toBe("invalid");
    await expect(service.save("new", local)).rejects.toThrow();
    expect(await readFile(service.path, "utf8")).toBe(content);
    expect(JSON.stringify(service.resolve())).not.toContain("sk-private");
  });
});

test("atomic write failure leaves the active configuration intact and allows retry", async () => {
  await fixture(async (service, store) => {
    await service.save("原配置", local);
    const before = await readFile(service.path, "utf8");
    let fail = true;
    const failingStore = new LocalDataStore(store.rootPath, {
      fileSystem: {
        ...nodeDataFileSystem,
        async rename(source, destination) {
          if (fail) throw new Error("sk-secret-from-os-error");
          await nodeDataFileSystem.rename(source, destination);
        },
      },
    });
    const failing = new ProviderService(failingStore, {});
    await expect(
      failing.save("新增", { ...local, type: "api_key", key: "sk-private" }),
    ).rejects.toThrow("配置保存失败");
    expect(await readFile(service.path, "utf8")).toBe(before);
    expect(failing.resolve()).toMatchObject({ config: { modelId: "local" } });
    fail = false;
    await failing.save("新增", local);
    expect((await failing.load()).status).toBe("loaded");
  });
});

test.each([
  "invalid",
  "ftp://example.com",
  "https://user:secret@example.com/v1",
  "https://example.com/v1?key=secret",
])("rejects unsafe/invalid URL %s", async (baseURL) => {
  await fixture(async (service) => {
    await expect(service.save("模型", { ...local, baseURL })).rejects.toThrow("请检查");
  });
});

test("runtime switches the next request's model without replacing the conversation or persisting credentials in tools", async () => {
  await fixture(async (service, store) => {
    await service.save("一", { ...local, type: "api_key", key: "sk-test-private" });
    const models: string[] = [];
    const runtime = await createApplicationRuntime(undefined, {
      dataRootPath: store.rootPath,
      modelFactory(config) {
        models.push(config.modelId);
        return {
          supportsToolCalling: true,
          stream() {
            return {
              text: Promise.resolve("已回答"),
              textStream: (async function* () {
                yield "已回答";
              })(),
            };
          },
        };
      },
    });
    const sessionId = (await runtime.createConversation!()).id;
    const conversation = runtime.getConversation(sessionId);
    for await (const _event of conversation.run("你好")) {
      /* drain */
    }
    await runtime.providers!.save("二", { ...local, modelId: "second" });
    for await (const _event of conversation.run("继续")) {
      /* drain */
    }
    expect(runtime.getConversation(sessionId)).toBe(conversation);
    expect(models).toEqual(["local", "second"]);
    expect(
      await runtime.executeSlashCommand({
        command: "/provider",
        sessionId: runtime.initialSessionId,
      }),
    ).toMatchObject({ status: "completed", presentation: { kind: "provider-open" }, output: {} });
    const history = await store.readText(`sessions/${sessionId}.json`);
    expect(history).not.toContain("sk-test-private");
    expect(history).not.toContain("provider.json");
  });
});

test("provider entry preserves pending business interactions and can replay its UI action safely", async () => {
  await fixture(async (_service, store) => {
    const runtime = await createApplicationRuntime(undefined, { dataRootPath: store.rootPath });
    const sessionId = (await runtime.createConversation!()).id;
    const pending = await runtime.executeSlashCommand({ command: "/add", sessionId });
    expect(pending.status).toBe("interaction-required");
    const before = JSON.parse(await store.readText(`sessions/${sessionId}.json`)) as {
      pendingInteraction: unknown;
    };
    const request = {
      entryPoint: "shell" as const,
      sessionId,
      toolId: "provider.manage",
      input: {},
      toolCallId: "provider-entry-once",
    };
    expect(await runtime.executeCommand(request)).toMatchObject({
      status: "completed",
      presentation: { kind: "provider-open" },
      reused: false,
    });
    expect(await runtime.executeCommand(request)).toMatchObject({
      status: "completed",
      presentation: { kind: "provider-open" },
      reused: false,
    });
    const after = JSON.parse(await store.readText(`sessions/${sessionId}.json`)) as {
      pendingInteraction: unknown;
    };
    expect(after.pendingInteraction).toEqual(before.pendingInteraction);
  });
});

test.each([false, true])(
  "SDK failure cannot leak a configured key to history (async: %s)",
  async (asynchronous) => {
    await fixture(async (service, store) => {
      const secret = "sk-credential-never-in-history";
      await service.save("测试", { ...local, type: "api_key", key: secret });
      const failure = Object.assign(new Error(`SDK response body ${secret}`), { statusCode: 401 });
      const runtime = await createApplicationRuntime(undefined, {
        dataRootPath: store.rootPath,
        modelFactory() {
          return {
            supportsToolCalling: true,
            stream() {
              if (!asynchronous) throw failure;
              return {
                text: Promise.reject(failure),
                textStream: (async function* () {
                  yield "";
                  throw failure;
                })(),
              };
            },
          };
        },
      });
      const sessionId = (await runtime.createConversation!()).id;
      const events = [];
      for await (const event of runtime.getConversation(sessionId).run("你好")) events.push(event);
      expect(events).toContainEqual({
        type: "error",
        error: expect.objectContaining({ message: expect.stringContaining("/provider") }),
      });
      expect(await store.readText(`sessions/${sessionId}.json`)).not.toContain(secret);
      expect(JSON.stringify(events)).not.toContain(secret);
    });
  },
);
