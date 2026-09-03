import { basename } from "node:path";
import { z } from "zod";
import type { LocalDataStore } from "../storage/index.js";

const resumeFileNameSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => basename(value) === value, "简历文件必须位于 .daijob/resumes 目录内")
  .refine(
    (value) => value.toLowerCase().endsWith(".md") && value.length > 3 && !value.startsWith("."),
    "简历文件必须是 Markdown",
  );

export interface ResumeDocument {
  fileName: string;
  relativePath: string;
  absolutePath: string;
  markdown: string;
}

export interface ResumeService {
  create(fileStem: string, markdown: string): Promise<ResumeDocument>;
  list(): Promise<ResumeDocument[]>;
  read(fileName: string): Promise<ResumeDocument>;
  remove(fileName: string): Promise<void>;
}

function normalizeMarkdown(markdown: string): string {
  const normalized = markdown.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim();
  if (!normalized) {
    throw new Error("生成的简历内容为空。");
  }
  return `${normalized}\n`;
}

export function createResumeService(store: LocalDataStore): ResumeService {
  async function read(fileName: string): Promise<ResumeDocument> {
    const parsedFileName = resumeFileNameSchema.parse(fileName);
    const relativePath = `resumes/${parsedFileName}`;
    const markdown = await store.readText(relativePath);
    if (!markdown.trim()) {
      throw new Error(`简历文件为空：${store.resolvePath(relativePath)}`);
    }
    return {
      fileName: parsedFileName,
      relativePath,
      absolutePath: store.resolvePath(relativePath),
      markdown,
    };
  }

  return {
    async create(fileStem, markdown) {
      const normalized = normalizeMarkdown(markdown);
      const result = await store.writeVersionedMarkdown("resumes", fileStem, normalized);
      return {
        fileName: basename(result.relativePath),
        relativePath: result.relativePath,
        absolutePath: result.absolutePath,
        markdown: normalized,
      };
    },
    async list() {
      const fileNames = (await store.listEntries("resumes"))
        .filter((fileName) => resumeFileNameSchema.safeParse(fileName).success)
        .toSorted((left, right) => right.localeCompare(left));
      return Promise.all(fileNames.map(read));
    },
    read,
    async remove(fileName) {
      const parsedFileName = resumeFileNameSchema.parse(fileName);
      await store.removeFile(`resumes/${parsedFileName}`);
    },
  };
}

export { resumeFileNameSchema };
