import { dataDirectory } from "@daijob/core";

export type CliArguments =
  | { command: "help" }
  | { command: "version" }
  | { command: "rebuild-index"; dataDir: string }
  | { command: "web"; dataDir: string; port: number; shouldOpen: boolean };

export function parseArguments(args: readonly string[]): CliArguments {
  if (args[0] === "tui") {
    throw new Error("请直接运行 daijob 启动工作台");
  }
  if (args.includes("--help")) return { command: "help" };
  if (args.includes("--version")) return { command: "version" };

  let shouldOpen = true;
  let rebuildIndex = false;
  let port: number | undefined;
  let dataDir: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    const value = args[index + 1];
    if (
      argument === "--data-dir" &&
      dataDir === undefined &&
      value?.trim() &&
      !value.startsWith("--")
    ) {
      dataDir = value;
      index++;
    } else if (argument === "--rebuild-index" && !rebuildIndex) {
      rebuildIndex = true;
    } else if (argument === "--no-open" && shouldOpen) {
      shouldOpen = false;
    } else if (argument === "--port" && port === undefined) {
      if (!value || !/^\d+$/.test(value) || Number(value) > 65_535) {
        throw new Error("端口必须是 0 到 65535 之间的整数");
      }
      port = Number(value);
      index++;
    } else {
      throw new Error("参数无效，请运行 daijob --help");
    }
  }

  if (rebuildIndex) {
    if (port !== undefined || !shouldOpen) {
      throw new Error("--port 和 --no-open 仅适用于 Web 启动");
    }
    return { command: "rebuild-index", dataDir: dataDirectory(dataDir) };
  }
  return { command: "web", dataDir: dataDirectory(dataDir), port: port ?? 4318, shouldOpen };
}
