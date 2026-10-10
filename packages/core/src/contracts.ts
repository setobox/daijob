import { z } from "zod";

export const idSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[\w:.-]+$/u);
export const entryKinds = ["basic", "work", "project", "skill", "education", "other"] as const;
export const kindLabels: Record<(typeof entryKinds)[number], string> = {
  basic: "基本信息",
  work: "工作经历",
  project: "项目经历",
  skill: "技能",
  education: "教育经历",
  other: "其他资料",
};
export const entryContentSchema = z.strictObject({
  kind: z.enum(entryKinds),
  title: z.string().trim().min(1).max(200),
  fields: z.record(z.string().max(80), z.string().max(3000)).default({}),
  body: z.string().max(80000).default(""),
  tags: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
});
export const sourceSchema = z.strictObject({
  kind: z.enum(["manual", "import", "agent", "restore"]),
  label: z.string().max(300),
  documentId: idSchema.optional(),
  excerpt: z.string().max(80000).optional(),
});
export type EntryContent = z.infer<typeof entryContentSchema>;
export const scratchSchema = z.strictObject({
  id: idSchema,
  content: entryContentSchema.extend({ title: z.string().max(200) }),
  updatedAt: z.string(),
});
export type Source = z.infer<typeof sourceSchema>;
export const entrySchema = z.strictObject({
  id: idSchema,
  revisionId: idSchema,
  archived: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const entryRevisionSchema = z.strictObject({
  id: idSchema,
  entryId: idSchema,
  number: z.number().int().positive(),
  content: entryContentSchema,
  source: sourceSchema,
  summary: z.string().max(500),
  createdAt: z.string(),
});
export const entryDraftSchema = z.strictObject({
  entryId: idSchema,
  baseRevisionId: idSchema,
  content: entryContentSchema.extend({ title: z.string().max(200) }),
  updatedAt: z.string(),
});
export type Entry = z.infer<typeof entrySchema>;
export type EntryRevision = z.infer<typeof entryRevisionSchema>;
export type EntryDraft = z.infer<typeof entryDraftSchema>;
export interface EntryView extends Entry {
  revision: EntryRevision;
  draft: EntryDraft | null;
  usedBy: { id: string; title: string }[];
}
export const saveEntrySchema = z.strictObject({
  baseRevisionId: idSchema,
  content: entryContentSchema,
  summary: z.string().max(500).default("更新资料"),
  source: sourceSchema.default({ kind: "manual", label: "手动编辑" }),
});

export const resumeBlockSchema = z.strictObject({
  id: idSchema,
  entryId: idSchema,
  revisionId: idSchema,
  expression: z.string().max(80000),
  visible: z.boolean(),
});
export const resumeContentSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  targetRole: z.string().trim().max(200),
  jd: z.string().max(80000),
  blocks: z.array(resumeBlockSchema).max(100),
  fontSize: z.number().min(10).max(16).default(12),
  lineHeight: z.number().min(1.2).max(2).default(1.6),
});
export const resumeSchema = z.strictObject({
  id: idSchema,
  revisionId: idSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const resumeRevisionSchema = z.strictObject({
  id: idSchema,
  resumeId: idSchema,
  number: z.number().int().positive(),
  content: resumeContentSchema,
  summary: z.string(),
  createdAt: z.string(),
});
export type ResumeContent = z.infer<typeof resumeContentSchema>;
export type ResumeBlock = z.infer<typeof resumeBlockSchema>;
export type ResumeRevision = z.infer<typeof resumeRevisionSchema>;
export interface ResumeView extends z.infer<typeof resumeSchema> {
  revision: ResumeRevision;
  outdatedBlockIds: string[];
}
export const proposalSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(["sync", "entry"]),
  status: z.enum(["pending", "accepted", "rejected"]),
  createdAt: z.string(),
  resumeId: idSchema.optional(),
  resumeRevisionId: idSchema.optional(),
  blockId: idSchema.optional(),
  entryId: idSchema,
  baseRevisionId: idSchema,
  targetRevisionId: idSchema.optional(),
  content: entryContentSchema.optional(),
  beforeExpression: z.string().optional(),
  expression: z.string().optional(),
  needsReview: z.boolean().default(false),
});
export type ChangeProposal = z.infer<typeof proposalSchema>;
export const acceptProposalsSchema = z
  .array(
    z.strictObject({
      id: idSchema,
      expression: z.string().max(80000).optional(),
      content: entryContentSchema.optional(),
    }),
  )
  .min(1)
  .max(100);

export const passageSchema = z.strictObject({
  id: z.string(),
  sourceId: idSchema,
  revisionId: idSchema,
  kind: z.enum(["entry", "jd"]),
  title: z.string(),
  text: z.string(),
  position: z.number().int().nonnegative(),
});
export type RetrievedPassage = z.infer<typeof passageSchema>;
export interface SearchResult {
  passages: RetrievedPassage[];
  mode: "keyword" | "hybrid";
  reranked: boolean;
  notice?: string;
}
export const endpointSchema = z.strictObject({
  baseURL: z.string().default(""),
  modelId: z.string().max(160).default(""),
  apiKey: z.string().max(2000).default(""),
});
export const settingsSchema = z.strictObject({
  chat: endpointSchema,
  embedding: endpointSchema.extend({ enabled: z.boolean().default(false) }),
  jev: z.strictObject({
    enabled: z.boolean().default(false),
    apiKey: z.string().max(2000).default(""),
    modelId: z.string().max(160).default("jev-latest"),
  }),
});
export type Settings = z.infer<typeof settingsSchema>;
export interface PublicSettings {
  chat: { baseURL: string; modelId: string; hasKey: boolean };
  embedding: { baseURL: string; modelId: string; hasKey: boolean; enabled: boolean };
  jev: { enabled: boolean; modelId: string; hasKey: boolean; active: boolean };
}
export const agentMessageSchema = z.strictObject({
  taskId: idSchema.optional(),
  operations: z.array(z.string()).optional(),
  id: idSchema,
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  status: z.enum(["running", "completed", "cancelled", "error"]),
  sources: z.array(passageSchema).default([]),
  proposalIds: z.array(idSchema).default([]),
  notice: z.string().optional(),
  createdAt: z.string(),
});
export const agentSessionSchema = z.strictObject({
  id: idSchema,
  title: z.string(),
  resumeId: idSchema.optional(),
  snapshotId: idSchema.optional(),
  messages: z.array(agentMessageSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentSession = z.infer<typeof agentSessionSchema>;
export const exportSchema = z.strictObject({
  id: idSchema,
  resumeId: idSchema,
  resumeRevisionId: idSchema,
  content: resumeContentSchema,
  entries: z.array(entryRevisionSchema),
  templateVersion: z.literal(1),
  note: z.string(),
  fileName: z.string(),
  createdAt: z.string(),
});
export type ExportSnapshot = z.infer<typeof exportSchema>;
export const evaluationSchema = z.strictObject({
  id: idSchema,
  resumeId: idSchema,
  resumeRevisionId: idSchema,
  entryRevisionIds: z.record(z.string(), z.string()),
  rubricVersion: z.literal(1),
  model: z.string(),
  results: z.array(
    z.strictObject({
      label: z.string(),
      score: z.number().min(0).max(3),
      confidence: z.number().min(0).max(1),
      probabilities: z.record(z.string(), z.number()),
      legend: z.record(z.string(), z.string()),
      sourceIds: z.array(z.string()),
    }),
  ),
  createdAt: z.string(),
});
export type EvaluationResult = z.infer<typeof evaluationSchema>;
export const importSchema = z.strictObject({
  id: idSchema,
  hash: z.string(),
  fileName: z.string(),
  text: z.string(),
  createdAt: z.string(),
  drafts: z.array(entryContentSchema),
  decisions: z.record(z.string(), z.string()).default({}),
});
export type ImportDocument = z.infer<typeof importSchema>;
export const draftInputSchema = z.strictObject({
  baseRevisionId: idSchema,
  content: entryContentSchema.extend({ title: z.string().max(200) }),
});
export const proposalInputSchema = z.strictObject({
  entryId: idSchema,
  baseRevisionId: idSchema,
  content: entryContentSchema,
});
export const taskSchema = z.strictObject({
  id: idSchema,
  kind: z.string(),
  status: z.enum(["running", "completed", "cancelled", "error"]),
  progress: z.number().min(0).max(100),
  message: z.string(),
  resultId: idSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Task = z.infer<typeof taskSchema>;
