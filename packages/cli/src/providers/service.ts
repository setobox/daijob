import { z } from "zod";
import { LlmConfigError, loadLlmConfig, type LlmConfig } from "../config.js";
import { DataStoreError, LocalDataStore } from "../storage/index.js";
import { hasErrorCode } from "../storage/errors.js";
import { ModelRequestError, providerRequestError } from "./model-errors.js";

export interface ConnectionTestResult {
  message: string;
  exactReply: boolean;
}

export const providerNameSchema = z.string().trim().min(1).max(80);
export const providerURLSchema = z.url().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    ["http:", "https:"].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
  );
});
const fields = { baseURL: providerURLSchema, modelId: z.string().trim().min(1) };
export const providerSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...fields, type: z.literal("api_key"), key: z.string().trim().min(1) }),
  z.strictObject({ ...fields, type: z.literal("none") }),
]);
export const providerFileSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    activeProvider: providerNameSchema,
    providers: z.record(providerNameSchema, providerSchema),
  })
  .refine((file) => Object.hasOwn(file.providers, file.activeProvider));
export type Provider = z.infer<typeof providerSchema>;
export type ProviderFile = z.infer<typeof providerFileSchema>;
export type ProviderState =
  | { status: "empty" }
  | { status: "loaded"; file: ProviderFile }
  | { status: "invalid"; message: string };
export type ProviderResolution =
  | { status: "ready"; config: LlmConfig }
  | {
      status: "needs-input" | "invalid";
      reason: "missing-config" | "invalid-file" | "missing-environment-reference";
      message: string;
    };

export function isEnvironmentReference(key: string): boolean {
  return /^(?=.*_)[A-Z][A-Z0-9_]*$/u.test(key);
}

// Credentials stay in this service and the ephemeral wizard, never in tool input or history.
export class ProviderService {
  readonly path: string;
  #state: ProviderState = { status: "empty" };
  constructor(
    private readonly store: LocalDataStore,
    private readonly environment: NodeJS.ProcessEnv = process.env,
    private readonly legacyConfig: () => LlmConfig = () => loadLlmConfig(environment),
    private readonly request: typeof fetch = fetch,
  ) {
    this.path = store.resolvePath("provider.json");
  }

  async load(): Promise<ProviderState> {
    try {
      const content = await this.store.readText("provider.json");
      const parsed = providerFileSchema.safeParse(JSON.parse(content));
      this.#state = parsed.success
        ? { status: "loaded", file: parsed.data }
        : {
            status: "invalid",
            message:
              "provider.json 格式、版本或活动配置无效。请备份并修复该文件后重试；不会自动覆盖。",
          };
    } catch (error) {
      this.#state =
        error instanceof DataStoreError && hasErrorCode(error.cause, "ENOENT")
          ? { status: "empty" }
          : {
              status: "invalid",
              message: "无法读取 provider.json。请检查文件内容和读取权限后重试；不会自动覆盖。",
            };
    }
    return this.#state;
  }

  get isConfigured(): boolean {
    return (
      this.#state.status === "loaded" ||
      (this.#state.status === "empty" && Boolean(this.environment.DAIJOB_MODEL))
    );
  }

  resolve(): ProviderResolution {
    if (this.#state.status === "invalid") return { ...this.#state, reason: "invalid-file" };
    if (this.#state.status === "empty") {
      try {
        return { status: "ready", config: this.legacyConfig() };
      } catch {
        return {
          status: "needs-input",
          reason: "missing-config",
          message: "尚未配置可用模型，请通过 /provider 新增或完善配置。",
        };
      }
    }
    const provider = this.#state.file.providers[this.#state.file.activeProvider]!;
    try {
      return { status: "ready", config: this.#resolveProvider(provider) };
    } catch (error) {
      return {
        status: "needs-input",
        reason: "missing-environment-reference",
        message: error instanceof LlmConfigError ? error.message : "无法读取模型配置。",
      };
    }
  }

  async testConnection(provider: Provider, signal?: AbortSignal): Promise<ConnectionTestResult> {
    const parsed = providerSchema.safeParse(provider);
    if (!parsed.success) throw new LlmConfigError("请先填写有效的接口地址、模型 ID 和鉴权方式。");
    const config = this.#resolveProvider(parsed.data);
    const timeout = AbortSignal.timeout(30_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      combined.throwIfAborted();
      const response = await this.request(`${config.baseURL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: config.modelId,
          messages: [{ role: "user", content: "请只回复 OK，用于 API Key 连通性测试。" }],
          stream: false,
        }),
        signal: combined,
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => undefined);
        const parsedError = z
          .object({
            error: z.object({ message: z.string().optional(), code: z.string().nullish() }),
          })
          .safeParse(body);
        throw providerRequestError({
          statusCode: response.status,
          ...(parsedError.success ? parsedError.data.error : {}),
        });
      }
      const body: unknown = await response.json().catch(() => undefined);
      combined.throwIfAborted();
      const result = z
        .object({
          choices: z
            .array(z.object({ message: z.object({ content: z.string().trim().min(1) }) }))
            .min(1),
        })
        .safeParse(body);
      if (!result.success) throw new ModelRequestError("invalid-response", response.status);
      const exactReply = result.data.choices[0]!.message.content === "OK";
      return {
        exactReply,
        message: `连接测试通过。${exactReply ? "" : "模型返回了有效文本，但未按要求只回复 OK。"}此测试不验证流式、系统指令或工具调用兼容性。`,
      };
    } catch (error) {
      if (signal?.aborted) throw new ModelRequestError("cancelled");
      if (timeout.aborted) throw new ModelRequestError("timeout");
      throw providerRequestError(error);
    }
  }

  #resolveProvider(provider: Provider): LlmConfig {
    const apiKey =
      provider.type === "api_key"
        ? isEnvironmentReference(provider.key)
          ? this.environment[provider.key]?.trim()
          : provider.key
        : undefined;
    if (provider.type === "api_key" && !apiKey)
      throw new LlmConfigError(
        "配置引用的环境变量未设置或为空。请设置变量并重新启动，或通过 /provider 编辑密钥。",
      );
    return {
      baseURL: provider.baseURL.replace(/\/+$/, ""),
      modelId: provider.modelId,
      ...(apiKey === undefined ? {} : { apiKey }),
    };
  }

  async save(name: string, provider: Provider, editingName?: string): Promise<void> {
    const state = await this.load();
    if (state.status === "invalid") throw new LlmConfigError(state.message);
    const names = state.status === "loaded" ? state.file.providers : {};
    const normalized = providerNameSchema.safeParse(name);
    const parsed = providerSchema.safeParse(provider);
    if (!normalized.success || !parsed.success)
      throw new LlmConfigError("请检查配置名称、接口地址、模型 ID 和鉴权方式。");
    name = normalized.data;
    if (Object.hasOwn(names, name) && name !== editingName)
      throw new LlmConfigError("配置名称已存在，请使用其他名称。");
    if (editingName && !Object.hasOwn(names, editingName))
      throw new LlmConfigError("原配置已变更，请返回列表重新选择。");
    const providers = { ...names };
    if (editingName) delete providers[editingName];
    Object.defineProperty(providers, name, {
      value: parsed.data,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    await this.#write({ schemaVersion: 1, activeProvider: name, providers });
  }

  async activate(name: string): Promise<void> {
    const state = await this.load();
    if (state.status !== "loaded" || !Object.hasOwn(state.file.providers, name))
      throw new LlmConfigError("找不到该配置，请返回列表重新选择。");
    await this.#write({ ...state.file, activeProvider: name });
  }

  async #write(file: ProviderFile): Promise<void> {
    try {
      await this.store.writeJson("provider.json", file, providerFileSchema);
      this.#state = { status: "loaded", file };
    } catch {
      throw new LlmConfigError("配置保存失败，请检查数据目录权限和磁盘空间；可以重试或取消。");
    }
  }
}
