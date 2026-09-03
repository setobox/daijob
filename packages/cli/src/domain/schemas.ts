import { z } from "zod";

export const schemaVersion = 1 as const;

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^[a-z0-9][a-z0-9._-]*$/iu, "标识只能包含字母、数字、点、下划线和连字符");
const nonEmptyTextSchema = z.string().trim().min(1);
const timestampSchema = z.iso.datetime({ offset: true });
const relativeFilePathSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => {
    const normalizedPath = value.replaceAll("\\", "/");
    return (
      !normalizedPath.startsWith("/") &&
      !/^[a-z]:/iu.test(normalizedPath) &&
      normalizedPath.split("/").every((segment) => segment !== "..")
    );
  }, "文件路径必须位于 .daijob 数据目录内");

export const sessionContentKindSchema = z.enum([
  "jd",
  "greeting",
  "recruiter-reply",
  "introduction",
  "interview-preparation",
  "resume",
  "other",
]);

export const manifestSchema = z.strictObject({
  schemaVersion: z.literal(schemaVersion),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  currentProfileId: identifierSchema.optional(),
  lastSessionId: identifierSchema.optional(),
});

export const profileRecordSchema = z.strictObject({
  id: identifierSchema,
  name: nonEmptyTextSchema,
  targetRole: nonEmptyTextSchema,
  markdownPath: relativeFilePathSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const jobRecordSchema = z.strictObject({
  id: identifierSchema,
  profileId: identifierSchema,
  company: nonEmptyTextSchema,
  role: nonEmptyTextSchema,
  jdPath: relativeFilePathSchema,
  techStack: z.array(nonEmptyTextSchema),
  responsibilities: z.array(nonEmptyTextSchema),
  requirements: z.array(nonEmptyTextSchema),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const turnRecordSchema = z.strictObject({
  id: identifierSchema,
  role: z.enum(["user", "assistant", "tool"]),
  content: z.string(),
  status: z.enum(["completed", "failed", "cancelled", "interrupted"]),
  createdAt: timestampSchema,
  toolCallId: identifierSchema.optional(),
  error: z.string().optional(),
});

export const sessionContentBlockSchema = z.strictObject({
  id: identifierSchema,
  kind: sessionContentKindSchema,
  title: nonEmptyTextSchema,
  markdown: z.string(),
  createdAt: timestampSchema,
  sourceTurnId: identifierSchema.optional(),
});

export const toolInvocationRecordSchema = z.strictObject({
  toolCallId: identifierSchema,
  toolId: identifierSchema,
  status: z.enum([
    "pending",
    "awaiting-interaction",
    "running",
    "completed",
    "failed",
    "rejected",
    "cancelled",
  ]),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  error: z.string().optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

const interactionOptionSchema = z.strictObject({
  id: identifierSchema,
  label: nonEmptyTextSchema,
  description: z.string().optional(),
});

const interactionBaseShape = {
  id: identifierSchema,
  toolCallId: identifierSchema,
  title: nonEmptyTextSchema,
  message: z.string(),
  createdAt: timestampSchema,
};

export const confirmInteractionSchema = z.strictObject({
  ...interactionBaseShape,
  kind: z.literal("confirm"),
  confirmLabel: nonEmptyTextSchema.optional(),
  cancelLabel: nonEmptyTextSchema.optional(),
});

export const selectInteractionSchema = z.strictObject({
  ...interactionBaseShape,
  kind: z.literal("select"),
  options: z.array(interactionOptionSchema).min(1),
  initialOptionId: identifierSchema.optional(),
});

export const multiSelectInteractionSchema = z.strictObject({
  ...interactionBaseShape,
  kind: z.literal("multi-select"),
  options: z.array(interactionOptionSchema).min(1),
  initialOptionIds: z.array(identifierSchema),
  minimumSelections: z.number().int().nonnegative().optional(),
  maximumSelections: z.number().int().positive().optional(),
});

const formFieldSchema = z.strictObject({
  id: identifierSchema,
  label: nonEmptyTextSchema,
  type: z.enum(["text", "textarea", "path"]),
  required: z.boolean(),
  initialValue: z.string().optional(),
  description: z.string().optional(),
});

export const formInteractionSchema = z.strictObject({
  ...interactionBaseShape,
  kind: z.literal("form"),
  fields: z.array(formFieldSchema).min(1),
});

export const pendingInteractionSchema = z.discriminatedUnion("kind", [
  confirmInteractionSchema,
  selectInteractionSchema,
  multiSelectInteractionSchema,
  formInteractionSchema,
]);

export const sessionRecordSchema = z.strictObject({
  id: identifierSchema,
  kind: z.enum(["profile", "job", "agent"]),
  title: nonEmptyTextSchema,
  profileId: identifierSchema.optional(),
  jobId: identifierSchema.optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  turns: z.array(turnRecordSchema),
  contents: z.array(sessionContentBlockSchema),
  toolInvocations: z.array(toolInvocationRecordSchema),
  pendingInteraction: pendingInteractionSchema.optional(),
});

export type Manifest = z.infer<typeof manifestSchema>;
export type ProfileRecord = z.infer<typeof profileRecordSchema>;
export type JobRecord = z.infer<typeof jobRecordSchema>;
export type TurnRecord = z.infer<typeof turnRecordSchema>;
export type SessionContentKind = z.infer<typeof sessionContentKindSchema>;
export type SessionContentBlock = z.infer<typeof sessionContentBlockSchema>;
export type ToolInvocationRecord = z.infer<typeof toolInvocationRecordSchema>;
export type ConfirmInteraction = z.infer<typeof confirmInteractionSchema>;
export type SelectInteraction = z.infer<typeof selectInteractionSchema>;
export type MultiSelectInteraction = z.infer<typeof multiSelectInteractionSchema>;
export type FormInteraction = z.infer<typeof formInteractionSchema>;
export type InteractionRequest = z.infer<typeof pendingInteractionSchema>;
export type PendingInteraction = InteractionRequest;
export type SessionRecord = z.infer<typeof sessionRecordSchema>;
