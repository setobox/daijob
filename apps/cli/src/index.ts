#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { ProfileStore } from "@daijob/core";
import packageInfo from "../package.json" with { type: "json" };
import { parseArguments } from "./arguments.ts";

const help = `Daijob — 在本机管理生涯经历，为不同岗位选用项目

用法：
  daijob [--data-dir <目录>] [--port <端口>] [--no-open]  启动本地 Web
  daijob --rebuild-index [--data-dir <目录>]             重建资料索引
  daijob --help                                          显示帮助
  daijob --version                                       显示版本

默认地址：http://127.0.0.1:4318（--port 0 自动分配端口，--no-open 不自动打开浏览器）
数据目录：--data-dir > DAIJOB_HOME > DAIJOB_DATA_DIR > ~/.daijob
使用手册：启动后打开 /docs/index.html
`;

async function main() {
  const args = parseArguments(process.argv.slice(2));
  if (args.command === "help") {
    process.stdout.write(help);
    return;
  }
  if (args.command === "version") {
    process.stdout.write(`${packageInfo.version}\n`);
    return;
  }
  if (args.command === "web") {
    const { runWeb } = await import("./web.ts");
    await runWeb({ ...args, staticDir: fileURLToPath(new URL("./web/", import.meta.url)) });
    return;
  }
  const store = new ProfileStore(args.dataDir);
  try {
    process.stdout.write(`已重建资料索引 · ${store.rebuildProfileIndex()} 条已确认且未归档资料\n`);
  } finally {
    store.close();
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`DAIJOB：${error instanceof Error ? error.message : "启动失败"}\n`);
  process.exitCode = 1;
}
