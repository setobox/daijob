import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";

import {
  AssetSchema,
  MessageContentSchema,
  type Asset,
  type MessageContent,
} from "./asset-contracts.ts";
export { AssetSchema, MessageContentSchema, type Asset, type MessageContent };
export const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
export function mediaType(data: Buffer): Asset["mediaType"] {
  if (
    data.length >= 33 &&
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    data.toString("ascii", 12, 16) === "IHDR" &&
    data.readUInt32BE(16) > 0 &&
    data.readUInt32BE(20) > 0
  )
    return "image/png";
  if (
    data.length >= 4 &&
    data[0] === 255 &&
    data[1] === 216 &&
    data.at(-2) === 255 &&
    data.at(-1) === 217
  )
    return "image/jpeg";
  if (
    data.length >= 14 &&
    ["GIF87a", "GIF89a"].includes(data.toString("ascii", 0, 6)) &&
    data.readUInt16LE(6) > 0 &&
    data.readUInt16LE(8) > 0 &&
    data.at(-1) === 59
  )
    return "image/gif";
  if (
    data.length >= 20 &&
    data.toString("ascii", 0, 4) === "RIFF" &&
    data.toString("ascii", 8, 12) === "WEBP" &&
    data.readUInt32LE(4) + 8 === data.length
  )
    return "image/webp";
  throw new Error("图片格式无效或不支持；仅支持 PNG、JPEG、GIF、WebP");
}
export function readInputFile(path: string, limit: number): Buffer {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) throw new Error("不是普通文件");
    if (stat.size > limit) throw new Error("文件超过大小限制");
    const data = readFileSync(path);
    if (data.length > limit) throw new Error("文件超过大小限制");
    return data;
  } catch (cause) {
    throw new Error(
      "文件不可读或过大；请提供当前运行环境可访问的路径（WSL／容器需有实际路径映射）",
      { cause },
    );
  }
}
export function manageImage(directory: string, path: string): Asset {
  const data = readInputFile(path, 20 * 1024 * 1024);
  return manageImageBytes(directory, basename(path), data, resolve(path));
}
export function manageImageBytes(
  directory: string,
  filename: string,
  data: Buffer,
  path = filename,
): Asset {
  const type = mediaType(data);
  const expected: Record<string, Asset["mediaType"]> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
  };
  if (expected[extname(filename).toLowerCase()] !== type)
    throw new Error("图片扩展名与实际媒体类型不一致");
  const asset = AssetSchema.parse({
    id: randomUUID(),
    revision: 1,
    filename,
    mediaType: type,
    sha256: digest(data),
    bytes: data.length,
    origin: { kind: "file", path },
  });
  manageAttachment(directory, data);
  return asset;
}
export function manageAttachment(directory: string, data: Buffer): string {
  const hash = digest(data);
  const folder = resolve(directory, "attachments");
  mkdirSync(folder, { recursive: true });
  // Content-addressed immutable storage. A failed DB write may leave an unreferenced file,
  // but can never remove a file referenced by another message.
  const filename = resolve(folder, hash);
  try {
    writeFileSync(filename, data, { flag: "wx" });
  } catch (cause) {
    if (digest(readFileSync(filename)) !== hash) throw new Error("托管附件写入失败", { cause });
  }
  return hash;
}
export function readManagedAttachment(directory: string, hash: string): Buffer {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("附件引用无效");
  const data = readInputFile(resolve(directory, "attachments", hash), 20 * 1024 * 1024);
  if (digest(data) !== hash) throw new Error("托管附件已损坏，请重新导入");
  return data;
}
export function readManagedImage(directory: string, asset: Asset): Buffer {
  const data = readManagedAttachment(directory, asset.sha256);
  if (data.length !== asset.bytes || mediaType(data) !== asset.mediaType)
    throw new Error("托管图片缺失或已损坏，请重新导入");
  return data;
}
