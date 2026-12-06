import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

const errors = {
  INVALID_HOST: [403, "请求的主机不受信任"],
  INVALID_JOB_ID: [400, "岗位编号不能为空"],
  JOB_NOT_FOUND: [404, "找不到该岗位"],
  INVALID_PROFILE_REQUEST: [400, "事实请求参数无效"],
  INVALID_PROVIDER_REQUEST: [400, "模型配置参数无效"],
  FACT_NOT_FOUND: [404, "找不到该事实或修订"],
  SOURCE_NOT_FOUND: [404, "找不到该来源或引用"],
  REVISION_CONFLICT: [409, "内容已在别处修改"],
  IMPORT_NOT_FOUND: [404, "找不到这批导入"],
  INVALID_IMPORT_REQUEST: [400, "导入请求无效，请检查文件或填写内容"],
  IMPORT_TOO_LARGE: [413, "单个文件不能超过 20 MB，每批不能超过 100 MB"],
  IMPORT_FILE_TYPE: [415, "文件类型不支持或扩展名与内容不符"],
  IMPORT_CONFLICT: [409, "核对内容已更新，请刷新后重试"],
  NOT_FOUND: [404, "找不到请求的资源"],
  METHOD_NOT_ALLOWED: [405, "此接口仅支持读取"],
  INTERNAL_ERROR: [500, "服务暂时无法处理请求"],
} satisfies Record<string, [ContentfulStatusCode, string]>;

export function errorResponse(context: Context, code: keyof typeof errors, detail?: string) {
  const [status, message] = errors[code];
  return context.json({ error: { code, message: detail ?? message } }, status);
}

export function methodNotAllowed(context: Context) {
  context.header("Allow", "GET, HEAD");
  return errorResponse(context, "METHOD_NOT_ALLOWED");
}
