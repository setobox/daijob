import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { DomainError } from "@daijob/core";

export async function extractDocument(name: string, buffer: Buffer): Promise<string> {
  if (!buffer.length || buffer.length > 10 * 1024 * 1024)
    throw new DomainError("请选择非空且不超过 10 MiB 的文件。");
  const ext = name.split(".").at(-1)?.toLowerCase();
  let text: string;
  try {
    if (ext === "md" || ext === "txt")
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    else if (ext === "docx") text = (await mammoth.extractRawText({ buffer })).value;
    else if (ext === "pdf") {
      const doc = await getDocumentProxy(new Uint8Array(buffer));
      try {
        text = (await extractText(doc, { mergePages: true })).text;
      } finally {
        await doc.cleanup();
      }
    } else throw new DomainError("支持 MD、TXT、文本型 PDF 和 DOCX 文件。");
  } catch (e) {
    if (e instanceof DomainError) throw e;
    throw new DomainError("无法解析文件，请检查格式、编码或文件是否损坏。");
  }
  text = text.replace(/^\uFEFF/u, "").trim();
  if (!text) throw new DomainError("未检测到可复制文本，扫描 PDF 暂不支持。");
  if (text.length > 200000) throw new DomainError("文件文字超过 20 万字限制，请拆分后导入。");
  return text;
}
