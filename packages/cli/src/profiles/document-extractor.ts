import { readFile, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { ProfileError } from "./errors.js";
import type { ExtractedResume } from "./types.js";

const supportedFormats = new Map<string, ExtractedResume["format"]>([
  [".md", "md"],
  [".txt", "txt"],
  [".pdf", "pdf"],
  [".docx", "docx"],
]);

export const maximumResumeFileSize = 10 * 1024 * 1024;
export const maximumResumeTextLength = 200_000;

export interface ResumeDocumentExtractor {
  extract(path: string, options?: { signal?: AbortSignal }): Promise<ExtractedResume>;
}

function normalizeText(text: string): string {
  return text
    .replace(/^\uFEFF/u, "")
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .trim();
}

function isErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function assertExtractedText(format: ExtractedResume["format"], text: string): string {
  const normalizedText = normalizeText(text);
  if (!normalizedText) {
    if (format === "pdf") {
      throw new ProfileError(
        "scanned-pdf",
        "PDF 中未检测到可复制文本，可能是扫描件。",
        "MVP 暂不支持 OCR，请改用文本型 PDF、DOCX、MD 或 TXT 文件。",
      );
    }
    throw new ProfileError(
      "empty-document",
      "简历文件没有可用文本。",
      "请确认文件内容不为空，然后重新执行 /add。",
    );
  }

  if (normalizedText.length > maximumResumeTextLength) {
    throw new ProfileError(
      "file-too-large",
      "简历提取后的文本过长。",
      `请将简历精简到 ${maximumResumeTextLength.toLocaleString("en-US")} 个字符以内。`,
    );
  }
  return normalizedText;
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const document = await getDocumentProxy(new Uint8Array(buffer));
  try {
    const result = await extractText(document, { mergePages: true });
    return result.text;
  } finally {
    await document.cleanup();
  }
}

async function extractDocx(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  const extractionError = result.messages.find((message) => message.type === "error");
  if (extractionError && !result.value.trim()) {
    throw extractionError.error;
  }
  return result.value;
}

export function createResumeDocumentExtractor(
  currentDirectory = process.cwd(),
): ResumeDocumentExtractor {
  return {
    async extract(inputPath, options) {
      const trimmedPath = inputPath.trim();
      if (/^https?:\/\//iu.test(trimmedPath)) {
        throw new ProfileError(
          "unsupported-format",
          "不支持网络简历地址。",
          "请先将文件下载到本地，再把本地路径传给 /add。",
        );
      }

      const absolutePath = resolve(currentDirectory, trimmedPath);
      const format = supportedFormats.get(extname(absolutePath).toLowerCase());
      if (!format) {
        throw new ProfileError(
          "unsupported-format",
          `不支持该简历格式：${extname(absolutePath) || "无扩展名"}`,
          "MVP 仅支持 .md、.txt、文本型 .pdf 和 .docx；不支持旧 .doc 或 OCR。",
        );
      }

      options?.signal?.throwIfAborted();
      let fileStats;
      try {
        fileStats = await stat(absolutePath);
      } catch (error) {
        if (isErrorCode(error, "ENOENT")) {
          throw new ProfileError(
            "file-not-found",
            `找不到简历文件：${absolutePath}`,
            "请检查路径后重新执行 /add。",
            error,
          );
        }
        throw error;
      }

      if (!fileStats.isFile()) {
        throw new ProfileError(
          "file-not-found",
          `简历路径不是文件：${absolutePath}`,
          "请选择一个具体的简历文件。",
        );
      }
      if (fileStats.size === 0) {
        throw new ProfileError("empty-document", "简历文件为空。", "请提供包含文本的简历文件。");
      }
      if (fileStats.size > maximumResumeFileSize) {
        throw new ProfileError(
          "file-too-large",
          "简历文件超过 10 MiB 限制。",
          "请压缩或精简文件后重新导入。",
        );
      }

      const buffer = await readFile(absolutePath);
      options?.signal?.throwIfAborted();
      try {
        const text =
          format === "md" || format === "txt"
            ? buffer.toString("utf8")
            : format === "pdf"
              ? await extractPdf(buffer)
              : await extractDocx(buffer);
        options?.signal?.throwIfAborted();
        return { format, path: absolutePath, text: assertExtractedText(format, text) };
      } catch (error) {
        if (error instanceof ProfileError || options?.signal?.aborted) {
          throw error;
        }
        throw new ProfileError(
          "damaged-document",
          `无法解析简历文件：${absolutePath}`,
          "请确认文件没有损坏，并使用受支持的格式重新导入。",
          error,
        );
      }
    },
  };
}
