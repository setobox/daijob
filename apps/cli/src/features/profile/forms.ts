import { ProfileContentSchema, type ProfileContent } from "./contracts.ts";

export const personalFields = ["name", "email", "phone", "location", "summary"] as const;
export const personalFieldLabels: Record<(typeof personalFields)[number], string> = {
  name: "姓名",
  email: "邮箱",
  phone: "电话",
  location: "所在地",
  summary: "个人简介",
};
export const labels: Record<string, string> = {
  personal: "基本信息",
  employment: "任职",
  project: "项目",
  skill: "技能自评",
  field: "信息类型",
  value: "内容",
  employer: "公司",
  role: "担任角色",
  description: "任职描述（可留空）",
  name: "名称",
  contribution: "本人贡献",
  teamOutcome: "团队成果（可留空）",
  selfAssessment: "自评（不代表项目实践）",
  email: "邮箱",
  phone: "电话",
  location: "所在地",
  summary: "个人简介",
};
export const formFields: Record<ProfileContent["type"], readonly string[]> = {
  personal: ["field", "value"],
  employment: ["employer", "role", "description"],
  project: ["name", "role", "contribution", "teamOutcome"],
  skill: ["name", "selfAssessment"],
};
export function contentFromFields(
  type: ProfileContent["type"],
  values: Record<string, string>,
): ProfileContent {
  const fields = Object.fromEntries(
    formFields[type].flatMap((key) => {
      const value = values[key]?.trim();
      return value ? [[key, value]] : [];
    }),
  );
  const result = ProfileContentSchema.safeParse({ type, ...fields });
  if (!result.success) {
    throw new Error(
      `请填写有效的${result.error.issues.map((issue) => labels[String(issue.path[0])] ?? "内容").join("、")}`,
    );
  }
  return result.data;
}
export function describeContent(content: ProfileContent): string {
  return Object.entries(content)
    .filter(([key]) => key !== "type")
    .map(
      ([key, value]) =>
        `${labels[key] ?? key}：${key === "field" ? (labels[value ?? ""] ?? value) : value}`,
    )
    .join("\n");
}
export function factTitle(content: ProfileContent): string {
  switch (content.type) {
    case "personal":
      return `${labels[content.field]}：${content.value}`;
    case "employment":
      return `${content.employer} · ${content.role}`;
    case "project":
      return content.name;
    case "skill":
      return `${content.name}（自评）`;
  }
}
