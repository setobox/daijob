import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

const errors = {
  INVALID_HOST: [403, "请求的主机不受信任"],
  INVALID_JOB_ID: [400, "岗位编号不能为空"],
  JOB_NOT_FOUND: [404, "找不到该岗位"],
  INVALID_PROFILE_REQUEST: [400, "事实请求参数无效"],
  INVALID_PROVIDER_REQUEST: [400, "模型配置参数无效"],
  INVALID_AGENT_REQUEST: [400, "助手设置有误，请检查服务商和模型"],
  INVALID_ENDPOINT: [400, "服务地址无效"],
  MISSING_KEY: [400, "请先提供有效的 API 密钥"],
  AGENT_CONNECT_FAILED: [400, "无法连接模型，请检查密钥和服务地址"],
  NOT_CONNECTED: [400, "请先在「设置 → AI 助手」里连接模型"],
  INVALID_PROVIDER_ID: [400, "服务商标识无效"],
  INVALID_CHAT_REQUEST: [400, "消息内容无效"],
  INVALID_RESUME_REQUEST: [400, "简历参数无效"],
  RESUME_NOT_FOUND: [404, "找不到该简历方案"],
  PDF_UNAVAILABLE: [503, "未检测到本机 Edge 或 Chrome，暂时无法生成 PDF"],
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
