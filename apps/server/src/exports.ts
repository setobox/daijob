import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import {
  Store,
  Entries,
  Resumes,
  DomainError,
  exportSchema,
  renderResume,
  now,
  type ExportSnapshot,
} from "@daijob/core";
import { Tasks } from "./tasks.js";
export class Exports {
  constructor(
    readonly store: Store,
    readonly entries: Entries,
    readonly resumes: Resumes,
    readonly tasks: Tasks,
    readonly dir: string,
  ) {}
  get(id: string) {
    return this.store.get("export", id, exportSchema);
  }
  list(resumeId: string) {
    this.resumes.get(resumeId);
    return this.store.list("export", exportSchema).filter((e) => e.resumeId === resumeId);
  }
  preview(resumeId: string) {
    const r = this.resumes.get(resumeId);
    return renderResume(
      r.revision.content,
      r.revision.content.blocks.map((b) => this.entries.revision(b.revisionId)),
    );
  }
  start(resumeId: string, baseRevisionId: string, note: string) {
    const resume = this.resumes.get(resumeId);
    if (resume.revisionId !== baseRevisionId)
      throw new DomainError("简历已修改，请刷新后导出。", 409);
    const id = randomUUID();
    const snapshot: ExportSnapshot = {
      id,
      resumeId,
      resumeRevisionId: baseRevisionId,
      content: resume.revision.content,
      entries: [...new Set(resume.revision.content.blocks.map((b) => b.revisionId))].map((id) =>
        this.entries.revision(id),
      ),
      templateVersion: 1,
      note,
      fileName: `${id}.pdf`,
      createdAt: now(),
    };
    return this.tasks.start("pdf", async (signal, progress) => {
      progress(10, "启动打印引擎");
      let browser;
      try {
        browser = await chromium.launch({ headless: true });
      } catch {
        throw new DomainError("打印引擎不可用，请先运行 pnpm pdf:setup。");
      }
      const cancel = () => {
        void browser.close().catch(() => {});
      };
      signal.addEventListener("abort", cancel, { once: true });
      try {
        signal.throwIfAborted();
        const page = await browser.newPage();
        await page.route("**/*", (route) => route.abort());
        await page.setContent(renderResume(snapshot.content, snapshot.entries), {
          waitUntil: "load",
        });
        await page.evaluate(() => document.fonts.ready);
        progress(65, "生成 A4 文件");
        signal.throwIfAborted();
        const pdf = await page.pdf({
          format: "A4",
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: true,
          headerTemplate: "<span></span>",
          footerTemplate:
            '<div style="font-size:8px;color:#777;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
        });
        signal.throwIfAborted();
        await mkdir(this.dir, { recursive: true });
        const path = join(this.dir, snapshot.fileName);
        await writeFile(path, pdf, { flag: "wx" });
        try {
          signal.throwIfAborted();
          this.store.put("export", id, exportSchema.parse(snapshot));
        } catch (error) {
          await unlink(path);
          throw error;
        }
        return id;
      } finally {
        signal.removeEventListener("abort", cancel);
        await browser.close();
      }
    });
  }
  async download(id: string) {
    const snapshot = this.get(id);
    return readFile(join(this.dir, snapshot.fileName));
  }
}
