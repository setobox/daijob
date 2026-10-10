import type { ModelResponse } from "@daijob/model";

export type ModelErrorKind =
  | "auth"
  | "network"
  | "timeout"
  | "rate-limit"
  | "model-not-found"
  | "unsupported-system-message"
  | "unsupported-tool-calling"
  | "invalid-response"
  | "provider"
  | "unknown"
  | "cancelled";
export type RecoveryAction = "provider" | "input" | "details";
const descriptions: Record<ModelErrorKind, string> = {
  auth: "模型鉴权失败。请通过 /provider 检查密钥或环境变量。",
  network: "无法连接模型服务。请检查网络与接口地址后重试。",
  timeout: "模型请求超时。请稍后重试或切换模型配置。",
  "rate-limit": "模型服务请求受限。请稍后重试或通过 /provider 切换配置。",
  "model-not-found": "模型不存在或当前账号无权使用。请通过 /provider 检查模型 ID。",
  "unsupported-system-message":
    "模型接口不接受系统指令。daijob 需要系统指令约束求职回答，请通过 /provider 更换接口或模型。",
  "unsupported-tool-calling":
    "模型接口不支持自动执行操作。请使用 /add、/job、/resume generate 或 /export 完成相应操作，或通过 /provider 更换模型。",
  "invalid-response":
    "模型服务返回了无法识别的响应。请检查接口是否支持 Chat Completions，或切换模型配置。",
  provider: "模型服务发生异常。请稍后重试或切换模型配置。",
  unknown: "模型请求未能完成，暂时无法确定原因。可返回修改输入，或通过 /provider 检查配置。",
  cancelled: "模型请求已取消。",
};

// Only allowlisted diagnostics cross the boundary; never retain an SDK body or cause.
export class ModelRequestError extends Error {
  readonly actions: readonly RecoveryAction[] = ["input", "provider", "details"];
  constructor(
    readonly kind: ModelErrorKind,
    readonly statusCode?: number,
  ) {
    super(descriptions[kind]);
    this.name = "ModelRequestError";
  }
  get details(): string {
    return `分类：${this.kind}${this.statusCode === undefined ? "" : `\nHTTP 状态：${this.statusCode}`}\n${this.message}`;
  }
}
export function providerRequestError(error: unknown): ModelRequestError {
  if (error instanceof ModelRequestError) return error;
  const chain: Record<string, unknown>[] = [];
  let current = error;
  for (let i = 0; current && i < 5; i++) {
    const item =
      typeof current === "object" && current !== null ? (current as Record<string, unknown>) : {};
    chain.push(item);
    current = item.cause;
  }
  const status = chain
    .map((item) => item.statusCode ?? item.status)
    .find(
      (value): value is number =>
        typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599,
    );
  const diagnostic = chain
    .map((item) =>
      [item.message, item.code, item.name].filter((value) => typeof value === "string").join(" "),
    )
    .join(" ")
    .toLowerCase();
  let kind: ModelErrorKind = "unknown";
  if (diagnostic.includes("aborterror")) kind = "cancelled";
  else if (status === 401 || status === 403) kind = "auth";
  else if (status === 429) kind = "rate-limit";
  else if (
    /system/.test(diagnostic) &&
    /not allowed|not support|unsupported|invalid role|not accept/.test(diagnostic)
  )
    kind = "unsupported-system-message";
  else if (
    /tool|function.call/.test(diagnostic) &&
    /not allowed|not support|unsupported|not accept/.test(diagnostic)
  )
    kind = "unsupported-tool-calling";
  else if (
    /model/.test(diagnostic) &&
    /not.found|does not exist|unknown model|model_not_found/.test(diagnostic)
  )
    kind = "model-not-found";
  else if (/timeout|timed out|etimedout/.test(diagnostic) || status === 408 || status === 504)
    kind = "timeout";
  else if (/fetch failed|network|econn|enotfound|eai_again/.test(diagnostic)) kind = "network";
  else if (
    /invalid.response|jsonparse|typevalidation|noobjectgenerated|nooutputgenerated|syntaxerror/.test(
      diagnostic,
    )
  )
    kind = "invalid-response";
  else if (status !== undefined) kind = "provider";
  return new ModelRequestError(kind, status);
}

async function* protectStream<T>(stream: AsyncIterable<T>): AsyncIterable<T> {
  try {
    yield* stream;
  } catch (error) {
    throw providerRequestError(error);
  }
}
function protectPromise<T>(promise: PromiseLike<T>): Promise<T> {
  const result = Promise.resolve(promise).catch((error: unknown) => {
    throw providerRequestError(error);
  });
  // A streaming consumer may never await the aggregate result on cancellation.
  void result.catch(() => {});
  return result;
}
export function protectModelResponse(response: ModelResponse): ModelResponse {
  return {
    textStream: protectStream(response.textStream),
    text: protectPromise(response.text),
    ...(response.eventStream === undefined
      ? {}
      : { eventStream: protectStream(response.eventStream) }),
    ...(response.responseMessages === undefined
      ? {}
      : { responseMessages: protectPromise(response.responseMessages) }),
  };
}
