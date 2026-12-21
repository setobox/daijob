import { z } from "zod";

export const JobStatusSchema = z.enum(["draft", "applied", "interviewing", "offer", "closed"]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const JOB_STATUS_META: Record<JobStatus, { readonly label: string }> = {
  draft: { label: "待投" },
  applied: { label: "已投" },
  interviewing: { label: "面试" },
  offer: { label: "Offer" },
  closed: { label: "结束" },
};

export const JobRequirementCategorySchema = z.enum([
  "required",
  "preferred",
  "responsibility",
  "constraint",
]);
export type JobRequirementCategory = z.infer<typeof JobRequirementCategorySchema>;

export const REQUIREMENT_CATEGORY_LABELS: Record<JobRequirementCategory, string> = {
  required: "必需项",
  preferred: "加分项",
  responsibility: "工作职责",
  constraint: "硬性条件",
};

export const WebJobRequirementSchema = z.object({
  id: z.string().min(1),
  category: JobRequirementCategorySchema,
  basis: z.enum(["explicit", "inferred"]),
  text: z.string().min(1),
  quote: z.string().optional(),
});
export type WebJobRequirement = z.infer<typeof WebJobRequirementSchema>;

export const WebJobViewSchema = z.object({
  id: z.string().min(1),
  revision: z.int().positive(),
  name: z.string().min(1),
  company: z.string(),
  status: JobStatusSchema,
  notes: z.string(),
  jdText: z.string(),
  requirements: z.array(WebJobRequirementSchema),
  updatedAt: z.string(),
});
export type WebJobView = z.infer<typeof WebJobViewSchema>;

export const JobEvidenceHitSchema = z.object({
  factId: z.string().min(1),
  title: z.string().min(1),
  type: z.string().min(1),
  summary: z.string(),
  reason: z.string(),
});
export type JobEvidenceHit = z.infer<typeof JobEvidenceHitSchema>;

export const JobEvidenceRowSchema = z.object({
  requirement: WebJobRequirementSchema,
  level: z.enum(["supported", "self-rated", "gap"]),
  hits: z.array(JobEvidenceHitSchema),
});
export type JobEvidenceRow = z.infer<typeof JobEvidenceRowSchema>;

export const JobEvidenceReportSchema = z.object({
  jobId: z.string().min(1),
  summary: z.object({
    supported: z.int().nonnegative(),
    selfRated: z.int().nonnegative(),
    gap: z.int().nonnegative(),
  }),
  rows: z.array(JobEvidenceRowSchema),
});
export type JobEvidenceReport = z.infer<typeof JobEvidenceReportSchema>;
