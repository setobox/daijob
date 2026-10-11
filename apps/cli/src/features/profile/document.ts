import { randomUUID } from "node:crypto";
import type { ConfirmedFact, ProfileContent } from "./contracts.ts";
import {
  ModernProfileContentSchema,
  ProfileDraftSchema,
  skillLevelLabels,
  skillLevels,
  type ProfileDraft,
  type ProfileItem,
  type ProfileType,
  type ModernProfileContent,
} from "./modern.ts";

export type ProfileField = {
  key: string;
  label: string;
  kind?: "month" | "boolean" | "level" | "items";
  required?: boolean;
};
const period: ProfileField[] = [
  { key: "start", label: "开始年月", kind: "month" },
  { key: "end", label: "结束年月", kind: "month" },
  { key: "current", label: "至今", kind: "boolean" },
];
export const profileTypeLabels: Record<ProfileType, string> = {
  personal: "基本信息",
  skill: "专业技能",
  employment: "工作经历",
  project: "项目经历",
  education: "教育经历",
  certificate: "资格证书",
};
export const personalNames = [
  "name",
  "email",
  "phone",
  "location",
  "targetRole",
  "summary",
] as const;
export const personalNamesLabels: Record<(typeof personalNames)[number], string> = {
  name: "姓名",
  email: "邮箱",
  phone: "手机号",
  location: "所在地",
  targetRole: "求职意向岗位",
  summary: "个人简介",
};
export const profileFields: Record<ProfileType, ProfileField[]> = {
  personal: [{ key: "value", label: "内容", required: true }],
  skill: [
    { key: "name", label: "技能名称", required: true },
    { key: "level", label: "熟练度", kind: "level" },
    { key: "selfAssessment", label: "能力说明" },
  ],
  employment: [
    { key: "employer", label: "公司名称", required: true },
    { key: "industry", label: "所属行业" },
    { key: "department", label: "所属部门" },
    { key: "role", label: "职位名称" },
    ...period,
    { key: "internship", label: "实习经历", kind: "boolean" },
    { key: "responsibilities", label: "工作内容", kind: "items" },
    { key: "achievements", label: "业绩", kind: "items" },
  ],
  project: [
    { key: "name", label: "项目名称", required: true },
    { key: "role", label: "担任角色" },
    ...period,
    { key: "descriptions", label: "项目描述", kind: "items" },
    { key: "achievements", label: "业绩", kind: "items" },
  ],
  education: [
    { key: "name", label: "学校名称", required: true },
    { key: "degree", label: "学历" },
    { key: "major", label: "专业" },
    { key: "fullTime", label: "全日制", kind: "boolean" },
    ...period,
    { key: "experiences", label: "在校经历", kind: "items" },
  ],
  certificate: [
    { key: "name", label: "证书名称", required: true },
    { key: "awardedAt", label: "取得年月", kind: "month" },
  ],
};

export function emptyProfileDraft(
  type: ProfileType,
  fields: Record<string, string> = {},
  id: string = randomUUID(),
): ProfileDraft {
  return {
    id,
    revision: 1,
    type,
    fields: { ...(type === "personal" ? { field: "name" } : {}), ...fields },
    items: {},
  };
}
export function draftFromFact(fact: ConfirmedFact): ProfileDraft {
  const content = fact.content;
  const draft = emptyProfileDraft(content.type, {}, fact.id);
  draft.target = { id: fact.id, revision: fact.revision };
  for (const [key, value] of Object.entries(content)) {
    if (key === "type" || key === "formatVersion" || value === undefined) continue;
    if (typeof value === "string") draft.fields[key] = value;
    else if (typeof value === "boolean") draft.fields[key] = value ? "yes" : "no";
    else if (Array.isArray(value)) draft.items[key] = value.map((item) => ({ ...item }));
    else if (key === "period") {
      for (const [name, text] of Object.entries(value))
        if (text !== undefined)
          draft.fields[name] = typeof text === "boolean" ? (text ? "yes" : "no") : String(text);
    }
  }
  const legacyItem = (key: string, text: string, attribution?: ProfileItem["attribution"]) => ({
    id: `${fact.id}/legacy/${key}`,
    text,
    ...(attribution ? { attribution } : {}),
  });
  if (content.type === "employment" && content.description) {
    draft.items.responsibilities = [
      ...(draft.items.responsibilities ?? []),
      legacyItem("description", content.description),
    ];
    delete draft.fields.description;
  }
  if (content.type === "project") {
    if (content.contribution)
      draft.items.descriptions = [
        ...(draft.items.descriptions ?? []),
        legacyItem("contribution", content.contribution, "personal"),
      ];
    if (content.teamOutcome)
      draft.items.achievements = [
        ...(draft.items.achievements ?? []),
        legacyItem("teamOutcome", content.teamOutcome, "team"),
      ];
    delete draft.fields.contribution;
    delete draft.fields.teamOutcome;
  }
  return draft;
}
export function validateProfileDraft(input: unknown): ProfileDraft {
  const draft = ProfileDraftSchema.parse(input);
  const fields = new Set(
    profileFields[draft.type].filter((field) => field.kind !== "items").map((field) => field.key),
  );
  if (draft.type === "personal") fields.add("field");
  const items = new Set(
    profileFields[draft.type].filter((field) => field.kind === "items").map((field) => field.key),
  );
  if (
    Object.keys(draft.fields).some((key) => !fields.has(key)) ||
    Object.keys(draft.items).some((key) => !items.has(key))
  )
    throw new Error("资料草稿包含未知字段");
  if (draft.type === "personal" && !personalNames.some((field) => field === draft.fields.field))
    throw new Error("基本信息类型无效");
  if (
    draft.replaces &&
    (draft.type !== "skill" ||
      draft.replaces.some((ref) => ref.id === draft.id) ||
      new Set(draft.replaces.map((ref) => ref.id)).size !== draft.replaces.length)
  )
    throw new Error("技能草稿的原记录无效");
  return draft;
}
export function meaningfulDraft(draft: ProfileDraft): boolean {
  return (
    Object.entries(draft.fields).some(
      ([key, value]) => !["field", "level"].includes(key) && value.trim(),
    ) || Object.values(draft.items).some((items) => items.some((item) => item.text.trim()))
  );
}
export function cleanDraft(draft: ProfileDraft): ProfileDraft {
  return {
    ...draft,
    items: Object.fromEntries(
      Object.entries(draft.items).map(([key, items]) => [
        key,
        items.filter((item) => item.text.trim()),
      ]),
    ),
  };
}
export function contentFromDraft(draft: ProfileDraft): ModernProfileContent {
  const fields: Record<string, unknown> = {};
  const dates: Record<string, unknown> = {};
  if (draft.type === "personal") fields.field = draft.fields.field;
  for (const field of profileFields[draft.type]) {
    if (field.kind === "items") {
      const items = draft.items[field.key]?.filter((item) => item.text.trim());
      if (items?.length)
        fields[field.key] = items.map((item) => ({ ...item, text: item.text.trim() }));
      continue;
    }
    const raw = draft.fields[field.key]?.trim();
    if (!raw) continue;
    const value =
      field.kind === "month"
        ? raw.replaceAll(".", "-")
        : field.kind === "boolean"
          ? raw === "yes"
            ? true
            : raw === "no"
              ? false
              : raw
          : raw;
    if (["start", "end", "current"].includes(field.key)) dates[field.key] = value;
    else fields[field.key] = value;
  }
  if (Object.keys(dates).length) fields.period = dates;
  const result = ModernProfileContentSchema.safeParse({
    type: draft.type,
    formatVersion: 2,
    ...fields,
  });
  if (!result.success) {
    const issue = result.error.issues[0]!;
    const key = String(issue.path.at(-1));
    const label = profileFields[draft.type].find((field) => field.key === key)?.label ?? "内容";
    throw new Error(
      ["start", "end", "awardedAt"].includes(key)
        ? `${label}：${issue.message}`
        : `请填写有效的${label}`,
    );
  }
  return result.data;
}
export function profileDraftTitle(draft: ProfileDraft): string {
  if (draft.type === "personal")
    return personalNamesLabels[personalNames.find((name) => name === draft.fields.field) ?? "name"];
  return draft.fields.employer || draft.fields.name || `未命名${profileTypeLabels[draft.type]}`;
}
export function displayField(field: ProfileField, value: string | undefined): string {
  if (!value) return "________";
  if (field.kind === "boolean") return value === "yes" ? "✓ 是" : "否";
  if (field.kind === "level")
    return skillLevelLabels[skillLevels.find((level) => level === value) ?? "aware"];
  return field.kind === "month" ? value.replaceAll("-", ".") : value;
}
export function periodText(draft: ProfileDraft): string {
  const start = draft.fields.start?.replaceAll("-", ".");
  const end = draft.fields.current === "yes" ? "至今" : draft.fields.end?.replaceAll("-", ".");
  return start || end ? `${start || "未填写"} ～ ${end || "未填写"}` : "时间待填写";
}
export function describeModernContent(content: ModernProfileContent): string {
  const draft = draftFromFact({
    id: "description",
    revision: 1,
    kind: "confirmed-fact",
    status: "active",
    content,
    sources: [],
  });
  const lines = draft.type === "personal" ? [`信息类型：${profileDraftTitle(draft)}`] : [];
  for (const field of profileFields[draft.type]) {
    if (field.kind === "items") {
      const items = draft.items[field.key];
      if (items?.length)
        lines.push(
          `${field.label}：`,
          ...items.map(
            (item, i) =>
              `${i + 1}. ${item.attribution === "personal" ? "[本人贡献] " : item.attribution === "team" ? "[团队成果] " : ""}${item.text.replaceAll("\n", "\n  ")}`,
          ),
        );
    } else if (draft.fields[field.key])
      lines.push(
        `${field.label}：${displayField(field, draft.fields[field.key]).replaceAll("\n", "\n  ")}`,
      );
  }
  return lines.join("\n");
}
export function modernContentFromText(
  original: ModernProfileContent,
  text: string,
): ModernProfileContent {
  const draft = emptyProfileDraft(original.type);
  const old = draftFromFact({
    id: "review",
    revision: 1,
    kind: "confirmed-fact",
    status: "active",
    content: original,
    sources: [],
  });
  if (original.type === "personal") draft.fields.field = original.field;
  let current: ProfileField | undefined;
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    if (draft.type === "personal" && line.startsWith("信息类型：")) {
      const name = personalNames.find((name) => personalNamesLabels[name] === line.slice(5));
      if (!name) throw new Error("基本信息类型无效");
      draft.fields.field = name;
      continue;
    }
    const field = profileFields[draft.type].find((field) => line.startsWith(`${field.label}：`));
    if (field) {
      if (seen.has(field.key)) throw new Error("字段重复");
      seen.add(field.key);
      current = field;
      const value = line.slice(field.label.length + 1);
      if (field.kind === "items") draft.items[field.key] = [];
      else
        draft.fields[field.key] =
          field.kind === "boolean"
            ? value === "✓ 是" || value === "是"
              ? "yes"
              : value === "否"
                ? "no"
                : value
            : field.kind === "level"
              ? (skillLevels.find((level) => skillLevelLabels[level] === value) ?? value)
              : value;
    } else if (current?.kind === "items") {
      const match = /^(\d+)\. (?:\[(本人贡献|团队成果)\] )?(.*)$/.exec(line);
      const items = draft.items[current.key]!;
      if (match)
        items.push({
          id: old.items[current.key]?.[items.length]?.id ?? randomUUID(),
          text: match[3]!,
          ...(match[2] ? { attribution: match[2] === "本人贡献" ? "personal" : "team" } : {}),
        });
      else if (line.startsWith("  ") && items.length)
        items[items.length - 1]!.text += `\n${line.slice(2)}`;
      else if (line.trim()) throw new Error("请保留条目编号");
    } else if (current)
      draft.fields[current.key] += `\n${line.startsWith("  ") ? line.slice(2) : line}`;
    else if (line.trim()) throw new Error("请保留字段名称");
  }
  // Existing ungraded skills are valid during review as well.
  draft.target = { id: "review", revision: 1 };
  return contentFromDraft(draft);
}
export function isModern(content: ProfileContent): content is ModernProfileContent {
  return "formatVersion" in content && content.formatVersion === 2;
}
