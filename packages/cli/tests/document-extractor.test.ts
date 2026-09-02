import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";
import { createResumeDocumentExtractor, maximumResumeFileSize } from "../src/profiles/index.js";

function createPdf(text: string): Buffer {
  const escapedText = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const stream = text ? `BT /F1 12 Tf 72 720 Td (${escapedText}) Tj ET` : "";
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += object;
  }
  const crossReferenceOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF\n`;
  return Buffer.from(pdf);
}

async function withTemporaryDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "daijob-resume-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("extracts fixed MD, TXT, text PDF, and DOCX resume samples", async () => {
  await withTemporaryDirectory(async (directory) => {
    await writeFile(join(directory, "resume.md"), "\uFEFF# 档案甲\r\nTypeScript 工程师\r\n", "utf8");
    await writeFile(join(directory, "resume.txt"), "李四\nNode.js 工程师\n", "utf8");
    await writeFile(join(directory, "resume.pdf"), createPdf("Alice Resume"));
    await copyFile(
      fileURLToPath(
        new URL("../node_modules/mammoth/test/test-data/single-paragraph.docx", import.meta.url),
      ),
      join(directory, "resume.docx"),
    );

    const extractor = createResumeDocumentExtractor(directory);
    await expect(extractor.extract("resume.md")).resolves.toMatchObject({
      format: "md",
      text: "# 档案甲\nTypeScript 工程师",
    });
    await expect(extractor.extract("resume.txt")).resolves.toMatchObject({
      format: "txt",
      text: "李四\nNode.js 工程师",
    });
    await expect(extractor.extract("resume.pdf")).resolves.toMatchObject({
      format: "pdf",
      text: "Alice Resume",
    });
    const docx = await extractor.extract("resume.docx");
    expect(docx.format).toBe("docx");
    expect(docx.text).not.toHaveLength(0);
  });
});

test("returns actionable errors for scanned, damaged, unsupported, missing, and oversized files", async () => {
  await withTemporaryDirectory(async (directory) => {
    await writeFile(join(directory, "scanned.pdf"), createPdf(""));
    await writeFile(join(directory, "damaged.docx"), "not a zip", "utf8");
    await writeFile(join(directory, "legacy.doc"), "legacy", "utf8");
    await writeFile(join(directory, "large.txt"), Buffer.alloc(maximumResumeFileSize + 1));
    const extractor = createResumeDocumentExtractor(directory);

    await expect(extractor.extract("scanned.pdf")).rejects.toMatchObject({
      code: "scanned-pdf",
      suggestion: expect.stringContaining("OCR"),
    });
    await expect(extractor.extract("damaged.docx")).rejects.toMatchObject({
      code: "damaged-document",
    });
    await expect(extractor.extract("legacy.doc")).rejects.toMatchObject({
      code: "unsupported-format",
    });
    await expect(extractor.extract("https://example.com/resume.pdf")).rejects.toMatchObject({
      code: "unsupported-format",
      message: expect.stringContaining("网络"),
    });
    await expect(extractor.extract("missing.md")).rejects.toMatchObject({
      code: "file-not-found",
    });
    await expect(extractor.extract("large.txt")).rejects.toMatchObject({
      code: "file-too-large",
    });
  });
});
