import { stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import type { ResumeDocumentExtractor } from "../profiles/index.js";
import { ProfileError } from "../profiles/index.js";
import { JobError } from "./errors.js";
import type { ResolvedJobSource } from "./types.js";

const fileExtensions = new Set([".md", ".txt", ".pdf", ".docx"]);
const maximumJobTextLength = 200_000;

export interface JobSourceReader {
  read(
    value: string,
    options?: { mode?: "auto" | "text" | "file"; signal?: AbortSignal },
  ): Promise<ResolvedJobSource>;
}

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function normalizeText(text: string): string {
  return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim();
}

function validateText(text: string): string {
  const normalized = normalizeText(text);
  if (!normalized) {
    throw new JobError("empty-jd", "JD 内容为空。", "请粘贴 JD 文本或提供本地 JD 文件路径。");
  }
  if (normalized.length > maximumJobTextLength) {
    throw new JobError(
      "file-too-large",
      "JD 文本超过 200,000 字符限制。",
      "请精简 JD 后重新执行 /job。",
    );
  }
  return normalized;
}

function mapDocumentError(error: ProfileError): JobError {
  const code =
    error.code === "file-not-found"
      ? "file-not-found"
      : error.code === "unsupported-format"
        ? "unsupported-format"
        : error.code === "file-too-large"
          ? "file-too-large"
          : "damaged-document";
  return new JobError(
    code,
    error.message.replaceAll("简历", "JD"),
    error.suggestion?.replaceAll("简历", "JD"),
    error,
  );
}

export function createJobSourceReader(
  extractor: ResumeDocumentExtractor,
  currentDirectory = process.cwd(),
): JobSourceReader {
  return {
    async read(value, options) {
      const input = value.trim();
      if (!input) {
        return { kind: "text", text: validateText(input) };
      }
      if (/^https?:\/\//iu.test(input)) {
        throw new JobError(
          "unsupported-format",
          "不支持网络 JD 地址。",
          "请粘贴 JD 文本，或先下载为本地 MD、TXT、文本型 PDF 或 DOCX 文件。",
        );
      }

      options?.signal?.throwIfAborted();
      const absolutePath = resolve(currentDirectory, input);
      const extensionLooksLikeFile = fileExtensions.has(extname(absolutePath).toLowerCase());
      let isFile = false;
      if (options?.mode !== "text" && !input.includes("\n")) {
        try {
          isFile = (await stat(absolutePath)).isFile();
        } catch (error) {
          if (!hasErrorCode(error, "ENOENT")) {
            throw error;
          }
        }
      }

      const shouldReadFile = options?.mode === "file" || isFile || extensionLooksLikeFile;
      if (!shouldReadFile) {
        return { kind: "text", text: validateText(input) };
      }

      try {
        const extracted = await extractor.extract(
          absolutePath,
          options?.signal === undefined ? {} : { signal: options.signal },
        );
        return { kind: "file", path: extracted.path, text: validateText(extracted.text) };
      } catch (error) {
        if (error instanceof ProfileError) {
          throw mapDocumentError(error);
        }
        throw error;
      }
    },
  };
}
