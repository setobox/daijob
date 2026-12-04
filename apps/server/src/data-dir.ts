import { dataDirectory } from "@daijob/core";

export function resolveDataDir(explicit?: string): string {
  return dataDirectory(explicit ?? process.env.DAIJOB_HOME);
}
