import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { z } from "zod";
import { createApp } from "./app.js";

const port = z.coerce
  .number()
  .int()
  .min(1024)
  .max(65535)
  .parse(process.env.DAIJOB_PORT ?? "4317");
const dataDir = resolve(process.env.DAIJOB_DATA_DIR ?? join(homedir(), ".daijob"));
const webDir = fileURLToPath(new URL("../../web/dist", import.meta.url));
const { app } = await createApp({ dataDir, webDir, port });
try {
  const url = await app.listen({ host: "127.0.0.1", port });
  process.stdout.write(`daijob 已启动：${url}\n`);
  if (process.env.DAIJOB_NO_OPEN !== "1") {
    const command =
      process.platform === "win32"
        ? "explorer.exe"
        : process.platform === "darwin"
          ? "open"
          : "xdg-open";
    const child = spawn(command, [url], { stdio: "ignore", detached: true, windowsHide: true });
    child.on("error", () => {});
    child.unref();
  }
} catch {
  await app.close();
  process.stderr.write(`无法启动，请检查端口 ${port} 是否已被使用。\n`);
  process.exitCode = 1;
}
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
