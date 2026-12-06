import { randomUUID } from "node:crypto";
import type { ProfileStore, ProviderStream } from "@daijob/core";
import {
  ImportSubmissionSchema,
  ManualImportSchema,
  type ImportProgress,
} from "@daijob/core/schema";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { errorResponse } from "../errors.ts";
import { isLocalWrite, jsonBody } from "../http-input.ts";
import { createImportTasks } from "../imports/import-tasks.ts";
import { batchFileLimit, fileProblem, importTextSchema } from "../imports/materials.ts";
import { addManualFact, importView, stageImport, submitImport } from "../imports/review.ts";

const idSchema = z.uuid();
function events(
  initial: ImportProgress,
  subscribe: (send: (progress: ImportProgress) => void) => () => void,
) {
  const encoder = new TextEncoder();
  let stop: (() => void) | undefined;
  return new Response(
    new ReadableStream({
      start(controller) {
        const send = (progress: ImportProgress) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(progress)}\n\n`));
          if (progress.status !== "running") {
            stop?.();
            controller.close();
          }
        };
        if (initial.status === "running") stop = subscribe(send);
        send(initial);
      },
      cancel() {
        stop?.();
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    },
  );
}

function reviewError(
  context: Context,
  error: unknown,
  code: "IMPORT_CONFLICT" | "INVALID_IMPORT_REQUEST",
) {
  const errorCode = z.object({ code: z.string() }).safeParse(error);
  if (errorCode.success && /^(?:ERR_SQLITE|E[A-Z]+$)/.test(errorCode.data.code))
    return errorResponse(context, "INTERNAL_ERROR", "本地资料暂时无法写入，请检查可用空间后重试。");
  return errorResponse(
    context,
    code,
    error instanceof Error && !(error instanceof z.ZodError) ? error.message : undefined,
  );
}

export function importRoutes(getStore: () => ProfileStore, providerStream?: ProviderStream) {
  const app = new Hono();
  const tasks = createImportTasks(getStore, providerStream);
  function find(id: string) {
    const store = getStore();
    const session = store.getSession(id);
    return { store, session: session?.resumeImport ? session : undefined };
  }
  const imported = (id: string) => {
    const attempt = find(id);
    return { ...attempt, progress: tasks.progress(id, attempt.session) };
  };
  const limit = bodyLimit({
    maxSize: batchFileLimit + 1024 * 1024,
    onError: (context) => errorResponse(context, "IMPORT_TOO_LARGE"),
  });

  app
    .use("/imports/*", async (context, next) => {
      context.header("Cache-Control", "no-store");
      if (context.req.method === "POST" && !isLocalWrite(context))
        return errorResponse(context, "INVALID_HOST");
      await next();
    })
    .post("/imports", limit, async (context) => {
      const type = context.req.header("content-type")?.split(";")[0]?.trim();
      const importId = randomUUID();
      if (type === "multipart/form-data") {
        const form = await context.req.formData().catch(() => null);
        const files = form?.getAll("files") ?? [];
        if (
          !form ||
          Array.from(form.keys()).some((name) => name !== "files") ||
          !files.every((file) => file instanceof File)
        )
          return errorResponse(context, "INVALID_IMPORT_REQUEST");
        const problem = fileProblem(files);
        if (problem) return errorResponse(context, problem);
        tasks.begin(importId, { files });
      } else {
        const parsed = importTextSchema.safeParse(await jsonBody(context));
        if (!parsed.success) return errorResponse(context, "INVALID_IMPORT_REQUEST");
        tasks.begin(importId, parsed.data);
      }
      return context.json({ importId }, 202);
    })
    .get("/imports/:id/events", (context) => {
      const id = context.req.param("id");
      if (!idSchema.safeParse(id).success) return errorResponse(context, "INVALID_IMPORT_REQUEST");
      const { progress } = imported(id);
      if (!progress) return errorResponse(context, "IMPORT_NOT_FOUND");
      return events(progress, (send) => tasks.subscribe(id, send));
    })
    .get("/imports/:id", (context) => {
      const id = context.req.param("id");
      if (!idSchema.safeParse(id).success) return errorResponse(context, "INVALID_IMPORT_REQUEST");
      const { store, session, progress } = imported(id);
      return progress
        ? context.json(importView(store, session, progress))
        : errorResponse(context, "IMPORT_NOT_FOUND");
    })
    .post("/imports/:id/cancel", (context) => {
      const id = context.req.param("id");
      if (!idSchema.safeParse(id).success) return errorResponse(context, "INVALID_IMPORT_REQUEST");
      if (tasks.cancel(id)) return context.json({ status: "cancelled" });
      const { progress } = imported(id);
      if (progress?.status === "cancelled") return context.json(progress);
      return errorResponse(context, progress ? "IMPORT_CONFLICT" : "IMPORT_NOT_FOUND");
    })
    .post("/imports/:id/retry", (context) => {
      const id = context.req.param("id");
      if (!idSchema.safeParse(id).success) return errorResponse(context, "INVALID_IMPORT_REQUEST");
      const { session, progress, store } = imported(id);
      if (!session || !progress) return errorResponse(context, "IMPORT_NOT_FOUND");
      if (!importView(store, session, progress).canRetry)
        return errorResponse(context, "IMPORT_CONFLICT");
      tasks.begin(id);
      return context.json({ importId: id }, 202);
    })
    .post("/imports/:id/manual", limit, async (context) => {
      const id = context.req.param("id");
      const parsed = ManualImportSchema.safeParse(await jsonBody(context));
      if (!idSchema.safeParse(id).success || !parsed.success)
        return errorResponse(context, "INVALID_IMPORT_REQUEST");
      const { store, session, progress } = imported(id);
      if (!session) return errorResponse(context, "IMPORT_NOT_FOUND");
      if (progress?.status === "running") return errorResponse(context, "IMPORT_CONFLICT");
      try {
        const saved = addManualFact(store, session, parsed.data);
        return context.json(
          importView(store, saved, {
            status: "ready",
            count: saved.profileReview?.changes.length ?? 0,
          }),
        );
      } catch (error) {
        return reviewError(context, error, "INVALID_IMPORT_REQUEST");
      }
    })
    .post("/imports/:id/refresh", (context) => {
      const id = context.req.param("id");
      if (!idSchema.safeParse(id).success) return errorResponse(context, "INVALID_IMPORT_REQUEST");
      const { store, session } = imported(id);
      if (!session) return errorResponse(context, "IMPORT_NOT_FOUND");
      const review = session.profileReview;
      const batch = session.extractions[0];
      if (!review || review.submission || !batch) return errorResponse(context, "IMPORT_CONFLICT");
      const saved = stageImport(store, session, batch, review.importReview?.manual);
      return context.json(
        importView(store, saved, {
          status: "ready",
          count: saved.profileReview?.changes.length ?? 0,
        }),
      );
    })
    .post("/imports/:id/submit", limit, async (context) => {
      const id = context.req.param("id");
      const parsed = ImportSubmissionSchema.safeParse(await jsonBody(context));
      if (!idSchema.safeParse(id).success || !parsed.success)
        return errorResponse(context, "INVALID_IMPORT_REQUEST");
      const { store, session, progress } = imported(id);
      if (!session) return errorResponse(context, "IMPORT_NOT_FOUND");
      if (progress?.status !== "ready") return errorResponse(context, "IMPORT_CONFLICT");
      try {
        return context.json(submitImport(store, session, parsed.data));
      } catch (error) {
        return reviewError(context, error, "IMPORT_CONFLICT");
      }
    });

  return Object.assign(app, { close: () => tasks.close() });
}
