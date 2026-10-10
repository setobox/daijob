import type { WorkspaceStore } from "./ports.js";
import { z } from "zod";
import { settingsSchema, type Settings, type PublicSettings } from "./contracts.js";
import { DomainError } from "./domain.js";
export const defaults: Settings = settingsSchema.parse({ chat: {}, embedding: {}, jev: {} });
export class SettingsService {
  constructor(
    readonly store: WorkspaceStore,
    private override?: Settings,
  ) {}
  get() {
    return (
      this.override ??
      this.store.find("settings", "main", settingsSchema) ??
      structuredClone(defaults)
    );
  }
  public(): PublicSettings {
    const s = this.get();
    return {
      chat: { baseURL: s.chat.baseURL, modelId: s.chat.modelId, hasKey: !!s.chat.apiKey },
      embedding: {
        baseURL: s.embedding.baseURL,
        modelId: s.embedding.modelId,
        hasKey: !!s.embedding.apiKey,
        enabled: s.embedding.enabled,
      },
      jev: {
        enabled: s.jev.enabled,
        modelId: s.jev.modelId,
        hasKey: !!s.jev.apiKey,
        active: !!(s.jev.enabled && s.jev.apiKey && s.jev.modelId),
      },
    };
  }
  save(input: unknown) {
    const key = z.object({
      apiKey: z.string().max(2000).optional(),
      clearKey: z.boolean().optional(),
    });
    const endpoint = key.extend({ baseURL: z.string().max(2000), modelId: z.string().max(160) });
    const value = z
      .strictObject({
        chat: endpoint,
        embedding: endpoint.extend({ enabled: z.boolean() }),
        jev: key.extend({ enabled: z.boolean(), modelId: z.string().min(1).max(160) }),
      })
      .parse(input);
    const old = this.get();
    for (const e of [value.chat, value.embedding])
      if (e.baseURL) {
        let url: URL;
        try {
          url = new URL(e.baseURL);
        } catch {
          throw new DomainError("模型地址格式不正确。");
        }
        if (
          !["https:", "http:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.search ||
          url.hash
        )
          throw new DomainError("模型地址须为 HTTP(S) 地址，不能包含密码、查询参数或片段。");
      }
    const secret = (next: z.infer<typeof key>, previous: string) =>
      next.clearKey ? "" : next.apiKey?.trim() || previous;
    const result = settingsSchema.parse({
      chat: {
        baseURL: value.chat.baseURL.replace(/\/$/u, ""),
        modelId: value.chat.modelId,
        apiKey: secret(value.chat, old.chat.apiKey),
      },
      embedding: {
        baseURL: value.embedding.baseURL.replace(/\/$/u, ""),
        modelId: value.embedding.modelId,
        enabled: value.embedding.enabled,
        apiKey: secret(value.embedding, old.embedding.apiKey),
      },
      jev: {
        enabled: value.jev.enabled,
        modelId: value.jev.modelId,
        apiKey: secret(value.jev, old.jev.apiKey),
      },
    });
    this.override = undefined;
    this.store.put("settings", "main", result);
    return this.public();
  }
}
