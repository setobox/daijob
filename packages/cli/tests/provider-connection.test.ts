import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vite-plus/test";
import { ProviderService, type Provider } from "../src/providers/service.js";
import { LocalDataStore } from "../src/storage/index.js";

const provider: Provider = {
  type: "api_key",
  baseURL: "https://example.test/v1/",
  modelId: "gpt-5.5",
  key: "TEST_KEY",
};
async function fixture(request: typeof fetch, run: (service: ProviderService) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "daijob-connection-"));
  try {
    const store = new LocalDataStore(root);
    await store.initialize();
    const service = new ProviderService(store, { TEST_KEY: "sk-test-secret" }, undefined, request);
    await run(service);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
function reply(content: string) {
  return Response.json({ choices: [{ message: { content } }] });
}

test("manual test sends exactly the user-specified nonstreaming request and does not save or activate", async () => {
  const request = vi.fn<typeof fetch>(async () => reply("OK"));
  await fixture(request, async (service) => {
    await service.save("current", { type: "none", modelId: "old", baseURL: "http://localhost/v1" });
    const before = await readFile(service.path, "utf8");
    expect(request).not.toHaveBeenCalled();
    const result = await service.testConnection(provider);
    expect(result.exactReply).toBe(true);
    expect(result.message).toContain("不验证");
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect(options?.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer sk-test-secret",
    });
    expect(typeof options?.body).toBe("string");
    if (typeof options?.body !== "string") throw new Error("Expected JSON body");
    expect(JSON.parse(options.body)).toEqual({
      model: "gpt-5.5",
      messages: [{ role: "user", content: "请只回复 OK，用于 API Key 连通性测试。" }],
      stream: false,
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(request).toHaveBeenCalledTimes(1);
    expect(await readFile(service.path, "utf8")).toBe(before);
    expect(service.resolve()).toMatchObject({ config: { modelId: "old" } });
  });
});

test("accepts a valid different reply without exposing it, and omits auth for local services", async () => {
  const request = vi.fn<typeof fetch>(async () => reply("some private provider echo"));
  await fixture(request, async (service) => {
    const result = await service.testConnection({
      type: "none",
      modelId: "local",
      baseURL: "http://localhost/v1",
    });
    expect(result).toMatchObject({ exactReply: false });
    expect(result.message).toContain("连接测试通过");
    expect(result.message).not.toContain("private provider echo");
    expect(request.mock.calls[0]?.[1]?.headers).not.toHaveProperty("Authorization");
  });
});

test.each([{}, { choices: [] }, { choices: [{ message: { content: " " } }] }])(
  "rejects HTTP success with invalid response: %j",
  async (body) => {
    await fixture(
      async () => Response.json(body),
      async (service) => {
        await expect(service.testConnection(provider)).rejects.toMatchObject({
          kind: "invalid-response",
        });
      },
    );
  },
);

test("HTTP error is classified and never retried", async () => {
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ error: { message: "wrong key sk-test-secret" } }, { status: 401 }),
  );
  await fixture(request, async (service) => {
    await expect(service.testConnection(provider)).rejects.toMatchObject({ kind: "auth" });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

test.each(["cancel", "timeout"])("supports %s without retrying", async (mode) => {
  const controller = new AbortController();
  const timeout = new AbortController();
  const clock = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
  const request = vi.fn<typeof fetch>(
    (_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), {
          once: true,
        });
      }),
  );
  try {
    await fixture(request, async (service) => {
      const promise = service.testConnection(provider, controller.signal);
      const assertion = expect(promise).rejects.toMatchObject({
        kind: mode === "timeout" ? "timeout" : "cancelled",
      });
      (mode === "timeout" ? timeout : controller).abort();
      await assertion;
      expect(clock).toHaveBeenCalledWith(30_000);
      expect(request).toHaveBeenCalledTimes(1);
    });
  } finally {
    clock.mockRestore();
  }
});
