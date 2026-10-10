import { defineCommand, type SubCommandsDef } from "citty";

type DaijobSubcommands = {
  [Name in
    | "tui"
    | "help"
    | "provider"
    | "list"
    | "agent"
    | "add"
    | "refresh"
    | "job"
    | "resume"
    | "export"
    | "delete"]: SubCommandsDef[string];
};

export function createRootCommand(subCommands: DaijobSubcommands) {
  return defineCommand({
    meta: {
      name: "daijob",
      version: "0.0.1",
      description: "Your personal job-search agent",
    },
    default: "tui",
    subCommands,
  });
}
