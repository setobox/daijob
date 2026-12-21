import {
  IdSchema,
  ResumeDensitySchema,
  ResumeItemSchema,
  renderWebResumeMarkdown,
  type ProfileStore,
} from "@daijob/core";
import { Hono } from "hono";
import { z } from "zod";
import type { AgentSettingsStore } from "../ai/agent-store.ts";
import { errorResponse } from "../errors.ts";
import { isLocalWrite, jsonBody } from "../http-input.ts";
import { JobMetaStore, toWebJobView } from "../jobs/job-service.ts";
import { printResumePdf } from "../pdf/printer.ts";
import {
  ResumeWorkspaceStore,
  applyTailorPlan,
  buildTailorPlan,
} from "../resumes/resume-service.ts";

const CreateResumeInputSchema = z.object({
  title: z.string().trim().min(1),
  jobId: z.string().nullable().default(null),
});

const PatchResumeInputSchema = z.object({
  title: z.string().trim().min(1).optional(),
  density: ResumeDensitySchema.optional(),
  items: z.array(ResumeItemSchema).optional(),
});

export function resumeRoutes(
  getStore: () => ProfileStore,
  dataDir: string,
  agentStore: AgentSettingsStore,
) {
  const resumeStore = new ResumeWorkspaceStore(dataDir);
  const jobMetaStore = new JobMetaStore(dataDir);

  return new Hono()
    .get("/resume-sync", (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(resumeStore.syncFromFacts(getStore())?.preview);
    })
    .post("/resume-sync", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const input = z
        .object({ token: z.string().min(1), ids: z.array(IdSchema).min(1) })
        .safeParse(await jsonBody(context));
      if (!input.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const result = resumeStore.syncFromFacts(getStore(), input.data);
      return result
        ? context.json(result)
        : errorResponse(context, "REVISION_CONFLICT", "经历或投递版本已变化，请重新查看更新。");
    })
    .get("/resumes", (context) => context.json(resumeStore.list()))
    .post("/resumes", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const parsed = CreateResumeInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) return errorResponse(context, "INVALID_RESUME_REQUEST");

      const store = getStore();
      const job = parsed.data.jobId ? store.getJob(parsed.data.jobId) : undefined;
      const created = resumeStore.create(store, {
        title: parsed.data.title,
        jobId: job?.id ?? null,
        ...(job && { jobName: job.name }),
      });
      return context.json(created, 201);
    })
    .get("/resumes/:id", (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const resume = resumeStore.get(id.data);
      return resume ? context.json(resume) : errorResponse(context, "RESUME_NOT_FOUND");
    })
    .patch("/resumes/:id", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const existing = resumeStore.get(id.data);
      if (!existing) return errorResponse(context, "RESUME_NOT_FOUND");

      const parsed = PatchResumeInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) return errorResponse(context, "INVALID_RESUME_REQUEST");

      const saved = resumeStore.save({
        ...existing,
        ...(parsed.data.title !== undefined && { title: parsed.data.title }),
        ...(parsed.data.density !== undefined && { density: parsed.data.density }),
        ...(parsed.data.items !== undefined && { items: parsed.data.items }),
      });
      return context.json(saved);
    })
    .delete("/resumes/:id", (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      return resumeStore.remove(id.data)
        ? context.json({ deleted: true })
        : errorResponse(context, "RESUME_NOT_FOUND");
    })
    .post("/resumes/:id/tailor", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const existing = resumeStore.get(id.data);
      if (!existing) return errorResponse(context, "RESUME_NOT_FOUND");

      const store = getStore();
      const rawJob = existing.jobId ? store.getJob(existing.jobId) : undefined;
      const jobView = rawJob ? toWebJobView(rawJob, jobMetaStore.get(rawJob.id)) : null;

      const plan = await buildTailorPlan({
        resume: existing,
        job: jobView,
        agentStore,
        signal: context.req.raw.signal,
      });

      if (resumeStore.get(existing.id)?.updatedAt !== existing.updatedAt)
        return errorResponse(context, "REVISION_CONFLICT");
      const oversight = agentStore.getView().oversight;
      if (oversight === "autopilot" && plan.steps.length > 0) {
        const applied = resumeStore.save(applyTailorPlan(existing, plan));
        return context.json({ resume: applied, mode: "applied" });
      }

      const pending = resumeStore.save({ ...existing, pendingPlan: plan });
      return context.json({ resume: pending, mode: "pending-approval" });
    })
    .post("/resumes/:id/tailor/approve", (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const existing = resumeStore.get(id.data);
      if (!existing) return errorResponse(context, "RESUME_NOT_FOUND");
      if (!existing.pendingPlan) return context.json(existing);

      const applied = resumeStore.save(applyTailorPlan(existing, existing.pendingPlan));
      return context.json(applied);
    })
    .post("/resumes/:id/tailor/reject", (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const existing = resumeStore.get(id.data);
      if (!existing) return errorResponse(context, "RESUME_NOT_FOUND");
      return context.json(resumeStore.save({ ...existing, pendingPlan: null }));
    })
    .post("/resumes/:id/rollback", (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const existing = resumeStore.get(id.data);
      if (!existing) return errorResponse(context, "RESUME_NOT_FOUND");
      if (!existing.lastCheckpoint) return context.json(existing);

      const restored = resumeStore.save({
        ...existing,
        items: existing.lastCheckpoint.previousItems,
        lastCheckpoint: null,
      });
      return context.json(restored);
    })
    .get("/resumes/:id/export/markdown", (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const resume = resumeStore.get(id.data);
      if (!resume) return errorResponse(context, "RESUME_NOT_FOUND");
      const markdown = renderWebResumeMarkdown(resume);
      const filename = encodeURIComponent(`${resume.title}.md`);
      return new Response(markdown, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
        },
      });
    })
    .post("/resumes/:id/export/pdf", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_RESUME_REQUEST");
      const resume = resumeStore.get(id.data);
      if (!resume) return errorResponse(context, "RESUME_NOT_FOUND");

      try {
        const pdf = await printResumePdf(resume);
        const filename = encodeURIComponent(`${resume.title}.pdf`);
        return new Response(Buffer.from(pdf), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
          },
        });
      } catch (error) {
        if (error instanceof Error && error.message === "PDF_UNAVAILABLE") {
          return errorResponse(context, "PDF_UNAVAILABLE");
        }
        return errorResponse(context, "INTERNAL_ERROR", "导出 PDF 失败，请重试。");
      }
    });
}
