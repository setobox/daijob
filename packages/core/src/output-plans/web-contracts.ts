import { z } from "zod";

export const ResumeDensitySchema = z.enum(["standard", "compact"]);
export type ResumeDensity = z.infer<typeof ResumeDensitySchema>;

export const ResumeSectionTypeSchema = z.enum([
  "personal",
  "skill",
  "employment",
  "project",
  "education",
  "certificate",
]);
export type ResumeSectionType = z.infer<typeof ResumeSectionTypeSchema>;

export const ResumeItemSchema = z.object({
  id: z.string().min(1),
  factId: z.string().min(1),
  type: ResumeSectionTypeSchema,
  field: z.string().optional(),
  heading: z.string(),
  subheading: z.string(),
  period: z.string(),
  text: z.string(),
  originalText: z.string(),
  selected: z.boolean(),
  locked: z.boolean(),
  diffReason: z.string().optional(),
});
export type ResumeItem = z.infer<typeof ResumeItemSchema>;

export const ResumeTailorStepSchema = z.object({
  itemId: z.string().min(1),
  heading: z.string(),
  action: z.enum(["rewrite", "promote", "include"]),
  before: z.string(),
  after: z.string(),
  reason: z.string(),
});
export type ResumeTailorStep = z.infer<typeof ResumeTailorStepSchema>;

export const ResumeTailorPlanSchema = z.object({
  id: z.string().min(1),
  summary: z.string(),
  steps: z.array(ResumeTailorStepSchema),
});
export type ResumeTailorPlan = z.infer<typeof ResumeTailorPlanSchema>;

export const ResumeCheckpointSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  summary: z.string(),
  previousItems: z.array(ResumeItemSchema),
});
export type ResumeCheckpoint = z.infer<typeof ResumeCheckpointSchema>;

export const WebResumeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  jobId: z.string().nullable(),
  jobName: z.string().optional(),
  templateId: z.literal("modern-cn"),
  density: ResumeDensitySchema,
  items: z.array(ResumeItemSchema),
  pendingPlan: ResumeTailorPlanSchema.nullable(),
  lastCheckpoint: ResumeCheckpointSchema.nullable(),
  updatedAt: z.string(),
});
export type WebResume = z.infer<typeof WebResumeSchema>;

export const ResumeSyncPreviewSchema = z.object({
  token: z.string().min(1),
  versions: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      pending: z.boolean(),
      protectedCount: z.number().int().nonnegative(),
      changes: z.array(z.object({ before: z.string().nullable(), after: z.string() })),
    }),
  ),
});
export type ResumeSyncPreview = z.infer<typeof ResumeSyncPreviewSchema>;

const sectionTitles: Record<Exclude<ResumeSectionType, "personal">, string> = {
  skill: "专业技能",
  employment: "工作经历",
  project: "项目经历",
  education: "教育经历",
  certificate: "资格证书",
};

/**
 * 仅导出选中的正文，排除内部标识和分析信息。
 */
export function renderWebResumeMarkdown(resume: WebResume): string {
  const selected = resume.items.filter((item) => item.selected);
  const personal = selected.filter((item) => item.type === "personal");
  const nameItem = personal.find((item) => item.field === "name");
  const summaryItem = personal.find((item) => item.field === "summary");
  const contacts = personal.filter((item) => item.field !== "name" && item.field !== "summary");

  const chunks: string[] = [];
  chunks.push(`# ${nameItem?.text.trim() || resume.title}`);
  if (contacts.length > 0) {
    chunks.push(contacts.map((item) => `${item.heading}：${item.text.trim()}`).join(" | "));
  }
  if (summaryItem?.text.trim()) {
    chunks.push(summaryItem.text.trim());
  }

  const order: Exclude<ResumeSectionType, "personal">[] = [
    "skill",
    "employment",
    "project",
    "education",
    "certificate",
  ];

  for (const type of order) {
    const group = selected.filter((item) => item.type === type);
    if (group.length === 0) continue;
    chunks.push(`## ${sectionTitles[type]}`);
    for (const item of group) {
      const header = [item.heading, item.subheading, item.period].filter(Boolean).join(" · ");
      if (type === "skill") {
        chunks.push(`- **${item.heading}**：${item.text.trim()}`);
      } else {
        if (header) chunks.push(`### ${header}`);
        const lines = item.text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        for (const line of lines) {
          chunks.push(line.startsWith("-") ? line : `- ${line}`);
        }
      }
    }
  }

  return `${chunks.join("\n\n")}\n`;
}
