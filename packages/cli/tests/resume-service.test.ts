import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createResumeService } from "../src/resumes/index.js";
import { LocalDataStore } from "../src/storage/index.js";

test("creates versioned Markdown resumes without overwriting earlier files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-resumes-"));
  const store = new LocalDataStore(join(directory, ".daijob"));
  try {
    await store.initialize();
    const resumes = createResumeService(store);
    const first = await resumes.create("示例科技-前端工程师-简历", "# 第一版");
    const second = await resumes.create("示例科技-前端工程师-简历", "# 第二版");

    expect(first.fileName).toBe("示例科技-前端工程师-简历(1).md");
    expect(second.fileName).toBe("示例科技-前端工程师-简历(2).md");
    expect((await resumes.read(first.fileName)).markdown).toBe("# 第一版\n");
    expect((await resumes.list()).map((resume) => resume.fileName)).toEqual([
      second.fileName,
      first.fileName,
    ]);
    await expect(resumes.read("../outside.md")).rejects.toThrow(
      "简历文件必须位于 .daijob/resumes 目录内",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
