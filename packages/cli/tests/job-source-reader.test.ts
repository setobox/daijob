import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createJobSourceReader } from "../src/jobs/index.js";
import { createResumeDocumentExtractor } from "../src/profiles/index.js";

test("preserves multiline JD text and reads a local JD file through the shared extractor", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-source-"));
  try {
    await writeFile(join(directory, "jd.md"), "# 示例岗位\r\n\r\n要求 TypeScript\r\n", "utf8");
    const reader = createJobSourceReader(createResumeDocumentExtractor(directory), directory);

    await expect(reader.read("第一行\n第二行", { mode: "auto" })).resolves.toEqual({
      kind: "text",
      text: "第一行\n第二行",
    });
    await expect(reader.read("jd.md", { mode: "auto" })).resolves.toMatchObject({
      kind: "file",
      text: "# 示例岗位\n\n要求 TypeScript",
      path: join(directory, "jd.md"),
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("returns actionable errors for missing files, network URLs, and empty JD text", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-source-error-"));
  try {
    const reader = createJobSourceReader(createResumeDocumentExtractor(directory), directory);
    await expect(reader.read("missing.md")).rejects.toMatchObject({
      code: "file-not-found",
      suggestion: expect.stringContaining("路径"),
    });
    await expect(reader.read("https://example.com/job.pdf")).rejects.toMatchObject({
      code: "unsupported-format",
    });
    await expect(reader.read("", { mode: "text" })).rejects.toMatchObject({
      code: "empty-jd",
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
