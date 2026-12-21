import { JobEvidenceReportSchema, ProfileStore, WebJobViewSchema } from "@daijob/core";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createApp } from "../src/app.ts";

let dataDir: string;

const localHeaders = {
  host: "127.0.0.1:4318",
  origin: "http://127.0.0.1:4318",
  "content-type": "application/json",
};

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "daijob-jobs-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("岗位工作区与要求×证据对照", () => {
  it("创建岗位、无模型拆解 JD、区分项目实证与技能自评并支持缺口补充入库", async () => {
    const store = new ProfileStore(dataDir);
    store.applyProfileChange({
      id: randomUUID(),
      expectedRevision: null,
      status: "active",
      content: {
        type: "project",
        name: "内部协作平台",
        role: "项目负责人",
        contribution: "使用 TypeScript 和 React 构建复杂表单与实时预览",
      },
    });
    store.applyProfileChange({
      id: randomUUID(),
      expectedRevision: null,
      status: "active",
      content: {
        type: "skill",
        name: "Docker",
        selfAssessment: "了解，用于本地开发环境",
      },
    });
    store.close();

    const app = createApp({ dataDir });
    try {
      const created = await app.request("/api/jobs", {
        method: "POST",
        headers: localHeaders,
        body: JSON.stringify({
          name: "目标岗位",
          company: "招聘单位",
          jdText:
            "任职要求：\n1. 熟悉 TypeScript 和 React 应用开发\n2. 熟悉 Kubernetes 集群运维\n加分项：\n3. 了解 Docker 容器化部署",
        }),
      });
      expect(created.status).toBe(201);
      const job = WebJobViewSchema.parse(await created.json());
      expect(job.company).toBe("招聘单位");
      expect(job.status).toBe("draft");

      const parsed = await app.request(`/api/jobs/${job.id}/parse-jd`, {
        method: "POST",
        headers: localHeaders,
      });
      expect(parsed.status).toBe(200);
      const parsedBody = (await parsed.json()) as { job: unknown };
      const withReqs = WebJobViewSchema.parse(parsedBody.job);
      expect(withReqs.requirements.length).toBeGreaterThanOrEqual(3);

      const evidenceRes = await app.request(`/api/jobs/${job.id}/evidence`, {
        headers: { host: "127.0.0.1:4318" },
      });
      expect(evidenceRes.status).toBe(200);
      const evidence = JobEvidenceReportSchema.parse(await evidenceRes.json());
      expect(evidence.summary.supported).toBeGreaterThanOrEqual(1);
      expect(evidence.summary.selfRated).toBeGreaterThanOrEqual(1);
      expect(evidence.summary.gap).toBeGreaterThanOrEqual(1);

      // 针对缺口补充一条真实项目经历后，立刻变成有实证
      const followup = await app.request(`/api/jobs/${job.id}/followup-fact`, {
        method: "POST",
        headers: localHeaders,
        body: JSON.stringify({
          title: "微服务发布平台",
          description: "负责 Kubernetes 集群滚动发布与监控告警配置",
          kind: "project",
        }),
      });
      expect(followup.status).toBe(200);
      const followupBody = (await followup.json()) as { evidence: unknown };
      const refreshed = JobEvidenceReportSchema.parse(followupBody.evidence);
      expect(refreshed.summary.supported).toBeGreaterThan(evidence.summary.supported);
    } finally {
      app.close();
    }
  });
});
