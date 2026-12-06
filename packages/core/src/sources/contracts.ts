import { z } from "zod";
import { RevisionRefSchema, TextSchema, sameRevision } from "../domain/revisions.ts";

export const SourceSchema = RevisionRefSchema.extend({
  kind: z.literal("source"),
  origin: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("user-statement") }),
    z.strictObject({ kind: z.literal("paste") }),
    z.strictObject({ kind: z.literal("image-transcription"), asset: RevisionRefSchema }),
    z.strictObject({ kind: z.literal("image-file"), asset: RevisionRefSchema }),
    z.strictObject({
      kind: z.literal("file"),
      filename: TextSchema,
      format: z.enum(["txt", "markdown", "pdf", "docx"]),
      sha256: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    }),
  ]),
  text: z.string(),
}).refine(
  ({ text, origin }) =>
    text.trim().length > 0 ||
    (text === "" &&
      (origin.kind === "image-file" ||
        (origin.kind === "file" && origin.format === "pdf" && !!origin.sha256))),
  { message: "来源文本不能为空" },
);
export type Source = z.infer<typeof SourceSchema>;

/** Offsets are zero-based UTF-16 code units, [start, end), matching String.slice. */
export const SourceCitationSchema = z
  .strictObject({
    source: RevisionRefSchema,
    start: z.int().nonnegative(),
    end: z.int().positive(),
    quote: TextSchema,
  })
  .refine((citation) => citation.end - citation.start === citation.quote.length, {
    message: "引用范围必须与原文片段长度一致",
  });
export type SourceCitation = z.infer<typeof SourceCitationSchema>;

export function resolveCitation(citation: SourceCitation, source: Source): string | null {
  if (!sameRevision(citation.source, source)) return null;
  const excerpt = source.text.slice(citation.start, citation.end);
  return excerpt === citation.quote ? excerpt : null;
}
