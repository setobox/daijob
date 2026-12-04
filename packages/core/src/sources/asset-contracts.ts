import { z } from "zod";
import { RevisionRefSchema, TextSchema } from "../domain/revisions.ts";

export const AssetSchema = z.strictObject({
  id: z.uuid(),
  revision: z.literal(1),
  filename: TextSchema,
  mediaType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z
    .int()
    .positive()
    .max(20 * 1024 * 1024),
  origin: z.strictObject({ kind: z.literal("file"), path: TextSchema }),
});
export type Asset = z.infer<typeof AssetSchema>;
export const MessageContentSchema = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("text"),
      text: z.string(),
      source: RevisionRefSchema.optional(),
      importMethod: z.enum(["typed", "paste", "file", "edited"]),
    }),
    z.strictObject({ kind: z.literal("image"), asset: RevisionRefSchema }),
  ]),
);
export type MessageContent = z.infer<typeof MessageContentSchema>;
