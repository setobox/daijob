import { defineCommand, type ArgsDef, type CommandDef } from "citty";
import { expect, test } from "vite-plus/test";
import { CliInputError } from "../src/cli-errors.js";
import { runCli } from "../src/cli-runner.js";
import { loadLlmConfig } from "../src/config.js";

async function run<Args extends ArgsDef>(root: CommandDef<Args>, rawArgs: string[] = []) {
  const output: string[] = [];
  const errors: string[] = [];
  const code = await runCli(root, {
    rawArgs,
    writeOutput(text) {
      output.push(text);
    },
    writeError(text) {
      errors.push(text);
    },
  });
  return { code, output: output.join(""), errors: errors.join("") };
}

test("catches synchronous configuration errors and preserves a failure exit status", async () => {
  const result = await run(
    defineCommand({
      run: () => {
        loadLlmConfig({});
      },
    }),
  );
  expect(result.code).toBe(1);
  expect(result.errors).toContain("未设置 DAIJOB_MODEL");
  expect(result.errors).not.toMatch(/LlmConfigError|file:\/\/\/|\bat loadLlmConfig/);
});

test.each([false, true])(
  "does not leak unexpected failures (asynchronous: %s)",
  async (asynchronous) => {
    const failure = new Error("sk-private-provider-payload", {
      cause: new Error("sk-private-cause"),
    });
    const result = await run(
      defineCommand({
        run() {
          if (asynchronous) {
            return Promise.reject(failure);
          }
          throw failure;
        },
      }),
    );
    expect(result.code).toBe(1);
    expect(result.errors).toContain("暂时无法完成操作");
    expect(result.errors).not.toContain("sk-private");
    expect(result.errors).not.toContain("Error");
  },
);

test("keeps application-authored argument errors useful", async () => {
  const result = await run(
    defineCommand({
      run() {
        throw new CliInputError("--file 与 --text 不能同时使用。");
      },
    }),
  );
  expect(result).toEqual({ code: 1, output: "", errors: "--file 与 --text 不能同时使用。\n" });
});

test("preserves root and subcommand help, version, and normal execution", async () => {
  let calls = 0;
  const root = defineCommand({
    meta: { name: "daijob", version: "0.0.1", description: "个人求职助手" },
    default: "job",
    subCommands: {
      job: defineCommand({
        meta: { name: "job", description: "创建岗位会话" },
        args: { jd: { type: "positional", required: true, description: "岗位描述" } },
        run() {
          calls += 1;
        },
      }),
    },
  });
  const rootHelp = await run(root, ["--help"]);
  expect(rootHelp.code).toBe(0);
  expect(rootHelp.output).toContain("个人求职助手");
  const commandHelp = await run(root, ["job", "--help"]);
  expect(commandHelp.code).toBe(0);
  expect(commandHelp.output).toContain("岗位描述");
  expect((await run(root, ["job", "-h"])).code).toBe(0);
  expect(await run(root, ["--version"])).toEqual({ code: 0, output: "0.0.1\n", errors: "" });
  expect((await run(root, ["-v"])).output).toBe("0.0.1\n");
  expect(calls).toBe(0);
  const missing = await run(root, ["job"]);
  expect(missing.code).toBe(1);
  expect(missing.errors).toContain("命令参数缺失或无效");
  const unknown = await run(root, ["unknown"]);
  expect(unknown.code).toBe(1);
  expect(unknown.errors).toContain("无法识别该命令");
  expect((await run(root, ["unknown", "--help"])).code).toBe(1);
  expect((await run(root, ["job", "JD 正文"])).code).toBe(0);
  expect(calls).toBe(1);
});

test("treats --help after the option separator as user data", async () => {
  let input: string | undefined;
  const root = defineCommand({
    args: { text: { type: "positional", required: true } },
    run({ args }) {
      input = args.text;
    },
  });
  expect((await run(root, ["--", "--help"])).code).toBe(0);
  expect(input).toBe("--help");
});
