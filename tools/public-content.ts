import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const internalCopy =
  /(?:测|调)试|示例|样例|演示|即将推出|待后续实现|施工中|\b(?:demo|mock|dummy|lorem ipsum|TODO|FIXME|WIP|Phase \d+)\b/iu;

function checkCopy(path: string) {
  const text = readFileSync(path, "utf8");
  const match = internalCopy.exec(text);
  if (match) throw new Error(`${path} 包含内部文案「${match[0]}」`);
  return text;
}

export function checkPublicContent() {
  const docs = readdirSync("docs")
    .filter((name) => name.endsWith(".md"))
    .map((name) => join("docs", name));
  for (const path of [
    "README.md",
    "apps/cli/README.md",
    "CONTRIBUTING.md",
    "CHANGELOG.md",
    ...docs,
  ]) {
    const text = checkCopy(path);
    for (const [, target] of text.matchAll(/(?:\]\(|(?:src|href)=")([^")#\s]+)/gu)) {
      if (!target || /^https?:\/\//.test(target)) continue;
      if (!existsSync(resolve(dirname(path), target)))
        throw new Error(`${path} 引用不存在的文件：${target}`);
    }
  }
  for (const dir of ["apps/web/src", "apps/server/src", "apps/cli/src", "packages/core/src"]) {
    for (const path of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(path) || /\.test\.|^testing[\\/]/.test(path)) continue;
      checkCopy(join(dir, path));
    }
  }
}
