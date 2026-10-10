export const slashCommandNames = [
  "/add",
  "/agent",
  "/delete",
  "/export",
  "/help",
  "/job",
  "/list",
  "/provider",
  "/refresh",
  "/resume",
] as const;

export interface SlashCompletion {
  value: string;
  candidates: readonly string[];
}

function commonPrefix(values: readonly string[]): string {
  if (values.length === 0) {
    return "";
  }
  let prefix = values[0]!;
  for (const value of values.slice(1)) {
    while (!value.startsWith(prefix)) {
      prefix = prefix.slice(0, -1);
    }
  }
  return prefix;
}

export function completeSlashCommand(value: string): SlashCompletion | undefined {
  if (!value.startsWith("/") || /\s/u.test(value)) {
    return undefined;
  }
  const candidates = slashCommandNames.filter((command) => command.startsWith(value));
  if (candidates.length === 0) {
    return { value, candidates };
  }
  return {
    value: candidates.length === 1 ? `${candidates[0]} ` : commonPrefix(candidates),
    candidates,
  };
}
