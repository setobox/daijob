import { renderUsage, runCommand, type ArgsDef, type CommandDef } from "citty";
import { CliInputError, formatCliError } from "./cli-errors.js";

export interface CliRunnerOptions {
  rawArgs: string[];
  writeOutput?(this: void, text: string): void;
  writeError?(this: void, text: string): void;
}

type UsageCommand = Pick<CommandDef, "meta" | "args" | "subCommands">;

async function helpTarget(root: UsageCommand, args: string[]) {
  let command = root;
  let parent: UsageCommand | undefined;
  let remaining = args;
  while (command.subCommands) {
    const index = remaining.findIndex((argument) => !argument.startsWith("-"));
    if (index < 0) {
      break;
    }
    const commands =
      typeof command.subCommands === "function"
        ? await command.subCommands()
        : await command.subCommands;
    const candidate = commands[remaining[index]!];
    if (!candidate) {
      throw new CliInputError("无法识别该命令。请执行 daijob --help 查看可用命令。");
    }
    parent = command;
    command = typeof candidate === "function" ? await candidate() : await candidate;
    remaining = remaining.slice(index + 1);
  }
  return { command, parent };
}

/** Unlike citty.runMain, this boundary never prints Error objects or calls process.exit. */
export async function runCli<Args extends ArgsDef>(
  root: CommandDef<Args>,
  options: CliRunnerOptions,
): Promise<0 | 1> {
  const writeOutput = options.writeOutput ?? ((text: string) => process.stdout.write(text));
  const writeError = options.writeError ?? ((text: string) => process.stderr.write(text));
  try {
    const separatorIndex = options.rawArgs.indexOf("--");
    const flags = separatorIndex < 0 ? options.rawArgs : options.rawArgs.slice(0, separatorIndex);
    if (flags.some((argument) => argument === "--help" || argument === "-h")) {
      const { command, parent } = await helpTarget(root, flags);
      writeOutput(`${await renderUsage(command, parent)}\n`);
    } else if (
      options.rawArgs.length === 1 &&
      (options.rawArgs[0] === "--version" || options.rawArgs[0] === "-v")
    ) {
      const meta = typeof root.meta === "function" ? await root.meta() : await root.meta;
      if (!meta?.version) {
        throw new CliInputError("当前命令未提供版本信息。");
      }
      writeOutput(`${meta.version}\n`);
    } else {
      await runCommand(root, { rawArgs: options.rawArgs });
    }
    return 0;
  } catch (error) {
    writeError(`${formatCliError(error)}\n`);
    return 1;
  }
}
