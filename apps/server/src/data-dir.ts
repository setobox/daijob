import { createHash } from "node:crypto";
import { resolve } from "node:path";

export { dataDirectory as resolveDataDir } from "@daijob/core";

export function dataDirectoryId(directory: string): string {
  return createHash("sha256").update(resolve(directory)).digest("hex").slice(0, 12);
}
