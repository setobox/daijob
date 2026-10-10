import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve("vite-plus/package.json")), "bin", "vp");
async function portInUse(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}
if ((await portInUse(4317)) || (await portInUse(5177))) {
  console.error("端口 4317 或 5177 已被使用，请先检查已运行的服务。");
  process.exit(1);
}
function run(args, extra = {}) {
  return spawn(process.execPath, [cli, ...args], {
    stdio: "inherit",
    windowsHide: true,
    detached: process.platform !== "win32",
    ...extra,
  });
}
const build = run(["run", "-r", "build"]);
await new Promise((resolve) =>
  build.once("exit", (code) => {
    if (code !== 0) process.exit(code ?? 1);
    resolve();
  }),
);
const children = [
  spawn(process.execPath, ["--watch", "apps/server/dist/index.mjs"], {
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, DAIJOB_NO_OPEN: "1" },
  }),
  run(["dev"], { cwd: resolve("apps/web") }),
  run(["pack", "src/index.ts", "src/contracts.ts", "--dts", "--watch", "--no-clean"], {
    cwd: resolve("packages/core"),
  }),
  run(["pack", "src/index.ts", "--dts", "--watch", "--no-clean"], {
    cwd: resolve("packages/model"),
  }),
  run(["pack", "src/index.ts", "src/app.ts", "--watch", "--no-clean"], {
    cwd: resolve("apps/server"),
  }),
];
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.pid) continue;
    if (process.platform === "win32")
      spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    else if (child.spawnargs[1] === cli) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {}
    } else child.kill();
  }
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
for (const child of children) child.once("exit", () => stop());
console.log("开发地址：http://127.0.0.1:5177");
