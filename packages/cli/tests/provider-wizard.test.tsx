import { render } from "ink-testing-library";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vite-plus/test";
import { ProviderService, providerFileSchema } from "../src/providers/service.js";
import { LocalDataStore } from "../src/storage/index.js";
import { ProviderWizard } from "../src/tui/provider-wizard.js";
import { App } from "../src/tui/app.js";
import { createApplicationRuntime } from "../src/bootstrap.js";
import { LlmConfigError } from "../src/config.js";

const keys = { enter: "\r", down: "\u001b[B", escape: "\u001b", ctrlC: "\u0003", clear: "\u0015" };
type View = ReturnType<typeof render>;
async function frame(view: View, value: string) {
  await vi.waitFor(() => expect(view.lastFrame()).toContain(value));
}
async function input(view: View, value: string) {
  view.stdin.write(value);
  await new Promise<void>((resolve) => setTimeout(resolve, value === keys.escape ? 75 : 35));
}
async function fixture(run: (service: ProviderService, store: LocalDataStore) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "daijob-provider-tui-"));
  try {
    const store = new LocalDataStore(root);
    await store.initialize();
    const service = new ProviderService(store, {});
    await service.load();
    await run(service, store);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function fill(view: View, secret?: string) {
  await frame(view, "配置名称：");
  await input(view, "工作模型");
  await input(view, keys.enter);
  await frame(view, "接口地址：");
  await input(view, "http://localhost:11434/v1");
  await input(view, keys.enter);
  await frame(view, "模型 ID");
  await input(view, "test-model");
  await input(view, keys.enter);
  await frame(view, "鉴权方式");
  if (!secret) await input(view, keys.down);
  await input(view, keys.enter);
  if (secret) {
    await frame(view, "API 密钥或环境变量名");
    await input(view, `\u001b[200~${secret}\u001b[201~`);
    await input(view, keys.enter);
  }
  await frame(view, "保存并启用");
}

test("manual test on a draft does not save, change configuration or close the wizard", async () => {
  await fixture(async (service) => {
    const close = vi.fn();
    const save = vi.spyOn(service, "save");
    const probe = vi.spyOn(service, "testConnection").mockResolvedValue({
      exactReply: true,
      message: "连接测试通过。此测试不验证流式、系统指令或工具调用兼容性。",
    });
    const view = render(
      <ProviderWizard service={service} onClose={close} viewport={{ columns: 80, rows: 24 }} />,
    );
    try {
      await fill(view);
      expect(probe).not.toHaveBeenCalled();
      await input(view, keys.down);
      await input(view, keys.enter);
      await frame(view, "连接测试通过");
      expect(save).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(probe).toHaveBeenCalledWith(
        expect.objectContaining({ modelId: "test-model", type: "none" }),
        expect.any(AbortSignal),
      );
      await input(view, keys.escape);
      await frame(view, "鉴权方式");
      expect(view.lastFrame()).not.toContain("连接测试通过");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});

test("Esc cancels a running connection test without closing the wizard", async () => {
  await fixture(async (service) => {
    const close = vi.fn();
    let cancelled = false;
    vi.spyOn(service, "testConnection").mockImplementation(
      (_provider, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => {
              cancelled = true;
              reject(new Error("模型请求已取消。"));
            },
            { once: true },
          );
        }),
    );
    const view = render(
      <ProviderWizard service={service} onClose={close} viewport={{ columns: 80, rows: 24 }} />,
    );
    try {
      await fill(view);
      await input(view, keys.down);
      await input(view, keys.enter);
      await frame(view, "正在测试连接");
      await input(view, keys.escape);
      await frame(view, "模型请求已取消");
      expect(cancelled).toBe(true);
      expect(close).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});

test.each([36, 100])(
  "guided Chinese configuration masks every frame, saves exactly once (width %s)",
  async (columns) => {
    await fixture(async (service, store) => {
      const secret = "sk-must-never-appear-in-ui";
      const close = vi.fn();
      const save = vi.spyOn(service, "save");
      const view = render(
        <ProviderWizard service={service} onClose={close} viewport={{ columns, rows: 28 }} />,
      );
      try {
        await fill(view, secret);
        expect(view.lastFrame()).toContain("直接密钥");
        await input(view, keys.enter);
        await vi.waitFor(() => expect(close).toHaveBeenCalledWith(true));
        expect(save).toHaveBeenCalledTimes(1);
        const file = await store.readJson("provider.json", providerFileSchema);
        expect(file).toMatchObject({
          activeProvider: "工作模型",
          providers: { 工作模型: { key: secret, modelId: "test-model" } },
        });
        expect(view.frames.join("\n")).not.toContain(secret);
        expect(view.frames.join("\n")).not.toContain("连接成功");
        expect(view.frames.join("\n")).not.toContain("\u001b[7m");
      } finally {
        view.unmount();
        view.cleanup();
      }
    });
  },
);

test.each([keys.escape, keys.ctrlC])(
  "one cancel key discards drafts without exiting the app: %j",
  async (key) => {
    await fixture(async (service) => {
      const close = vi.fn();
      const view = render(<ProviderWizard service={service} onClose={close} />);
      try {
        await frame(view, "配置名称：");
        await input(view, "尚未保存");
        await input(view, key);
        expect(close).toHaveBeenCalledWith(false);
        await expect(access(service.path)).rejects.toMatchObject({ code: "ENOENT" });
      } finally {
        view.unmount();
        view.cleanup();
      }
    });
  },
);

test("edit never pre-fills a secret, retains it on blank input, and retries failed saves", async () => {
  await fixture(async (service, store) => {
    const secret = "sk-existing-do-not-show";
    await service.save("工作模型", {
      type: "api_key",
      baseURL: "http://localhost/v1",
      modelId: "test",
      key: secret,
    });
    const original = await readFile(service.path, "utf8");
    const close = vi.fn();
    const save = vi
      .spyOn(service, "save")
      .mockRejectedValueOnce(new LlmConfigError("配置保存失败，请重试或取消。"));
    const view = render(<ProviderWizard service={service} onClose={close} />);
    try {
      await frame(view, "选择配置启用");
      await input(view, keys.down);
      await input(view, keys.down);
      await input(view, keys.enter);
      await frame(view, "配置名称：");
      await input(view, keys.enter);
      await input(view, keys.enter);
      await input(view, keys.enter);
      await input(view, keys.enter);
      await frame(view, "已配置；留空保留");
      await input(view, keys.enter);
      await frame(view, "保存并启用");
      await input(view, keys.enter);
      await frame(view, "配置保存失败");
      expect(close).not.toHaveBeenCalled();
      expect(await readFile(service.path, "utf8")).toBe(original);
      await input(view, keys.enter);
      await vi.waitFor(() => expect(close).toHaveBeenCalledWith(true));
      expect(save).toHaveBeenCalledTimes(2);
      expect(
        (await store.readJson("provider.json", providerFileSchema)).providers["工作模型"],
      ).toMatchObject({ key: secret });
      expect(view.frames.join("\n")).not.toContain(secret);
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});

test("missing model opens wizard without consuming input; save does not replay, /provider works locally", async () => {
  await fixture(async (_service, store) => {
    let requests = 0;
    const runtime = await createApplicationRuntime(undefined, {
      dataRootPath: store.rootPath,
      loadConfig() {
        throw new LlmConfigError("尚未配置模型，请先完成配置。");
      },
      modelFactory() {
        return {
          supportsToolCalling: true,
          stream() {
            requests += 1;
            return {
              text: Promise.resolve("回答完成"),
              textStream: (async function* () {
                yield "回答完成";
              })(),
            };
          },
        };
      },
    });
    const view = render(<App {...runtime} viewport={{ columns: 80, rows: 30 }} />);
    try {
      await frame(view, "今天想准备什么？");
      await input(view, "你好🙂");
      await input(view, keys.enter);
      await frame(view, "配置名称：");
      expect(requests).toBe(0);
      await fill(view);
      await input(view, keys.enter);
      await frame(view, "配置已保存并启用");
      expect(view.lastFrame()).toContain("你好🙂");
      expect(requests).toBe(0);
      await input(view, keys.enter);
      await frame(view, "回答完成");
      expect(requests).toBe(1);
      await input(view, "/provider");
      await input(view, keys.enter);
      await frame(view, "选择配置启用");
      await input(view, keys.escape);
      await frame(view, "已取消配置");
      expect(view.lastFrame()).toContain("回答完成");
      expect(view.lastFrame()).not.toContain("│ › /provider");
      const sessionId = await runtime.executeSlashCommand({ command: "/list", sessionId: "" });
      const record = JSON.stringify(sessionId);
      expect(record).not.toContain("test-model");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});
