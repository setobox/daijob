import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { renderMarkdown } from "./markdown.ts";
import { applicationFixture } from "../testing/output-plans.ts";
import type { ProfileContent } from "../profile/contracts.ts";
let path: string, store: ProfileStore;
beforeEach(() => {
  path = mkdtempSync(join(tmpdir(), "daijob-markdown-"));
  store = new ProfileStore(path);
});
afterEach(() => {
  store.close();
  rmSync(path, { recursive: true, force: true });
});
it("renders the entire fixed six-section input with periods, role and team attribution", () => {
  const contents: ProfileContent[] = [
    { type: "personal", field: "name", value: "小明👩‍💻" },
    {
      type: "employment",
      formatVersion: 2,
      employer: "公司",
      role: "开发",
      period: { start: "2022-01", current: true },
      description: "维护服务",
    },
    {
      type: "project",
      formatVersion: 2,
      name: "工具",
      role: "开发",
      period: { start: "2023-01", end: "2024-02" },
      teamOutcome: "团队上线平台",
    },
    { type: "skill", name: "Vue", selfAssessment: "了解基础" },
    {
      type: "education",
      formatVersion: 2,
      name: "大学",
      degree: "本科",
      major: "计算机",
      period: { start: "2018-09", end: "2022-06" },
    },
    { type: "certificate", formatVersion: 2, name: "资格证书", awardedAt: "2024-03" },
  ];
  let r = store.createResume("内部方案名");
  for (const content of contents) {
    const fact = store.saveManual(content);
    const part =
      content.type === "personal"
        ? "value"
        : content.type === "employment"
          ? "description"
          : content.type === "project"
            ? "teamOutcome"
            : content.type === "skill"
              ? "selfAssessment"
              : "record";
    r = store.editResume(r.id, r.revision, { kind: "add", fact, part });
  }
  const expected =
    "# 简历\n\n## 基本信息\n\n姓名：小明👩‍💻\n\n## 工作经历\n\n### 公司 · 开发 · 2022-01 — 至今\n\n- 维护服务\n\n## 项目经历\n\n### 工具 · 开发 · 2023-01 — 2024-02\n\n- 团队成果：团队上线平台\n\n## 专业技能\n\n### Vue（自评）\n\n- 自评：了解基础\n\n## 教育经历\n\n### 大学 · 2018-09 — 2022-06 · 本科 · 计算机\n\n- 大学\n\n## 资格证书\n\n### 资格证书 · 2024-03\n\n- 资格证书\n";
  expect(renderMarkdown(r)).toBe(expected);
  store.close();
  store = new ProfileStore(path);
  expect(renderMarkdown(store.getResume(r.id)!)).toBe(expected);
});
it("preserves chosen order and groups consecutive items of one experience", () => {
  const fact = store.saveManual({
    type: "project",
    formatVersion: 2,
    name: "项目",
    descriptions: [
      { id: "a", text: "第一条" },
      { id: "b", text: "第二条", attribution: "team" },
    ],
  });
  let r = store.createResume("顺序");
  for (const part of ["descriptions/b", "descriptions/a"])
    r = store.editResume(r.id, r.revision, { kind: "add", fact, part });
  expect(renderMarkdown(r)).toBe(
    "# 简历\n\n## 项目经历\n\n### 项目\n\n- 团队成果：第二条\n\n- 第一条\n",
  );
});
it("escapes literal Markdown and normalizes multiline output without invoking a model", () => {
  const fact = store.saveManual({
    type: "project",
    name: "[工具]",
    contribution: "文字\r\n# 标题\n<script>*内容*</script>",
  });
  let r = store.createResume("Markdown");
  r = store.editResume(r.id, r.revision, { kind: "add", fact, part: "contribution" });
  expect(renderMarkdown(r)).toBe(
    "# 简历\n\n## 项目经历\n\n### \\[工具\\]\n\n- 本人贡献：文字\n  \\# 标题\n  \\<script\\>\\*内容\\*\\</script\\>\n",
  );
  expect(renderMarkdown(r)).not.toContain("\r");
});
it("excludes review reasons, identities and diagnostics, and refuses unknown templates", () => {
  const f = applicationFixture(store);
  const r = store.prepareResumeApplication(f.resume.id, f.resume.revision);
  const output = renderMarkdown(r);
  for (const token of [
    r.id,
    f.a.id,
    f.a.sources[0]!.source.id,
    "突出相关依据",
    "岗位简历",
    "修订",
    "score",
  ])
    expect(output).not.toContain(token);
  expect(renderMarkdown(r)).toBe(renderMarkdown(structuredClone(r)));
  expect(() =>
    renderMarkdown({ ...r, plan: { ...r.plan, template: { id: "future", revision: 2 } } }),
  ).toThrow("模板版本");
});
