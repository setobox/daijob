import { ProfileStore, ResumeSyncPreviewSchema, WebResumeSchema } from "@daijob/core";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AgentSettingsStore } from "../src/ai/agent-store.ts";
import * as runner from "../src/ai/runner.ts";
import { JobMetaStore, toWebJobView } from "../src/jobs/job-service.ts";
import {
  applyTailorPlan,
  buildTailorPlan,
  ResumeWorkspaceStore,
} from "../src/resumes/resume-service.ts";
import { createApp } from "../src/app.ts";

let dataDir: string;

const localHeaders = {
  host: "127.0.0.1:4318",
  origin: "http://127.0.0.1:4318",
  "content-type": "application/json",
};

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "daijob-resumes-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("简历工作室、监督式定制与导出", () => {
  it("从事实库建简历、关键节点先出计划批准后落稿并支持一键撤回与干净 Markdown 导出", async () => {
    const store = new ProfileStore(dataDir);
    store.applyProfileChange({
      id: randomUUID(),
      expectedRevision: null,
      status: "active",
      content: { type: "personal", field: "name", value: "档案 A" },
    });
    store.applyProfileChange({
      id: randomUUID(),
      expectedRevision: null,
      status: "active",
      content: {
        type: "project",
        name: "后台工单系统",
        role: "研发",
        contribution: "负责工单列表与导出模块",
      },
    });
    store.applyProfileChange({
      id: randomUUID(),
      expectedRevision: null,
      status: "active",
      content: {
        type: "project",
        name: "AI 简历助手",
        role: "负责人",
        contribution: "基于 React 与 TypeScript 构建流式协作工作台",
      },
    });
    store.close();

    const app = createApp({ dataDir });
    try {
      const created = await app.request("/api/resumes", {
        method: "POST",
        headers: localHeaders,
        body: JSON.stringify({ title: "定向版本", jobId: null }),
      });
      expect(created.status).toBe(201);
      const resume = WebResumeSchema.parse(await created.json());
      expect(resume.items).toHaveLength(3);

      // 默认关键节点监督：先返回待批准计划，不直接改动正文
      const tailorRes = await app.request(`/api/resumes/${resume.id}/tailor`, {
        method: "POST",
        headers: localHeaders,
      });
      expect(tailorRes.status).toBe(200);
      const tailorBody = (await tailorRes.json()) as { mode: string; resume: unknown };
      expect(tailorBody.mode).toBe("pending-approval");
      const pending = WebResumeSchema.parse(tailorBody.resume);
      expect(pending.pendingPlan).not.toBeNull();

      // 批准计划后生成检查点并落稿
      const approveRes = await app.request(`/api/resumes/${resume.id}/tailor/approve`, {
        method: "POST",
        headers: localHeaders,
      });
      expect(approveRes.status).toBe(200);
      const applied = WebResumeSchema.parse(await approveRes.json());
      expect(applied.pendingPlan).toBeNull();
      expect(applied.lastCheckpoint).not.toBeNull();

      // 一键撤回到任务开始前
      const rollbackRes = await app.request(`/api/resumes/${resume.id}/rollback`, {
        method: "POST",
        headers: localHeaders,
      });
      expect(rollbackRes.status).toBe(200);
      const restored = WebResumeSchema.parse(await rollbackRes.json());
      expect(restored.lastCheckpoint).toBeNull();
      expect(restored.items.map((item) => item.id)).toEqual(resume.items.map((item) => item.id));

      // 导出干净 Markdown
      const mdRes = await app.request(`/api/resumes/${resume.id}/export/markdown`, {
        headers: { host: "127.0.0.1:4318" },
      });
      expect(mdRes.status).toBe(200);
      const md = await mdRes.text();
      expect(md).toContain("# 档案 A");
      expect(md).toContain("AI 简历助手");
    } finally {
      app.close();
    }
  });
});

it("只同步选中的版本，跳过锁定、单独改写和待审阅版本，新增经历默认不参与导出", async () => {
  const store = new ProfileStore(dataDir);
  const workspace = new ResumeWorkspaceStore(dataDir);
  const app = createApp({ dataDir });
  try {
    const project = store.saveManual({
      type: "project",
      name: "项目记录",
      contribution: "原有内容",
    });
    const create = (title: string) => workspace.create(store, { title, jobId: randomUUID() });
    const a = create("A"),
      b = create("B"),
      c = create("C");
    const d = create("D");
    expect(a.items[0]?.selected).toBe(false);
    workspace.save({ ...a, items: a.items.map((item) => ({ ...item, locked: true })) });
    workspace.save({ ...b, items: b.items.map((item) => ({ ...item, text: "针对岗位的表述" })) });
    const e = create("E");
    workspace.save({ ...e, pendingPlan: { id: randomUUID(), summary: "选择项目", steps: [] } });
    store.saveManual({ type: "project", name: "项目记录", contribution: "更新内容" }, project);
    store.saveManual({ type: "project", name: "另一条记录", contribution: "新增成果" });
    const preview = async () =>
      ResumeSyncPreviewSchema.parse(
        await (await app.request("/api/resume-sync", { headers: localHeaders })).json(),
      );
    const apply = async (token: string, ids: string[]) =>
      app.request("/api/resume-sync", {
        method: "POST",
        headers: localHeaders,
        body: JSON.stringify({ token, ids }),
      });
    const first = await preview();
    expect(first.versions.find((v) => v.id === e.id)?.pending).toBe(true);
    expect((await apply(first.token, [c.id, e.id])).status).toBe(409);
    expect(workspace.get(c.id)).toEqual(c);
    expect((await apply(first.token, [a.id, b.id, c.id])).status).toBe(200);
    expect(workspace.get(a.id)?.items[0]).toMatchObject({ text: "原有内容", locked: true });
    expect(workspace.get(b.id)?.items[0]?.text).toBe("针对岗位的表述");
    expect(workspace.get(c.id)?.items[0]).toMatchObject({
      id: c.items[0]?.id,
      text: "更新内容",
      originalText: "更新内容",
      selected: false,
    });
    expect(workspace.get(c.id)?.items[1]).toMatchObject({ text: "新增成果", selected: false });
    expect(workspace.get(d.id)).toEqual(d);
    expect((await apply(first.token, [d.id])).status).toBe(409);
    expect((await preview()).versions.find((v) => v.id === c.id)?.changes).toHaveLength(0);
  } finally {
    store.close();
    app.close();
  }
});

it("按岗位挑选尚未勾选的项目，忽略锁定项和不存在的来源，批准前保持原状", async () => {
  const store = new ProfileStore(dataDir);
  const agentStore = new AgentSettingsStore(dataDir);
  const connected = agentStore.getView();
  vi.spyOn(agentStore, "getView").mockReturnValue({ ...connected, connected: true });
  try {
    const a = store.saveManual({ type: "project", name: "需求收集", contribution: "整理访谈记录" });
    const b = store.saveManual({ type: "project", name: "资料整理", contribution: "梳理文档" });
    const job = store.createJob("岗位 A");
    const target = toWebJobView(job, new JobMetaStore(dataDir).get(job.id));
    const resume = new ResumeWorkspaceStore(dataDir).create(store, {
      title: "投递 A",
      jobId: job.id,
    });
    const first = resume.items.find((item) => item.factId === a.id);
    const second = resume.items.find((item) => item.factId === b.id);
    if (!first || !second) throw new Error("缺少项目");
    second.locked = true;
    const generate = vi.spyOn(runner, "generatePlainText").mockResolvedValue(
      JSON.stringify({
        summary: "选用需求收集",
        steps: [first.id, second.id, randomUUID()].map((itemId) => ({
          itemId,
          action: "include",
          after: "不替换原文",
          reason: "与岗位要求一致",
        })),
      }),
    );
    const plan = await buildTailorPlan({
      resume,
      job: target,
      agentStore,
      signal: new AbortController().signal,
    });
    const input = generate.mock.calls[0]?.[0]?.prompt;
    expect(input).toContain(job.name);
    expect(input).toContain(first.id);
    expect(input).not.toContain(second.id);
    expect(input).toContain('"selected":false');
    expect(first.selected).toBe(false);
    expect(plan.steps).toHaveLength(1);
    const result = applyTailorPlan(resume, plan);
    expect(result.items.find((item) => item.id === first.id)).toMatchObject({
      selected: true,
      text: first.text,
    });
    expect(result.items.find((item) => item.id === second.id)).toEqual(second);
  } finally {
    vi.restoreAllMocks();
    store.close();
  }
});
