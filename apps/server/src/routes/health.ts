import { Hono } from "hono";
import packageInfo from "../../package.json" with { type: "json" };
import { methodNotAllowed } from "../errors.ts";

export function healthRoutes(dataDirId: string) {
  return new Hono()
    .get("/health", (context) =>
      context.json({ ok: true, version: packageInfo.version, dataDirId }, 200, {
        "Cache-Control": "no-store",
      }),
    )
    .all("/health", methodNotAllowed);
}
