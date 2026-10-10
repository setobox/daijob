import { z } from "zod";
import { RevisionRefSchema, TextSchema } from "../../domain/revisions.ts";
import type { ConfirmedFact } from "../profile/contracts.ts";
import { ProviderCapabilitiesSchema } from "./contracts.ts";

const noSecret = (value: string) => !/(?:sk-[a-z0-9_-]{8,}|Bearer\s+\S+)/i.test(value);
export const ProviderConfigSchema = RevisionRefSchema.extend({
  type: z.enum(["openai", "openai-compatible", "anthropic", "google"]),
  endpoint: z.url().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      noSecret(value)
    );
  }, "Endpoint 需为 HTTP(S)，不能包含凭据、查询或片段"),
  model: TextSchema.refine(noSecret, "模型名称不能包含凭据"),
  credential: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("none") }),
    z.strictObject({
      kind: z.literal("env"),
      name: z.string().regex(/^[A-Z_][A-Z0-9_]*$/, "填写环境变量名，不填写密钥"),
    }),
  ]),
  sendingScope: z.enum(["conversation", "profile-without-contacts"]),
  capabilities: ProviderCapabilitiesSchema,
});
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;
export function credentialStatus(
  config: ProviderConfig,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return config.credential.kind === "none"
    ? "不使用凭据"
    : env[config.credential.name]?.trim()
      ? "已设置（环境变量引用）"
      : "未设置（环境变量不存在或为空）";
}
export function contextFacts(config: ProviderConfig, facts: ConfirmedFact[]) {
  return config.sendingScope === "conversation"
    ? []
    : facts
        .filter(
          (fact) =>
            fact.status === "active" &&
            !(fact.content.type === "personal" && ["email", "phone"].includes(fact.content.field)),
        )
        .map(({ id, revision, content }) => ({ id, revision, content }));
}
export function imageRequestStatus(config: ProviderConfig | undefined): string | null {
  const support = config?.capabilities.imageInput ?? "unknown";
  return support === "supported"
    ? null
    : support === "unsupported"
      ? "当前模型不支持图片；附件已保留，请更换支持图片的配置"
      : "当前模型图片能力未知；附件已保留，请先核实能力";
}
export type CheckResult =
  | { ok: true }
  | { ok: false; code: "authentication" | "rate-limit" | "connection" | "unsupported" };
export type ConnectionProbe = (config: ProviderConfig, signal: AbortSignal) => Promise<CheckResult>;
export type CheckState = {
  status: "idle" | "checking" | "succeeded" | "failed" | "cancelled" | "unavailable";
  message: string;
};
const ResultSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({
    ok: z.literal(false),
    code: z.enum(["authentication", "rate-limit", "connection", "unsupported"]),
  }),
]);
/** A late result from an aborted or replaced check can never update its successor. */
export class ConnectionCheck {
  private controller: AbortController | undefined;
  private generation = 0;
  constructor(
    private readonly publish: (state: CheckState) => void,
    private readonly probe?: ConnectionProbe,
  ) {}
  async start(input: unknown): Promise<void> {
    this.cancel(false);
    const generation = ++this.generation;
    const parsed = ProviderConfigSchema.safeParse(input);
    if (!parsed.success) {
      this.publish({ status: "failed", message: "配置无效，请纠正后保存" });
      return;
    }
    if (!this.probe) {
      this.publish({
        status: "unavailable",
        message: "尚未接入 Provider 适配器；配置已保留，未发起网络请求",
      });
      return;
    }
    const controller = new AbortController();
    this.controller = controller;
    this.publish({ status: "checking", message: "正在检查连接 · 可取消" });
    try {
      const result = ResultSchema.parse(await this.probe(parsed.data, controller.signal));
      if (generation !== this.generation || controller.signal.aborted) return;
      this.publish(
        result.ok
          ? { status: "succeeded", message: "连接检查成功；图片能力仍以单独的能力配置为准" }
          : {
              status: "failed",
              message: {
                authentication: "鉴权失败，请检查凭据引用",
                "rate-limit": "服务限流，请稍后重试",
                connection: "连接失败，请检查 Endpoint 和网络",
                unsupported: "服务不支持该连接检查",
              }[result.code],
            },
      );
    } catch {
      if (generation === this.generation && !controller.signal.aborted)
        this.publish({ status: "failed", message: "连接检查失败；请检查配置和网络（诊断已脱敏）" });
    } finally {
      if (generation === this.generation) this.controller = undefined;
    }
  }
  cancel(publish = true): void {
    const checking = Boolean(this.controller);
    this.generation++;
    this.controller?.abort();
    this.controller = undefined;
    if (publish && checking)
      this.publish({ status: "cancelled", message: "检查已取消；配置和输入已保留" });
  }
}
