import { IdSchema, type ProfileStore } from "@daijob/core";
import { Hono } from "hono";
import { errorResponse, methodNotAllowed } from "../errors.ts";

export function jobRoutes(getStore: () => ProfileStore) {
  return new Hono()
    .get("/jobs", (context) => context.json(getStore().listJobs()))
    .get("/jobs/:id", (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      if (!id.success) return errorResponse(context, "INVALID_JOB_ID");

      const job = getStore().getJob(id.data);
      return job ? context.json(job) : errorResponse(context, "JOB_NOT_FOUND");
    })
    .all("/jobs", methodNotAllowed)
    .all("/jobs/:id", methodNotAllowed);
}
