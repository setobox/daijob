import { homedir } from "node:os";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { parseArguments } from "../src/arguments.ts";

afterEach(() => vi.unstubAllEnvs());

describe("daijob 参数", () => {
  it("无参数时使用默认端口并打开浏览器", () => {
    expect(parseArguments([])).toMatchObject({ command: "web", port: 4318, shouldOpen: true });
  });

  it("通过 tui 进入终端并识别数据目录", () => {
    expect(parseArguments(["tui", "--data-dir", "tui-data"])).toEqual({
      command: "tui",
      dataDir: resolve("tui-data"),
    });
  });

  it("可禁用浏览器并指定 Web 数据目录", () => {
    expect(parseArguments(["--no-open", "--data-dir", "web-data"])).toEqual({
      command: "web",
      port: 4318,
      shouldOpen: false,
      dataDir: resolve("web-data"),
    });
  });

  it.each([0, 12345, 65535])("接受端口 %i", (port) => {
    expect(parseArguments(["--port", String(port)])).toMatchObject({ command: "web", port });
  });

  it("显示帮助和版本", () => {
    expect(parseArguments(["--help"])).toEqual({ command: "help" });
    expect(parseArguments(["tui", "--help"])).toEqual({ command: "tui-help" });
    expect(parseArguments(["--version"])).toEqual({ command: "version" });
  });

  it.each([undefined, "-1", "65536", "1.5", "0x10", "abc"])(
    "拒绝非法或缺失的端口 (%s)",
    (value) => {
      const args = value === undefined ? ["--port"] : ["--port", value];
      expect(() => parseArguments(args)).toThrow("端口必须是");
    },
  );

  it("重建索引支持原来的两种参数顺序", () => {
    for (const args of [
      ["--rebuild-index", "--data-dir", "index-data"],
      ["--data-dir", "index-data", "--rebuild-index"],
    ]) {
      expect(parseArguments(args)).toEqual({
        command: "rebuild-index",
        dataDir: resolve("index-data"),
      });
    }
  });

  it.each([
    { command: "web", args: [] },
    { command: "tui", args: ["tui"] },
    { command: "rebuild-index", args: ["--rebuild-index"] },
  ])("$command 按显式目录、新环境变量、旧环境变量、默认目录排序", ({ command, args }) => {
    vi.stubEnv("DAIJOB_HOME", "current-data");
    vi.stubEnv("DAIJOB_DATA_DIR", "legacy-data");
    expect(parseArguments([...args, "--data-dir", "explicit-data"])).toMatchObject({
      command,
      dataDir: resolve("explicit-data"),
    });
    expect(parseArguments(args)).toMatchObject({ command, dataDir: resolve("current-data") });

    vi.stubEnv("DAIJOB_HOME", undefined);
    expect(parseArguments(args)).toMatchObject({ command, dataDir: resolve("legacy-data") });

    vi.stubEnv("DAIJOB_DATA_DIR", undefined);
    expect(parseArguments(args)).toMatchObject({
      command,
      dataDir: resolve(homedir(), ".daijob", "tui"),
    });
  });
});
