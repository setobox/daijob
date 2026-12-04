import { randomUUID } from "node:crypto";
import { basename, extname } from "node:path";
import type { ProfileStore } from "../profile/store.ts";
import type { Source } from "./contracts.ts";
import { readInputFile, type Asset } from "./assets.ts";

/** Only parse data, never shell syntax. Quoted paths may include spaces and Chinese. */
export function parsePaths(input: string): string[] {
  const paths: string[] = [];
  let index = 0;
  while (index < input.length) {
    while (/\s/.test(input[index] ?? "") && index < input.length) index++;
    if (index === input.length) break;
    const quote = input[index] === '"' || input[index] === "'" ? input[index++] : null;
    const start = index;
    while (
      index < input.length &&
      (quote ? input[index] !== quote : !/\s/.test(input[index] ?? ""))
    )
      index++;
    if (quote && input[index] !== quote) throw new Error("路径引号未闭合");
    const value = input.slice(start, index);
    if (!value || value.includes("\0")) throw new Error("路径不能为空或含空字符");
    paths.push(value);
    if (quote) index++;
    if (index < input.length && !/\s/.test(input[index] ?? ""))
      throw new Error("多个路径请用空格分隔");
  }
  if (!paths.length) throw new Error("请填写文件路径");
  return paths;
}
export function looksLikePaths(input: string): boolean {
  try {
    return parsePaths(input).every(
      (path) =>
        /^(?:[a-z]:[\\/]|\/|\.{1,2}[\\/])/i.test(path) &&
        /\.(?:txt|md|markdown|png|jpe?g|gif|webp|pdf|docx)$/i.test(path),
    );
  } catch {
    return false;
  }
}
export type Imported = { kind: "text"; source: Source } | { kind: "image"; asset: Asset };
export function importFiles(store: ProfileStore, paths: string[]): Imported[] {
  // Read/validate the entire batch before saving any provenance or changing the draft.
  const prepared = paths.map((path) => {
    const extension = extname(path).toLowerCase();
    if ([".txt", ".md", ".markdown"].includes(extension)) {
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
          readInputFile(path, 5 * 1024 * 1024),
        );
      } catch (cause) {
        throw new Error("文本文件不可读或编码不支持；请使用 UTF-8 TXT／Markdown", { cause });
      }
      if (!text.trim()) throw new Error("文本文件为空");
      if (text.includes("\0")) throw new Error("文本文件含二进制内容或不支持的编码");
      return {
        kind: "text" as const,
        source: {
          id: randomUUID(),
          revision: 1,
          kind: "source" as const,
          origin: {
            kind: "file" as const,
            filename: basename(path),
            format: extension === ".txt" ? ("txt" as const) : ("markdown" as const),
          },
          text,
        },
      };
    }
    if (![".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(extension))
      throw new Error(
        "不支持的文件格式；可导入 TXT、Markdown、PNG、JPEG、GIF、WebP，不解析 PDF／DOCX",
      );
    return { kind: "image" as const, asset: store.prepareImage(path) };
  });
  store.saveImports(prepared);
  return prepared;
}
