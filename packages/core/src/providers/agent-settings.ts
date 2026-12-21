import { z } from "zod";
import {
  AgentProviderIdSchema,
  OversightLevelSchema,
  ProviderRegionSchema,
  ThinkingEffortSchema,
} from "./catalog.ts";

export const AgentSendingScopeSchema = z.enum(["profile-without-contacts", "conversation"]);
export type AgentSendingScope = z.infer<typeof AgentSendingScopeSchema>;

export const AgentModelItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  supportsImages: z.boolean(),
  thinkingLevels: z.array(ThinkingEffortSchema.exclude(["auto"])),
});
export type AgentModelItem = z.infer<typeof AgentModelItemSchema>;

export const AgentCredentialSummarySchema = z.object({
  kind: z.enum(["none", "sealed", "env"]),
  envName: z.string().optional(),
  hasKey: z.boolean(),
});
export type AgentCredentialSummary = z.infer<typeof AgentCredentialSummarySchema>;

export const AgentConnectionViewSchema = z.object({
  connected: z.boolean(),
  activeProvider: AgentProviderIdSchema.nullable(),
  region: ProviderRegionSchema,
  customEndpoint: z.string(),
  model: z.string(),
  thinkingEffort: ThinkingEffortSchema,
  oversight: OversightLevelSchema,
  sendingScope: AgentSendingScopeSchema,
  credential: AgentCredentialSummarySchema,
  savedProviders: z.array(AgentProviderIdSchema),
  models: z.array(AgentModelItemSchema),
  activeModelVision: z.boolean(),
  activeModelThinkingLevels: z.array(ThinkingEffortSchema.exclude(["auto"])),
  chatCount: z.int().nonnegative(),
});
export type AgentConnectionView = z.infer<typeof AgentConnectionViewSchema>;

export const AgentConnectInputSchema = z.object({
  providerId: AgentProviderIdSchema,
  apiKey: z.string().optional(),
  envName: z
    .string()
    .regex(/^[A-Z_][A-Z0-9_]*$/)
    .optional(),
  noKey: z.boolean().optional(),
  region: ProviderRegionSchema.optional(),
  customEndpoint: z.string().optional(),
  model: z.string().optional(),
});
export type AgentConnectInput = z.infer<typeof AgentConnectInputSchema>;

export const AgentUpdateInputSchema = z.object({
  activeProvider: AgentProviderIdSchema.optional(),
  region: ProviderRegionSchema.optional(),
  customEndpoint: z.string().optional(),
  model: z.string().optional(),
  thinkingEffort: ThinkingEffortSchema.optional(),
  oversight: OversightLevelSchema.optional(),
  sendingScope: AgentSendingScopeSchema.optional(),
});
export type AgentUpdateInput = z.infer<typeof AgentUpdateInputSchema>;

export const AgentChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1),
});
export type AgentChatMessage = z.infer<typeof AgentChatMessageSchema>;

export const AgentChatInputSchema = z.object({
  messages: z.array(AgentChatMessageSchema).min(1),
  context: z
    .object({
      page: z.enum(["facts", "jobs", "resumes", "settings"]),
      jobId: z.string().optional(),
      resumeId: z.string().optional(),
    })
    .optional(),
});
export type AgentChatInput = z.infer<typeof AgentChatInputSchema>;
