import { access, readFile } from "node:fs/promises";
import { dirname, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ProfileError } from "./errors.js";

export interface ProfileTemplateOptions {
  startDirectory?: string;
}

export async function locateProfileTemplate(options: ProfileTemplateOptions = {}): Promise<string> {
  let directory = resolve(options.startDirectory ?? dirname(fileURLToPath(import.meta.url)));
  const root = parse(directory).root;

  while (true) {
    const candidate = resolve(directory, "templates/profile.md");
    try {
      await access(candidate);
      return candidate;
    } catch {
      if (directory === root) {
        break;
      }
      directory = dirname(directory);
    }
  }

  throw new ProfileError(
    "template-not-found",
    "找不到个人信息模板 templates/profile.md。",
    "请确认安装包完整，或从项目根目录重新构建 daijob。",
  );
}

export async function readProfileTemplate(options?: ProfileTemplateOptions): Promise<string> {
  const templatePath = await locateProfileTemplate(options);
  return readFile(templatePath, "utf8");
}
