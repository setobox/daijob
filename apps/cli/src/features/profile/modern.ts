import { z } from "zod";
import { IdSchema, TextSchema } from "../../domain/revisions.ts";

export const skillLevels = ["aware", "basic", "independent", "proficient", "advanced"] as const;
export const skillLevelLabels: Record<(typeof skillLevels)[number], string> = {
  aware: "了解",
  basic: "基础使用",
  independent: "独立应用",
  proficient: "熟练",
  advanced: "深入掌握",
};
export const MonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "请填写有效年月，如 2023.12");
export const PeriodSchema = z
  .strictObject({
    start: MonthSchema.optional(),
    end: MonthSchema.optional(),
    current: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.current && value.end)
      ctx.addIssue({ code: "custom", path: ["end"], message: "至今不能同时填写结束年月" });
    if (value.start && value.end && value.start > value.end)
      ctx.addIssue({ code: "custom", path: ["end"], message: "结束年月不能早于开始年月" });
  });
export const ProfileItemSchema = z.strictObject({
  id: IdSchema,
  text: TextSchema,
  attribution: z.enum(["personal", "team"]).optional(),
});
const orderedItems = z
  .array(ProfileItemSchema)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    "条目标识不能重复",
  );
const items = orderedItems.optional();
const version = z.literal(2);
export const ModernProfileContentSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("personal"),
    formatVersion: version,
    field: z.enum(["name", "email", "phone", "location", "summary", "targetRole"]),
    value: TextSchema,
  }),
  z.strictObject({
    type: z.literal("employment"),
    formatVersion: version,
    employer: TextSchema,
    role: TextSchema.optional(),
    industry: TextSchema.optional(),
    department: TextSchema.optional(),
    period: PeriodSchema.optional(),
    internship: z.boolean().optional(),
    description: TextSchema.optional(),
    responsibilities: items,
    achievements: items,
  }),
  z.strictObject({
    type: z.literal("project"),
    formatVersion: version,
    name: TextSchema,
    role: TextSchema.optional(),
    period: PeriodSchema.optional(),
    contribution: TextSchema.optional(),
    teamOutcome: TextSchema.optional(),
    descriptions: items,
    achievements: items,
  }),
  z.strictObject({
    type: z.literal("skill"),
    formatVersion: version,
    name: TextSchema,
    selfAssessment: TextSchema.optional(),
    level: z.enum(skillLevels).optional(),
  }),
  z.strictObject({
    type: z.literal("education"),
    formatVersion: version,
    name: TextSchema,
    degree: TextSchema.optional(),
    major: TextSchema.optional(),
    fullTime: z.boolean().optional(),
    period: PeriodSchema.optional(),
    experiences: items,
  }),
  z.strictObject({
    type: z.literal("certificate"),
    formatVersion: version,
    name: TextSchema,
    awardedAt: MonthSchema.optional(),
  }),
]);
export type ModernProfileContent = z.infer<typeof ModernProfileContentSchema>;
export type ProfileItem = z.infer<typeof ProfileItemSchema>;
export type ProfileType = ModernProfileContent["type"];

export const ProfileDraftSchema = z.strictObject({
  id: IdSchema,
  revision: z.number().int().positive(),
  type: z.enum(["personal", "employment", "project", "skill", "education", "certificate"]),
  target: z.strictObject({ id: IdSchema, revision: z.number().int().positive() }).optional(),
  replaces: z
    .array(
      z.strictObject({
        id: IdSchema,
        revision: z.number().int().positive().nullable(),
        draftRevision: z.number().int().positive().nullable(),
      }),
    )
    .optional(),
  fields: z.record(z.string(), z.string()),
  items: z.record(z.string(), orderedItems),
});
export type ProfileDraft = z.infer<typeof ProfileDraftSchema>;
