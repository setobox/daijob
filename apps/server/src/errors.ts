import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

const errors = {
  INVALID_HOST: [403, "请求的主机不受信任"],
  INVALID_JOB_ID: [400, "岗位编号不能为空"],
  JOB_NOT_FOUND: [404, "找不到该岗位"],
  NOT_FOUND: [404, "找不到请求的资源"],
  METHOD_NOT_ALLOWED: [405, "此接口仅支持读取"],
  INTERNAL_ERROR: [500, "服务暂时无法处理请求"],
} satisfies Record<string, [ContentfulStatusCode, string]>;

export function errorResponse(context: Context, code: keyof typeof errors) {
  const [status, message] = errors[code];
  return context.json({ error: { code, message } }, status);
}

export function methodNotAllowed(context: Context) {
  context.header("Allow", "GET, HEAD");
  return errorResponse(context, "METHOD_NOT_ALLOWED");
}
