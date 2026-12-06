import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import {
  mediaType,
  type Imported,
  type ProfileStore,
  type Session,
  type Source,
} from "@daijob/core";
import {
  importExtensions,
  importFileCount,
  importFileLimit,
  type ImportDocument,
} from "@daijob/core/schema";
import { extractRawText } from "mammoth";
import { extractText } from "unpdf";
import { z } from "zod";

export const batchFileLimit = 5 * importFileLimit;
export type ImportInput = { text: string } | { files: File[] };
export const importTextSchema = z.strictObject({
  text: z
    .string()
    .max(500_000)
    .refine((text) => !!text.trim() && !text.includes("\0")),
});
const images: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export class ImportMaterialError extends Error {
  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export function fileProblem(files: File[]) {
  if (!files.length || files.length > importFileCount) return "INVALID_IMPORT_REQUEST";
  if (
    files.some((file) => file.size > importFileLimit) ||
    files.reduce((sum, file) => sum + file.size, 0) > batchFileLimit
  )
    return "IMPORT_TOO_LARGE";
  if (
    files.some((file) => !file.size || !importExtensions.includes(extname(file.name).toLowerCase()))
  )
    return "IMPORT_FILE_TYPE";
}

export async function prepareMaterials(
  store: ProfileStore,
  input: ImportInput,
  signal: AbortSignal,
  onFile: (index: number, total: number) => void,
): Promise<Imported[]> {
  if ("text" in input)
    return [
      {
        kind: "text",
        source: {
          id: randomUUID(),
          revision: 1,
          kind: "source",
          origin: { kind: "paste" },
          text: input.text,
        },
      },
    ];
  const materials: Imported[] = [];
  for (const [index, file] of input.files.entries()) {
    signal.throwIfAborted();
    onFile(index + 1, input.files.length);
    const data = Buffer.from(await file.arrayBuffer());
    const name = file.name.split(/[\\/]/).at(-1) ?? file.name;
    const extension = extname(name).toLowerCase();
    const id = randomUUID();
    try {
      if (images[extension]) {
        if (mediaType(data) !== images[extension]) throw new Error("图片格式不匹配");
        const asset = store.prepareImageUpload(name, data);
        materials.push(
          { kind: "image", asset },
          {
            kind: "text",
            source: {
              id,
              revision: 1,
              kind: "source",
              origin: { kind: "image-file", asset: { id: asset.id, revision: asset.revision } },
              text: "",
            },
          },
        );
        continue;
      }
      const format =
        extension === ".pdf"
          ? "pdf"
          : extension === ".docx"
            ? "docx"
            : extension === ".md"
              ? "markdown"
              : "txt";
      let text: string;
      if (format === "pdf") {
        if (!data.subarray(0, 1024).includes(Buffer.from("%PDF-")))
          throw new Error("PDF 格式不匹配");
        const extracted = await extractText(new Uint8Array(data), { mergePages: false });
        text = extracted.text.join("\n\n").replaceAll("\0", "").trim();
      } else if (format === "docx") {
        text = (await extractRawText({ buffer: data })).value.trim();
      } else {
        text = new TextDecoder("utf-8", { fatal: true }).decode(data);
      }
      if (text.includes("\0") || (!text.trim() && format !== "pdf"))
        throw new Error("文件没有可读取的文字");
      signal.throwIfAborted();
      materials.push({
        kind: "text",
        source: {
          id,
          revision: 1,
          kind: "source",
          text,
          origin: { kind: "file", filename: name, format, sha256: store.prepareSourceFile(data) },
        },
      });
    } catch (error) {
      signal.throwIfAborted();
      throw new ImportMaterialError(
        "IMPORT_FILE_TYPE",
        `无法读取「${name}」，请检查文件格式或重新导出。`,
        { cause: error },
      );
    }
  }
  return materials;
}

export function importSources(store: ProfileStore, session: Session): Source[] {
  return (session.resumeImport?.sources ?? []).flatMap(({ id, revision }) => {
    const source = store.getSource(id, revision);
    return source ? [source] : [];
  });
}

export function describeDocuments(
  store: ProfileStore,
  sources: Source[],
  transcriptions: Source[],
): ImportDocument[] {
  return sources.map((source) => {
    if (source.origin.kind === "file")
      return {
        id: source.id,
        name: source.origin.filename,
        text: source.text,
        attachment: "file",
      };
    if (source.origin.kind === "image-file") {
      const assetId = source.origin.asset.id;
      const transcript = transcriptions.find(
        (other) => other.origin.kind === "image-transcription" && other.origin.asset.id === assetId,
      );
      return {
        id: transcript?.id ?? source.id,
        name: store.getAsset(assetId)?.filename ?? "截图",
        text: transcript?.text ?? "",
        attachment: "image",
      };
    }
    return { id: source.id, name: "粘贴的文字", text: source.text };
  });
}
