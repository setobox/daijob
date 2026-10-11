import { z } from "zod";
import { RevisionRefSchema, TextSchema } from "../../domain/revisions.ts";
import { SourceCitationSchema } from "../sources/contracts.ts";
import { ModernProfileContentSchema } from "./modern.ts";

/** Unknown details are omitted, never inferred from a job requirement. */
export const LegacyProfileContentSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("personal"),
    field: z.enum(["name", "email", "phone", "location", "summary"]),
    value: TextSchema,
  }),
  z.strictObject({
    type: z.literal("employment"),
    employer: TextSchema,
    role: TextSchema,
    description: TextSchema.optional(),
  }),
  z.strictObject({
    type: z.literal("project"),
    name: TextSchema,
    role: TextSchema.optional(),
    contribution: TextSchema,
    teamOutcome: TextSchema.optional(),
  }),
  z.strictObject({
    type: z.literal("skill"),
    name: TextSchema,
    selfAssessment: TextSchema,
  }),
]);
export const ProfileContentSchema = z.union([
  LegacyProfileContentSchema,
  ModernProfileContentSchema,
]);
export type LegacyProfileContent = z.infer<typeof LegacyProfileContentSchema>;
export type ProfileContent = z.infer<typeof ProfileContentSchema>;

export const ConfirmedFactSchema = RevisionRefSchema.extend({
  kind: z.literal("confirmed-fact"),
  status: z.enum(["active", "archived"]),
  content: ProfileContentSchema,
  sources: z.array(SourceCitationSchema).min(1),
});
export type ConfirmedFact = z.infer<typeof ConfirmedFactSchema>;
