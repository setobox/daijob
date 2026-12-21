import {
  AGENT_PROVIDERS,
  AgentProviderIdSchema,
  OversightLevelSchema,
  ProviderRegionSchema,
  ThinkingEffortSchema,
  prettyModelName,
  type AgentConnectionView,
  type AgentModelItem,
  type AgentProviderId,
  type AgentSendingScope,
  type OversightLevel,
  type ProviderRegion,
  type ThinkingEffort,
} from "@daijob/core";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { SecretVault, type StoredCredential } from "../credentials/seal.ts";

const PersistedSchema = z.object({
  activeProvider: AgentProviderIdSchema.nullable().default(null),
  regions: z.record(z.string(), ProviderRegionSchema).default({}),
  customEndpoint: z.string().default(""),
  models: z.record(z.string(), z.string()).default({}),
  thinkingEfforts: z.record(z.string(), ThinkingEffortSchema).default({}),
  oversight: OversightLevelSchema.default("checkpoint"),
  sendingScope: z
    .enum(["profile-without-contacts", "conversation"])
    .default("profile-without-contacts"),
  discoveredModels: z.record(z.string(), z.array(z.string())).default({}),
  chatCount: z.int().nonnegative().default(0),
});

type PersistedAgentSettings = z.infer<typeof PersistedSchema>;

function defaultSettings(): PersistedAgentSettings {
  return PersistedSchema.parse({});
}

export function buildModelItem(providerId: AgentProviderId, modelId: string): AgentModelItem {
  const meta = AGENT_PROVIDERS[providerId];
  return {
    id: modelId,
    name: prettyModelName(modelId) || modelId,
    supportsImages: meta.visionGuess(modelId),
    thinkingLevels: [...meta.thinkingLevels(modelId)],
  };
}

export class AgentSettingsStore {
  private readonly settingsPath: string;
  readonly vault: SecretVault;

  constructor(private readonly dataDir: string) {
    this.settingsPath = resolve(dataDir, "agent-settings.json");
    this.vault = new SecretVault(dataDir);
  }

  read(): PersistedAgentSettings {
    if (!existsSync(this.settingsPath)) return defaultSettings();
    try {
      const parsed = PersistedSchema.safeParse(JSON.parse(readFileSync(this.settingsPath, "utf8")));
      return parsed.success ? parsed.data : defaultSettings();
    } catch {
      return defaultSettings();
    }
  }

  private write(next: PersistedAgentSettings) {
    mkdirSync(this.dataDir, { recursive: true });
    const temp = `${this.settingsPath}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(temp, JSON.stringify(next, null, 2));
    renameSync(temp, this.settingsPath);
  }

  saveConnection(params: {
    providerId: AgentProviderId;
    credential?: StoredCredential;
    region?: ProviderRegion;
    customEndpoint?: string;
    model?: string;
    discoveredModels?: string[];
  }): AgentConnectionView {
    const current = this.read();
    if (params.credential) {
      this.vault.set(params.providerId, params.credential);
    }
    const next: PersistedAgentSettings = {
      ...current,
      activeProvider: params.providerId,
      regions:
        params.region !== undefined
          ? { ...current.regions, [params.providerId]: params.region }
          : current.regions,
      customEndpoint:
        params.providerId === "custom" && params.customEndpoint !== undefined
          ? params.customEndpoint.trim()
          : current.customEndpoint,
      discoveredModels:
        params.discoveredModels !== undefined
          ? { ...current.discoveredModels, [params.providerId]: params.discoveredModels }
          : current.discoveredModels,
      models: { ...current.models },
    };

    const list = params.discoveredModels ?? next.discoveredModels[params.providerId] ?? [];
    const chosenModel =
      params.model?.trim() ||
      next.models[params.providerId] ||
      list[0] ||
      AGENT_PROVIDERS[params.providerId].recommendedModels[0] ||
      "";
    if (chosenModel) next.models[params.providerId] = chosenModel;

    this.write(next);
    return this.getView();
  }

  update(patch: {
    activeProvider?: AgentProviderId | undefined;
    region?: ProviderRegion | undefined;
    customEndpoint?: string | undefined;
    model?: string | undefined;
    thinkingEffort?: ThinkingEffort | undefined;
    oversight?: OversightLevel | undefined;
    sendingScope?: AgentSendingScope | undefined;
    discoveredModels?: string[] | undefined;
  }): AgentConnectionView {
    const current = this.read();
    const targetProvider = patch.activeProvider ?? current.activeProvider;
    const next: PersistedAgentSettings = {
      ...current,
      ...(patch.activeProvider !== undefined && { activeProvider: patch.activeProvider }),
      ...(patch.customEndpoint !== undefined && { customEndpoint: patch.customEndpoint.trim() }),
      ...(patch.oversight !== undefined && { oversight: patch.oversight }),
      ...(patch.sendingScope !== undefined && { sendingScope: patch.sendingScope }),
      regions: { ...current.regions },
      models: { ...current.models },
      thinkingEfforts: { ...current.thinkingEfforts },
      discoveredModels: { ...current.discoveredModels },
    };

    if (targetProvider) {
      if (patch.region !== undefined) next.regions[targetProvider] = patch.region;
      if (patch.model !== undefined) next.models[targetProvider] = patch.model.trim();
      if (patch.thinkingEffort !== undefined) {
        next.thinkingEfforts[targetProvider] = patch.thinkingEffort;
      }
      if (patch.discoveredModels !== undefined) {
        next.discoveredModels[targetProvider] = patch.discoveredModels;
        if (!next.models[targetProvider] && patch.discoveredModels[0]) {
          next.models[targetProvider] = patch.discoveredModels[0];
        }
      }
    }

    this.write(next);
    return this.getView();
  }

  removeKey(providerId: AgentProviderId): AgentConnectionView {
    this.vault.remove(providerId);
    const current = this.read();
    const discovered = { ...current.discoveredModels };
    delete discovered[providerId];
    const remaining = this.savedProviderIds();
    const nextActive =
      current.activeProvider === providerId ? (remaining[0] ?? null) : current.activeProvider;
    this.write({
      ...current,
      activeProvider: nextActive,
      discoveredModels: discovered,
    });
    return this.getView();
  }

  incrementChatCount() {
    const current = this.read();
    this.write({ ...current, chatCount: current.chatCount + 1 });
  }

  clearChatCount(): AgentConnectionView {
    const current = this.read();
    this.write({ ...current, chatCount: 0 });
    return this.getView();
  }

  savedProviderIds(): AgentProviderId[] {
    return this.vault
      .listIds()
      .map((id) => AgentProviderIdSchema.safeParse(id))
      .filter((parsed): parsed is { success: true; data: AgentProviderId } => parsed.success)
      .map((parsed) => parsed.data);
  }

  getView(): AgentConnectionView {
    const settings = this.read();
    const active = settings.activeProvider;
    const savedProviders = this.savedProviderIds();
    const credential = active
      ? this.vault.summary(active)
      : { kind: "none" as const, hasKey: false };
    const region = active ? (settings.regions[active] ?? 0) : 0;
    const model = active ? (settings.models[active] ?? "") : "";
    const thinkingEffort = active ? (settings.thinkingEfforts[active] ?? "auto") : "auto";
    const rawIds = active
      ? Array.from(
          new Set([
            ...(settings.discoveredModels[active] ?? []),
            ...(model ? [model] : []),
            ...AGENT_PROVIDERS[active].recommendedModels,
          ]),
        )
      : [];
    const models = active ? rawIds.map((id) => buildModelItem(active, id)) : [];
    const activeMeta = active && model ? buildModelItem(active, model) : null;
    const connected = Boolean(
      active &&
      credential.hasKey &&
      (active !== "custom" || Boolean(settings.customEndpoint.trim())),
    );

    return {
      connected,
      activeProvider: active,
      region,
      customEndpoint: settings.customEndpoint,
      model,
      thinkingEffort,
      oversight: settings.oversight,
      sendingScope: settings.sendingScope,
      credential,
      savedProviders,
      models,
      activeModelVision: activeMeta?.supportsImages ?? false,
      activeModelThinkingLevels: activeMeta?.thinkingLevels ?? [],
      chatCount: settings.chatCount,
    };
  }
}
