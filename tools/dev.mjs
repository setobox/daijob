import { spawn } from "node:child_process";

const port = process.env.DAIJOB_PORT ?? "4318";

function run(command, args, options = {}) {
  return spawn(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });
}

await new Promise((resolve, reject) => {
  const build = run("pnpm", ["--filter", "@daijob/server...", "build"]);
  build.on("exit", (code) => {
    if (code === 0) resolve();
    else reject(new Error(`构建核心与服务端失败（退出码 ${code ?? "未知"}）`));
  });
  build.on("error", reject);
});

const api = run("pnpm", ["--filter", "@daijob/web", "dev:api", port]);
const web = run("pnpm", ["--filter", "@daijob/web", "dev"], {
  env: { ...process.env, DAIJOB_API_URL: `http://127.0.0.1:${port}` },
});

let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  api.kill("SIGINT");
  web.kill("SIGINT");
  process.exitCode = code;
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
api.on("exit", (code) => shutdown(code ?? 0));
web.on("exit", (code) => shutdown(code ?? 0));
