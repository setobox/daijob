import { spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { ProfileStore, WebResumeSchema } from "@daijob/core";
import { startServer } from "@daijob/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import packageInfo from "../package.json" with { type: "json" };
import { parseArguments } from "../src/arguments.ts";
import { runWeb, startWeb } from "../src/web.ts";

const indexHtml = "<!doctype html><title>Daijob</title>";
let directory: string;
let options: Parameters<typeof startWeb>[0];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "daijob-cli-"));
  const staticDir = join(directory, "web");
  await mkdir(staticDir);
  await writeFile(join(staticDir, "index.html"), indexHtml);
  options = { dataDir: join(directory, "data"), staticDir, port: 0 };
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("daijob Web 启动", () => {
  it("打包后的 CLI 能用本机浏览器导出 PDF", async () => {
    const entry = fileURLToPath(new URL("../dist/index.mjs", import.meta.url));
    const cli = spawn(process.execPath, [
      entry,
      "--data-dir",
      directory,
      "--port",
      "0",
      "--no-open",
    ]);
    const closed = once(cli, "close");
    const lines = createInterface({ input: cli.stdout });
    try {
      const first = await lines[Symbol.asyncIterator]().next();
      if (first.done) throw new Error("CLI 未输出启动地址");
      const origin = first.value.replace("Daijob 已启动：", "");
      expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const health = await fetch(`${origin}/api/health`);
      await expect(health.json()).resolves.toMatchObject({ version: packageInfo.version });
      const docs = await fetch(`${origin}/docs`);
      expect(docs.url).toBe(`${origin}/docs/`);
      expect(await docs.text()).toContain("使用手册");
      const history = await fetch(`${origin}/docs/changelog.html`);
      expect(await history.text()).toContain(`content="${packageInfo.version}"`);
      expect((await fetch(`${origin}/docs/missing.html`)).status).toBe(404);
      const headers = { origin, "content-type": "application/json" };
      const created = await fetch(`${origin}/api/resumes`, {
        method: "POST",
        headers,
        body: JSON.stringify({ title: "投递版本", jobId: null }),
      });
      expect(created.status).toBe(201);
      const resume = WebResumeSchema.parse(await created.json());
      const pdf = await fetch(`${origin}/api/resumes/${resume.id}/export/pdf`, {
        method: "POST",
        headers,
      });
      expect(pdf.status).toBe(200);
      expect(Buffer.from(await pdf.arrayBuffer()).toString("ascii", 0, 5)).toBe("%PDF-");
    } finally {
      lines.close();
      cli.kill();
      await closed;
    }
  }, 30_000);

  it("通过随机端口提供 API 和首页，Ctrl+C 后停止服务", async () => {
    const signals = new EventEmitter();
    const started = once(signals, "started");
    const lines: string[] = [];
    const open = vi.fn<(url: string) => void>();
    const running = runWeb(
      { ...options, shouldOpen: false },
      open,
      (line) => {
        lines.push(line);
        if (line === "按 Ctrl+C 退出\n") signals.emit("started");
      },
      signals,
    );
    let url = "";
    try {
      await Promise.race([running, started]);
      url = lines[0]?.trim().replace("Daijob 已启动：", "") ?? "";
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const health = await fetch(`${url}/api/health`);
      expect(health.status).toBe(200);
      await expect(health.json()).resolves.toMatchObject({ ok: true });
      const home = await fetch(url);
      expect(home.status).toBe(200);
      expect(home.headers.get("content-type")).toMatch(/^text\/html/);
      await expect(home.text()).resolves.toBe(indexHtml);
      const profile = await fetch(`${url}/api/profile`);
      expect(profile.status).toBe(200);
      await profile.text();
      expect(open).not.toHaveBeenCalled();
    } finally {
      signals.emit("SIGINT");
      await running;
    }
    await expect(fetch(url)).rejects.toThrow();
  });

  it("复用规范化后目录相同的 Daijob 并用其地址打开浏览器", async () => {
    const existing = await startWeb(options);
    const open = vi.fn<(url: string) => void>();
    const write = vi.fn<(line: string) => void>();
    try {
      const port = Number(new URL(existing.url).port);
      const dataDir = `${directory}/data/../data`;
      await runWeb({ ...options, port, dataDir, shouldOpen: true }, open, write);
      expect(open).toHaveBeenCalledExactlyOnceWith(existing.url);
      expect(write).toHaveBeenCalledExactlyOnceWith(`Daijob 已启动：${existing.url}\n`);
      const response = await fetch(existing.url);
      await expect(response.text()).resolves.toBe(indexHtml);
    } finally {
      await existing.close?.();
    }
  });

  it("端口被不同目录的 Daijob 占用时提示并打开指定目录的服务", async () => {
    const defaultDir = join(directory, "default-data");
    vi.stubEnv("DAIJOB_HOME", defaultDir);
    const existing = await startServer({ port: 0 });
    try {
      const specifiedDir = join(directory, "specified-data");
      const store = new ProfileStore(specifiedDir);
      const job = store.createJob("指定目录的岗位");
      store.close();

      const port = new URL(existing.url).port;
      const args = parseArguments(["--port", port, "--data-dir", specifiedDir]);
      if (args.command !== "web") throw new Error("预期启动 Web");

      const signals = new EventEmitter();
      const opened = once(signals, "opened");
      const write = vi.fn<(line: string) => void>();
      const running = runWeb(
        { ...args, staticDir: options.staticDir },
        (url) => signals.emit("opened", url),
        write,
        signals,
      );
      try {
        const [url] = (await Promise.race([running, opened])) ?? [];
        if (typeof url !== "string") throw new Error("未打开 Web 地址");
        expect(url).not.toBe(existing.url);
        expect(write).toHaveBeenCalledWith(
          `${port} 已被另一个数据目录的 Daijob 占用，改用 ${url}\n`,
        );
        const response = await fetch(`${url}/api/jobs/${job.id}`);
        expect(response.status).toBe(200);
        await response.text();
        const oldResponse = await fetch(`${existing.url}/api/jobs/${job.id}`);
        expect(oldResponse.status).toBe(404);
        await oldResponse.text();
      } finally {
        signals.emit("SIGINT");
        await running;
      }
    } finally {
      await existing.close();
    }
  });

  it.each(["other", '{"ok":true,"version":"0.1.0"}'])(
    "端口上的响应缺少数据目录标识时分配新端口（%s）",
    async (body) => {
      const other = createServer((_request, response) => response.end(body));
      await new Promise<void>((resolve, reject) => {
        other.once("error", reject);
        other.listen(0, "127.0.0.1", resolve);
      });
      try {
        const address = other.address();
        if (!address || typeof address === "string") throw new Error("找不到可用端口");
        const session = await startWeb({ ...options, port: address.port });
        try {
          expect(session.url).not.toBe(`http://127.0.0.1:${address.port}`);
          const response = await fetch(`${session.url}/api/health`);
          await expect(response.json()).resolves.toMatchObject({ ok: true });
        } finally {
          await session.close?.();
        }
      } finally {
        await new Promise<void>((resolve, reject) => {
          other.close((error) => (error ? reject(error) : resolve()));
        });
      }
    },
  );
});
