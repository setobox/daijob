import { randomUUID } from "node:crypto";
import { linkSync } from "node:fs";
import { open, realpath, stat, unlink } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import type { ProfileStore } from "../profile/store.ts";
import { renderMarkdown } from "./markdown.ts";

export type ExportStage = "writing" | "ready" | "committed";
export type ExportResult =
  | { status: "succeeded"; path: string; warning?: string }
  | { status: "cancelled" | "failed"; message: string };
export function validateFilename(filename: string): string {
  if (
    !filename ||
    filename !== filename.trim() ||
    Buffer.byteLength(filename, "utf8") > 200 ||
    /[<>:"/\\|?*\p{Cc}]/u.test(filename) ||
    /[. ]$/.test(filename) ||
    !filename.endsWith(".md") ||
    !filename.slice(0, -3).trim() ||
    filename.startsWith(".") ||
    /^(CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])(?:\.|$)/i.test(filename)
  )
    throw new Error("文件名须为单个 .md 文件名，不能含路径、控制字符或 Windows 保留名称");
  return filename;
}
export function defaultFilename(title: string): string {
  const candidate = `${title
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, "-")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 40)}.md`;
  try {
    return validateFilename(candidate);
  } catch {
    return "简历.md";
  }
}
class Cancelled extends Error {}
function checkCancellation(signal?: AbortSignal) {
  if (signal?.aborted) throw new Cancelled("已取消，可重新导出");
}
function errorMessage(error: unknown): string {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  if (code === "EEXIST") return "同名文件已存在，请修改文件名；已有文件未覆盖";
  if (code === "ENOSPC") return "磁盘空间不足，请更换目录后重试";
  if (code === "ENOTSUP" || code === "EXDEV") return "目标文件系统不支持安全提交，请更换目录后重试";
  if (code === "ENOENT" || code === "ENOTDIR") return "目标目录不存在，请填写已有目录后重试";
  if (code === "EACCES" || code === "EPERM")
    return "目标目录无法写入或不支持安全提交，请更换目录后重试";
  return error instanceof Error ? error.message : "文件写入失败，请检查目标目录后重试";
}
export async function exportResume({
  store,
  resumeId,
  revision,
  directory,
  filename,
  signal,
  onStage,
}: {
  store: ProfileStore;
  resumeId: string;
  revision: number;
  directory: string;
  filename: string;
  signal?: AbortSignal;
  onStage?: (stage: ExportStage) => void;
}): Promise<ExportResult> {
  let temporary: string | undefined;
  let committed: string | undefined;
  let failure: unknown;
  let cleanupWarning: string | undefined;
  try {
    checkCancellation(signal);
    validateFilename(filename);
    if (!isAbsolute(directory)) throw new Error("请填写已有目录的完整路径");
    const markdown = store.withConfirmedResume(resumeId, revision, renderMarkdown);
    const targetDirectory = await realpath(resolve(directory));
    const identity = await stat(targetDirectory);
    if (!identity.isDirectory()) throw new Error("目标路径须为已有目录");
    const target = join(targetDirectory, filename);
    checkCancellation(signal);
    const tempPath = join(targetDirectory, `.daijob-resume-${randomUUID()}.tmp`);
    const file = await open(tempPath, "wx", 0o600);
    temporary = tempPath;
    try {
      onStage?.("writing");
      checkCancellation(signal);
      await file.writeFile(markdown, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    checkCancellation(signal);
    const currentIdentity = await stat(targetDirectory);
    if (identity.dev !== currentIdentity.dev || identity.ino !== currentIdentity.ino)
      throw new Error("目标目录已变化，请重新选择目录");
    onStage?.("ready");
    checkCancellation(signal);
    store.withConfirmedResume(resumeId, revision, (resume) => {
      if (renderMarkdown(resume) !== markdown) throw new Error("简历正文已变化，请重新确认");
      checkCancellation(signal);
      // Same-directory hard link commits a complete file atomically and never replaces an entry.
      linkSync(tempPath, target);
      committed = target;
      return target;
    });
    onStage?.("committed");
  } catch (error) {
    failure = error;
  } finally {
    if (temporary) {
      try {
        await unlink(temporary);
      } catch (error) {
        cleanupWarning = `临时文件清理失败：${temporary}；${errorMessage(error)}`;
      }
    }
  }
  if (committed)
    return {
      status: "succeeded",
      path: committed,
      ...(cleanupWarning || failure
        ? { warning: cleanupWarning ?? `文件已提交；${errorMessage(failure)}` }
        : {}),
    };
  return {
    status: failure instanceof Cancelled ? "cancelled" : "failed",
    message: `${errorMessage(failure)}${cleanupWarning ? `；${cleanupWarning}` : ""}`,
  };
}
