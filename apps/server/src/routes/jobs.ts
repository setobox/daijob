import {
  IdSchema,
  JobStatusSchema,
  WebJobRequirementSchema,
  type ProfileStore,
} from "@daijob/core";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import type { AgentSettingsStore } from "../ai/agent-store.ts";
import { errorResponse, methodNotAllowed } from "../errors.ts";
import { isLocalWrite, jsonBody } from "../http-input.ts";
import {
  JobMetaStore,
  computeJobEvidence,
  parseJdRequirements,
  toWebJobView,
} from "../jobs/job-service.ts";

const CreateJobInputSchema = z.object({
  name: z.string().trim().min(1),
  company: z.string().trim().optional(),
  status: JobStatusSchema.optional(),
  jdText: z.string().optional(),
  notes: z.string().optional(),
});

const PatchJobInputSchema = z.object({
  name: z.string().trim().min(1).optional(),
  company: z.string().optional(),
  status: JobStatusSchema.optional(),
  jdText: z.string().optional(),
  notes: z.string().optional(),
});

const SaveRequirementsInputSchema = z.object({
  requirements: z.array(WebJobRequirementSchema),
});

const FollowupFactInputSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  kind: z.enum(["project", "skill"]).default("project"),
});

export function jobRoutes(
  getStore: () => ProfileStore,
  dataDir: string,
  agentStore?: AgentSettingsStore,
) {
  const metaStore = new JobMetaStore(dataDir);

  return new Hono()
    .get("/jobs", (context) => context.json(getStore().listJobs()))
    .get("/jobs/workspace", (context) => {
      const jobs = getStore().listJobs();
      const views = jobs
        .map((job) => ({ job, meta: metaStore.get(job.id) }))
        .filter(({ meta }) => !meta.archived)
        .map(({ job, meta }) => toWebJobView(job, meta))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return context.json(views);
    })
    .post("/jobs", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const parsed = CreateJobInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) return errorResponse(context, "INVALID_JOB_ID", "请填写岗位名称。");

      const store = getStore();
      const jdText = parsed.data.jdText?.trim() ?? "";
      const jd = jdText
        ? {
            text: jdText,
            material: [{ kind: "text" as const, text: jdText, importMethod: "typed" as const }],
            transcriptions: [],
          }
        : null;
      const job = store.createJob(parsed.data.name, jd);
      const meta = metaStore.patch(job.id, {
        company: parsed.data.company ?? "",
        status: parsed.data.status ?? "draft",
        notes: parsed.data.notes ?? "",
        archived: false,
      });
      return context.json(toWebJobView(job, meta), 201);
    })
    .get("/jobs/:id", (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");
      const job = getStore().getJob(id.data);
      return job ? context.json(job) : errorResponse(context, "JOB_NOT_FOUND");
    })
    .patch("/jobs/:id", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");
      const parsed = PatchJobInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) return errorResponse(context, "INVALID_JOB_ID", "岗位参数无效。");

      const store = getStore();
      let job = store.getJob(id.data);
      if (!job) return errorResponse(context, "JOB_NOT_FOUND");

      const nextName = parsed.data.name ?? job.name;
      const nextJdText = parsed.data.jdText !== undefined ? parsed.data.jdText.trim() : undefined;
      const nextJd =
        nextJdText !== undefined
          ? nextJdText
            ? {
                text: nextJdText,
                material: [
                  { kind: "text" as const, text: nextJdText, importMethod: "typed" as const },
                ],
                transcriptions: [],
              }
            : null
          : job.jd;

      if (nextName !== job.name || nextJdText !== undefined) {
        job = store.saveJob(job.id, job.revision, { name: nextName, jd: nextJd });
      }

      const meta = metaStore.patch(job.id, {
        ...(parsed.data.company !== undefined && { company: parsed.data.company.trim() }),
        ...(parsed.data.status !== undefined && { status: parsed.data.status }),
        ...(parsed.data.notes !== undefined && { notes: parsed.data.notes }),
      });

      return context.json(toWebJobView(job, meta));
    })
    .delete("/jobs/:id", (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");
      const job = getStore().getJob(id.data);
      if (!job) return errorResponse(context, "JOB_NOT_FOUND");
      metaStore.patch(job.id, { archived: true });
      return context.json({ archived: true });
    })
    .post("/jobs/:id/parse-jd", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");
      const job = getStore().getJob(id.data);
      if (!job) return errorResponse(context, "JOB_NOT_FOUND");
      const jdText = job.jd?.text?.trim() ?? "";
      if (!jdText) return errorResponse(context, "INVALID_JOB_ID", "请先保存岗位 JD 内容。");

      const parsed = agentStore
        ? await parseJdRequirements({ jdText, agentStore, signal: context.req.raw.signal })
        : { items: [], usedAi: false };
      const meta = metaStore.patch(job.id, { requirements: parsed.items });
      return context.json({
        job: toWebJobView(job, meta),
        usedAi: parsed.usedAi,
      });
    })
    .put("/jobs/:id/requirements", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");
      const job = getStore().getJob(id.data);
      if (!job) return errorResponse(context, "JOB_NOT_FOUND");

      const parsed = SaveRequirementsInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) return errorResponse(context, "INVALID_JOB_ID", "要求列表格式无效。");

      const meta = metaStore.patch(job.id, { requirements: parsed.data.requirements });
      return context.json(toWebJobView(job, meta));
    })
    .get("/jobs/:id/evidence", (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");
      const store = getStore();
      const job = store.getJob(id.data);
      if (!job) return errorResponse(context, "JOB_NOT_FOUND");
      const view = toWebJobView(job, metaStore.get(job.id));
      return context.json(computeJobEvidence(store, job.id, view.requirements));
    })
    .post("/jobs/:id/followup-fact", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");
      const store = getStore();
      const job = store.getJob(id.data);
      if (!job) return errorResponse(context, "JOB_NOT_FOUND");

      const parsed = FollowupFactInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success)
        return errorResponse(context, "INVALID_PROFILE_REQUEST", "请填写完整经历信息。");

      const fact = store.applyProfileChange({
        id: randomUUID(),
        expectedRevision: null,
        status: "active",
        content:
          parsed.data.kind === "skill"
            ? {
                type: "skill",
                name: parsed.data.title,
                selfAssessment: parsed.data.description,
              }
            : {
                type: "project",
                name: parsed.data.title,
                role: "核心成员",
                contribution: parsed.data.description,
              },
      });

      const view = toWebJobView(job, metaStore.get(job.id));
      return context.json({
        factId: fact.id,
        evidence: computeJobEvidence(store, job.id, view.requirements),
      });
    })
    .all("/jobs", methodNotAllowed)
    .all("/jobs/:id", methodNotAllowed);
}
