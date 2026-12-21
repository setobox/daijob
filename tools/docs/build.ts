import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import packageInfo from "../../package.json" with { type: "json" };
import { makeSite, root } from "./site.ts";

const files = makeSite(packageInfo.version);
for (const [name, content] of files) {
  const path = join(root, "docs", "dist", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
process.stdout.write(`使用手册 v${packageInfo.version} · docs/dist/index.html\n`);
