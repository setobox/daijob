import { defineCommand, runCommand } from "citty";
import { expect, test } from "vite-plus/test";
import { createRootCommand } from "../src/cli-command.js";

test("runs only the selected subcommand and reserves TUI for the default path", async () => {
  const calls: string[] = [];
  const command = (name: string) =>
    defineCommand({
      meta: { name },
      run() {
        calls.push(name);
      },
    });
  const root = createRootCommand({
    tui: command("tui"),
    help: command("help"),
    provider: command("provider"),
    list: command("list"),
    agent: command("agent"),
    add: command("add"),
    refresh: command("refresh"),
    job: command("job"),
    resume: command("resume"),
    export: command("export"),
    delete: command("delete"),
  });

  await runCommand(root, { rawArgs: ["help"] });
  expect(calls).toEqual(["help"]);

  calls.length = 0;
  await runCommand(root, { rawArgs: ["list"] });
  expect(calls).toEqual(["list"]);

  calls.length = 0;
  await runCommand(root, { rawArgs: [] });
  expect(calls).toEqual(["tui"]);
});
