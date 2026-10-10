import { z } from "zod";
import { RevisionRefSchema, TextSchema } from "../../domain/revisions.ts";

const SupportSchema = z.enum(["supported", "unsupported", "unknown"]);
export const ProviderCapabilitiesSchema = z.strictObject({
  streaming: SupportSchema,
  structuredOutput: SupportSchema,
  cancellation: SupportSchema,
  imageInput: SupportSchema.default("unknown"),
});
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

/** Snapshot of the selected configuration/model, not a secret-bearing SDK config. */
export const ProviderSnapshotSchema = z.strictObject({
  config: RevisionRefSchema,
  type: z.enum(["openai", "openai-compatible", "anthropic", "google"]),
  model: TextSchema,
  capabilities: ProviderCapabilitiesSchema,
});
export type ProviderSnapshot = z.infer<typeof ProviderSnapshotSchema>;
