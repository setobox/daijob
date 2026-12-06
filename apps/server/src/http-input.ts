import type { Context } from "hono";

export function isLocalWrite(context: Context) {
  const origin = context.req.header("origin");
  const host = context.req.header("host");
  const site = context.req.header("sec-fetch-site");
  return (
    site !== "cross-site" &&
    (!origin ||
      origin === `http://${host}` ||
      origin === `https://${host}` ||
      (site === "same-origin" && /^https?:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin)))
  );
}

export function jsonBody(context: Context) {
  if (context.req.header("content-type")?.split(";")[0]?.trim() !== "application/json")
    return undefined;
  return context.req.json<unknown>().catch(() => undefined);
}
