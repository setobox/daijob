import { z } from "zod";
import { ConfirmedFactSchema } from "./contracts.ts";
import { ProfileDraftSchema } from "./modern.ts";
import { SourceSchema } from "../sources/contracts.ts";

export const FactDraftSchema = ProfileDraftSchema.pick({ type: true, fields: true, items: true });
export type FactDraft = z.infer<typeof FactDraftSchema>;

export const FactEntrySchema = z.object({ fact: ConfirmedFactSchema, draft: FactDraftSchema });
export type FactEntry = z.infer<typeof FactEntrySchema>;

const choices = z.array(z.object({ value: z.string(), label: z.string() }));
export const FactLibrarySchema = z.object({
  entries: z.array(FactEntrySchema),
  types: z.array(
    z.object({
      type: FactDraftSchema.shape.type,
      label: z.string(),
      fields: z.array(
        z.object({
          key: z.string(),
          label: z.string(),
          kind: z.enum(["month", "boolean", "level", "items"]).optional(),
          required: z.boolean().optional(),
        }),
      ),
    }),
  ),
  personalFields: choices,
  skillLevels: choices,
});
export type FactLibrary = z.infer<typeof FactLibrarySchema>;

export const FactSearchSchema = z.object({
  entries: z.array(FactEntrySchema),
  total: z.int().nonnegative(),
  terms: z.array(z.string()),
});

export const FactSourceSchema = z.object({
  source: SourceSchema,
  recordedAt: z.iso.datetime().optional(),
  location: z
    .object({ start: z.int().nonnegative(), end: z.int().positive(), quote: z.string() })
    .optional(),
});
