import { ModelRequestError } from "./providers/model-errors.js";
import { LlmConfigError } from "./config.js";
import { DataStoreError, dataStoreErrorToUserMessage } from "./storage/index.js";

/** Only application-authored, user-facing messages may cross the CLI boundary. */
export class CliInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliInputError";
  }
}

export function formatCliError(error: unknown): string {
  if (
    error instanceof LlmConfigError ||
    error instanceof CliInputError ||
    error instanceof ModelRequestError
  ) {
    return error.message;
  }
  if (error instanceof DataStoreError) {
    return dataStoreErrorToUserMessage(error);
  }
  if (error instanceof Error && error.name === "CLIError" && "code" in error) {
    if (error.code === "EARG") {
      return "命令参数缺失或无效。请执行 daijob <命令> --help 查看用法。";
    }
    if (error.code === "E_UNKNOWN_COMMAND" || error.code === "E_NO_COMMAND") {
      return "无法识别该命令。请执行 daijob --help 查看可用命令。";
    }
  }
  return "暂时无法完成操作。请重试；如果问题持续，请退出后重新启动 daijob。";
}
