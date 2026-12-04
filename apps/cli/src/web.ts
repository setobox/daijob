import { spawn } from "node:child_process";
import { once } from "node:events";
import { dataDirectory } from "@daijob/core";
import { dataDirectoryId, startServer } from "@daijob/server";
import { z } from "zod";

const healthSchema = z.object({
  ok: z.literal(true),
  dataDirId: z.string().regex(/^[a-f0-9]{12}$/),
});

function openBrowser(url: string) {
  // start is a cmd builtin. The empty argument is its window title.
  const [command, args] =
    process.platform === "win32"
      ? [process.env.ComSpec ?? "cmd.exe", ["/d", "/c", "start", "", url]]
      : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => process.stderr.write("无法打开浏览器，请手动访问上方地址。\n"));
  child.unref();
}

async function readDataDirId(url: string): Promise<string | undefined> {
  try {
    const response = await fetch(`${url}/api/health`, {
      redirect: "error",
      signal: AbortSignal.timeout(1_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return;
    }
    const health = healthSchema.safeParse(await response.json());
    if (health.success) return health.data.dataDirId;
  } catch {
    return;
  }
}

export async function startWeb(options: {
  dataDir?: string;
  staticDir: string;
  port: number;
}): Promise<{ url: string; close?: () => Promise<void>; notice?: string }> {
  const dataDir = dataDirectory(options.dataDir);
  try {
    return await startServer({ ...options, dataDir });
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "EADDRINUSE") {
      throw error;
    }
    const url = `http://127.0.0.1:${options.port}`;
    const existingDataDirId = await readDataDirId(url);
    if (existingDataDirId === dataDirectoryId(dataDir)) return { url };
    const server = await startServer({ ...options, dataDir, port: 0 });
    if (existingDataDirId === undefined) return server;
    return {
      ...server,
      notice: `${options.port} 已被另一个数据目录的 Daijob 占用，改用 ${server.url}`,
    };
  }
}

export async function runWeb(
  options: Parameters<typeof startWeb>[0] & { shouldOpen: boolean },
  open = openBrowser,
  write: (line: string) => void = (line) => process.stdout.write(line),
  signals: Pick<NodeJS.EventEmitter, "on" | "off"> = process,
) {
  const { url, close, notice } = await startWeb(options);
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  if (close) {
    signals.on("SIGINT", stop);
    signals.on("SIGTERM", stop);
  }
  try {
    if (notice) write(`${notice}\n`);
    write(`Daijob 已启动：${url}\n`);
    if (close) write("按 Ctrl+C 退出\n");
    if (options.shouldOpen) open(url);
    if (close && !shutdown.signal.aborted) await once(shutdown.signal, "abort");
  } finally {
    if (close) {
      try {
        await close();
      } finally {
        signals.off("SIGINT", stop);
        signals.off("SIGTERM", stop);
      }
    }
  }
}
