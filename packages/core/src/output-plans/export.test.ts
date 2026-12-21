import {
  mkdtempSync,
  realpathSync,
  rmSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { confirmFixture, applicationFixture } from "../testing/output-plans.ts";
import { answerQuestion, visitQuestion } from "../interaction/plan.ts";
import { exportResume, validateFilename, defaultFilename, type ExportStage } from "./export.ts";
import { renderMarkdown } from "./markdown.ts";
const fault = vi.hoisted(() => ({ write: false }));
vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const file = await actual.open(...args);
      if (fault.write) {
        fault.write = false;
        const write = file.writeFile.bind(file);
        file.writeFile = async () => {
          await write("partial data", "utf8");
          throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
        };
      }
      return file;
    },
  };
});
let path: string, output: string, store: ProfileStore;
beforeEach(() => {
  path = mkdtempSync(join(realpathSync.native(tmpdir()), "daijob-export-"));
  output = join(path, "输出目录");
  mkdirSync(output);
  store = new ProfileStore(join(path, "data"));
});
afterEach(() => {
  store.close();
  rmSync(path, { recursive: true, force: true });
});
function fixture() {
  const fact = store.saveManual({
    type: "project",
    name: "工具",
    contribution: "编写 Vue 工具\n提供说明",
  });
  const job = store.createJob("目标岗位");
  let resume = store.createResume("岗位简历", { kind: "job", jobId: job.id });
  resume = store.editResume(resume.id, resume.revision, {
    kind: "add",
    fact,
    part: "contribution",
  });
  resume = confirmFixture(store, resume);
  return {
    fact,
    job,
    resume,
    options: {
      store,
      resumeId: resume.id,
      revision: resume.revision,
      directory: output,
      filename: "简历 样本.md",
    },
  };
}
it.each([
  "",
  "..",
  "../a.md",
  "a/b.md",
  "a\\b.md",
  "C:a.md",
  "a:stream.md",
  "NUL.md",
  "con.name.md",
  "COM1.md",
  "lpt².md",
  "a?.md",
  "a*.md",
  "<a>.md",
  'a".md',
  "a|.md",
  "a\x00.md",
  "a\n.md",
  "a.md ",
  "a.md.",
  ".md",
  ".hidden.md",
  "a.txt",
  " 简历.md",
  `${"字".repeat(70)}.md`,
])("rejects invalid or unsafe filename %j", (name) =>
  expect(() => validateFilename(name)).toThrow("文件名"),
);
it("accepts Unicode filenames and produces a valid default for arbitrary titles", () => {
  expect(validateFilename("简历 (Vue) #2.md")).toBe("简历 (Vue) #2.md");
  for (const title of ["NUL", ".", "", "../a", "文字".repeat(300), "Vue:应用"])
    expect(() => validateFilename(defaultFilename(title))).not.toThrow();
});
it("exports identical UTF-8 preview bytes, preserves confirmed plan and cleans temporary file", async () => {
  const f = fixture();
  store.close();
  store = new ProfileStore(join(path, "data"));
  const result = await exportResume({ ...f.options, store });
  expect(result).toEqual({ status: "succeeded", path: join(output, f.options.filename) });
  expect(readFileSync(join(output, f.options.filename))).toEqual(
    Buffer.from(renderMarkdown(f.resume), "utf8"),
  );
  expect(store.getResume(f.resume.id)).toEqual(f.resume);
  expect(store.getFact(f.fact.id)).toEqual(f.fact);
  expect(readdirSync(output)).toEqual([f.options.filename]);
});
it("does not replace existing files or directories and allows retry with a new name", async () => {
  const f = fixture();
  writeFileSync(join(output, f.options.filename), "原有内容");
  expect(await exportResume(f.options)).toMatchObject({
    status: "failed",
    message: expect.stringContaining("同名"),
  });
  expect(readFileSync(join(output, f.options.filename), "utf8")).toBe("原有内容");
  mkdirSync(join(output, "directory.md"));
  expect(await exportResume({ ...f.options, filename: "directory.md" })).toMatchObject({
    status: "failed",
  });
  expect(await exportResume({ ...f.options, filename: "new.md" })).toMatchObject({
    status: "succeeded",
  });
  expect(readdirSync(output).some((name) => name.endsWith(".tmp"))).toBe(false);
});
it("permits only one winner for concurrent same-name exports", async () => {
  const f = fixture();
  const second = new ProfileStore(join(path, "data"));
  try {
    const results = await Promise.all([
      exportResume(f.options),
      exportResume({ ...f.options, store: second }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["failed", "succeeded"]);
    expect(readFileSync(join(output, f.options.filename), "utf8")).toBe(renderMarkdown(f.resume));
    expect(readdirSync(output)).toEqual([f.options.filename]);
  } finally {
    second.close();
  }
});
it.each(["before", "writing", "ready"] as const)(
  "cancels at %s without a final or temporary file, then retries",
  async (stage) => {
    const f = fixture();
    const abort = new AbortController();
    if (stage === "before") abort.abort();
    const result = await exportResume({
      ...f.options,
      signal: abort.signal,
      onStage: (current) => {
        if (current === stage) abort.abort();
      },
    });
    expect(result.status).toBe("cancelled");
    expect(readdirSync(output)).toEqual([]);
    expect(store.getResume(f.resume.id)).toEqual(f.resume);
    expect(await exportResume(f.options)).toMatchObject({ status: "succeeded" });
  },
);
it("reports a committed file as succeeded even when cancellation or callback failure arrives afterward", async () => {
  const f = fixture();
  const abort = new AbortController();
  const result = await exportResume({
    ...f.options,
    signal: abort.signal,
    onStage: (stage) => {
      if (stage === "committed") {
        abort.abort();
        throw new Error("late failure");
      }
    },
  });
  expect(result).toMatchObject({ status: "succeeded", path: join(output, f.options.filename) });
  expect(readFileSync(join(output, f.options.filename), "utf8")).toBe(renderMarkdown(f.resume));
  expect(readdirSync(output)).toEqual([f.options.filename]);
});
it.each(["profile", "source", "job", "resume"] as const)(
  "rechecks %s revisions immediately before commit",
  async (kind) => {
    const f = fixture();
    const result = await exportResume({
      ...f.options,
      onStage: (stage) => {
        if (stage !== "ready") return;
        if (kind === "profile") store.saveManual({ ...f.fact.content, name: "修改" }, f.fact);
        if (kind === "source") {
          const s = store.getSource(f.fact.sources[0]!.source.id)!;
          store.saveSource({ ...s, revision: s.revision + 1, text: "新版" });
        }
        if (kind === "job") store.saveJob(f.job.id, f.job.revision, { name: "新岗位", jd: null });
        if (kind === "resume")
          store.editResume(f.resume.id, f.resume.revision, {
            kind: "text",
            entryId: f.resume.plan.entries[0]!.id,
            text: "新版表述",
          });
      },
    });
    expect(result.status).toBe("failed");
    expect(readdirSync(output)).toEqual([]);
  },
);
it("rejects drafts, stale revisions and invalid directories while retaining retry inputs", async () => {
  const f = fixture();
  expect(await exportResume({ ...f.options, directory: "relative" })).toMatchObject({
    status: "failed",
    message: expect.stringContaining("完整路径"),
  });
  expect(await exportResume({ ...f.options, directory: join(output, "missing") })).toMatchObject({
    status: "failed",
  });
  expect(await exportResume({ ...f.options, revision: f.resume.revision - 1 })).toMatchObject({
    status: "failed",
  });
  expect(await exportResume(f.options)).toMatchObject({ status: "succeeded" });
  const r = store.editResume(f.resume.id, f.resume.revision, {
    kind: "lock",
    entryId: f.resume.plan.entries[0]!.id,
  });
  expect(
    await exportResume({ ...f.options, revision: r.revision, filename: "draft.md" }),
  ).toMatchObject({ status: "failed", message: expect.stringContaining("确认") });
  expect(readdirSync(output)).toEqual([f.options.filename]);
});
it("keeps a concurrent destination created at the last moment intact", async () => {
  const f = fixture();
  const result = await exportResume({
    ...f.options,
    onStage: (stage: ExportStage) => {
      if (stage === "ready")
        writeFileSync(join(output, f.options.filename), "另一个程序", { flag: "wx" });
    },
  });
  expect(result.status).toBe("failed");
  expect(readFileSync(join(output, f.options.filename), "utf8")).toBe("另一个程序");
  expect(readdirSync(output)).toEqual([f.options.filename]);
});
it("cleans a partially written temporary file on disk failure and permits retry", async () => {
  const f = fixture();
  fault.write = true;
  expect(await exportResume(f.options)).toMatchObject({
    status: "failed",
    message: expect.stringContaining("磁盘空间"),
  });
  expect(readdirSync(output)).toEqual([]);
  expect(store.getResume(f.resume.id)).toEqual(f.resume);
  expect(await exportResume(f.options)).toMatchObject({ status: "succeeded" });
});
it("exports a finally confirmed plan when unrelated earlier suggestion material changes", async () => {
  const f = applicationFixture(store);
  let r = store.prepareResumeApplication(f.resume.id, f.resume.revision);
  let panel = r.application!.panel;
  for (const question of panel.plan.questions)
    if (question.kind === "change")
      panel = answerQuestion(panel, question.id, {
        kind: "change",
        decision: "accept",
        text: question.after,
      });
  panel = visitQuestion(panel, panel.plan.questions.length);
  r = store.saveResumeApplication(r.id, r.revision, panel);
  r = store.applyResumeApplication(r.id, r.revision, r.application!.id);
  r = confirmFixture(store, r);
  store.saveManual({ ...f.b.content, name: "未选入资料的新版本" }, f.b);
  expect(store.getResume(r.id)?.plan.state.status).toBe("confirmed");
  expect(
    await exportResume({
      store,
      resumeId: r.id,
      revision: r.revision,
      directory: output,
      filename: "confirmed.md",
    }),
  ).toMatchObject({ status: "succeeded" });
  expect(readFileSync(join(output, "confirmed.md"), "utf8")).toBe(renderMarkdown(r));
});
