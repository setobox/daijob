import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSite } from "./docs/site.ts";
import { checkPublicContent } from "./public-content.ts";
import { checkHistory, prepareVersion } from "./version.ts";

const manifests = [
  "package.json",
  ...["apps", "packages"].flatMap((root) =>
    readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(root, entry.name, "package.json")),
  ),
];
const packages = manifests.map((path) => {
  const content = readFileSync(path, "utf8");
  const data: unknown = JSON.parse(content);
  if (typeof data !== "object" || !data || !("version" in data) || typeof data.version !== "string")
    throw new Error(`${path} 缺少版本号`);
  return { path, content, version: data.version };
});
const version = packages[0]?.version ?? "";
for (const pkg of packages) {
  if (pkg.version !== version) throw new Error(`${pkg.path} 的版本与根目录不一致`);
}

const history = readFileSync("CHANGELOG.md", "utf8").replaceAll("\r\n", "\n");
checkHistory(version, history);
checkPublicContent();
const archive = `daijob-${version}.tgz`;
const guides = ["README.md", "docs/cli.md"].map((path) => {
  const content = readFileSync(path, "utf8");
  if (!content.includes(`npm install --global ./${archive}`)) {
    throw new Error(`${path} 的安装命令与当前版本不一致`);
  }
  return { path, content };
});
const [command, change = ""] = process.argv.slice(2);

if (command === "prepare") {
  const next = prepareVersion(version, change, history, new Date().toISOString().slice(0, 10));
  const edits = packages.map(({ path, content }) => {
    const value = content.replace(/^(  "version": )"[^"]+"/m, `$1"${next.version}"`);
    if (value === content) throw new Error(`请先格式化 ${path}`);
    return { path, value };
  });
  for (const { path, content } of guides) {
    edits.push({ path, value: content.replaceAll(archive, `daijob-${next.version}.tgz`) });
  }
  for (const { path, value } of edits) writeFileSync(path, value);
  writeFileSync("CHANGELOG.md", next.history);
  process.stdout.write(`已准备 v${next.version}。请重新构建并运行 release:check。\n`);
} else if (command === "check") {
  if (
    process.env.GITHUB_REF_TYPE === "tag" &&
    (process.env.GITHUB_REF_NAME !== `v${version}` || /^## 待发布$/m.test(history))
  ) {
    throw new Error("标签与版本不一致，或仍有待发布条目");
  }
  const installed = execFileSync(process.execPath, ["apps/cli/dist/index.mjs", "--version"], {
    encoding: "utf8",
  }).trim();
  if (installed !== version) throw new Error("请重新构建命令行程序");
  const site = makeSite(version);
  for (const folder of ["docs/dist", "apps/web/dist/docs", "apps/cli/dist/web/docs"]) {
    for (const [name, content] of site) {
      const path = join(folder, name);
      if (!readFileSync(path).equals(Buffer.from(content)))
        throw new Error(`${path} 与手册源文件不一致，请重新构建`);
    }
  }
  process.stdout.write(`Daijob v${version} · 版本与更新记录一致\n`);
} else {
  throw new Error("请选择 prepare 或 check");
}
