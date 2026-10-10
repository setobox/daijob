import { test, expect } from "vite-plus/test";
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { getDocumentProxy, extractText } from "unpdf";
import { createApp } from "../src/app.js";
test("Chinese PDF contains copyable text across pages and old file never changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "daijob-pdf-"));
  const { app, entries, resumes, store } = await createApp({ dataDir: dir });
  try {
    const entry = entries.create({
      kind: "project",
      title: "脱敏商城项目",
      body: Array.from(
        { length: 24 },
        (_, i) =>
          `第 ${i + 1} 项：负责前端支付模块设计与开发，使用类型约束和自动化测试保障功能质量。\n完成可复用组件建设，改善交互流程。`,
      ).join("\n\n"),
    });
    const resume = resumes.create({
      title: "测试工程师",
      targetRole: "前端工程师",
      jd: "",
      blocks: [
        {
          id: "test",
          entryId: entry.id,
          revisionId: entry.revisionId,
          expression: entry.revision.content.body,
          visible: true,
        },
      ],
    });
    const response = await app.inject({
      method: "POST",
      url: `http://127.0.0.1:4317/api/resumes/${resume.id}/exports`,
      payload: { baseRevisionId: resume.revisionId, note: "脱敏验证" },
    });
    expect(response.statusCode).toBe(200);
    const taskId = (response.json() as { id: string }).id;
    let result: { status: string; resultId?: string; message?: string } = { status: "running" };
    for (let i = 0; i < 100 && result.status === "running"; i++) {
      await setTimeout(100);
      result = (await app.inject({ url: `http://127.0.0.1:4317/api/tasks/${taskId}` })).json();
    }
    expect(result.status, result.message).toBe("completed");
    const file = await readFile(join(dir, "exports", `${result.resultId}.pdf`));
    const pdf = await getDocumentProxy(new Uint8Array(file));
    try {
      const extracted = await extractText(pdf, { mergePages: true });
      expect(extracted.totalPages).toBeGreaterThan(1);
      expect(extracted.text).toContain("脱敏商城项目");
      expect(extracted.text).toContain("第 24 项");
    } finally {
      await pdf.cleanup();
    }
    entries.save(entry.id, {
      baseRevisionId: entry.revisionId,
      content: { ...entry.revision.content, body: "已更新" },
    });
    const download = await app.inject({
      url: `http://127.0.0.1:4317/api/exports/${result.resultId}/download`,
    });
    expect(download.rawPayload.equals(file)).toBe(true);
    expect(() =>
      store.db.prepare("UPDATE records SET data=data WHERE kind='export'").run(),
    ).toThrow("Immutable");
    await mkdir("../../.artifacts", { recursive: true });
    await writeFile("../../.artifacts/pdf-validation.pdf", file);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 20000);
