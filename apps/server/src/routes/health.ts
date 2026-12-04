import { Hono } from "hono";
import packageInfo from "../../package.json" with { type: "json" };
import { methodNotAllowed } from "../errors.ts";

export const healthRoutes = new Hono()
  .get("/health", (context) => context.json({ ok: true, version: packageInfo.version }))
  .all("/health", methodNotAllowed);
