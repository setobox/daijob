import { materialHeading, attribution, ResumeSchema, type Resume } from "./resume.ts";
/** All final expressions and immutable factual metadata are reviewed together. */
export function renderMarkdown(input: Resume): string {
  const resume = ResumeSchema.parse(input);
  if (resume.plan.template.id !== "markdown-resume" || resume.plan.template.revision !== 1)
    throw new Error("模板版本不受支持");
  const sections: Record<Resume["materials"][number]["fact"]["content"]["type"], string> = {
    personal: "基本信息",
    employment: "工作经历",
    project: "项目经历",
    skill: "专业技能",
    education: "教育经历",
    certificate: "资格证书",
  };
  const escape = (text: string) =>
    text.replace(/\r\n?/g, "\n").replace(/([\\`*_[\]<>!#|])/g, "\\$1");
  const chunks = ["# 简历"];
  let previousType = "",
    previousFact = "";
  for (const entry of resume.plan.entries) {
    const material = resume.materials.find((m) => m.entryId === entry.id)!;
    const c = material.fact.content;
    if (previousType !== c.type) {
      chunks.push(`## ${sections[c.type]}`);
      previousType = c.type;
      previousFact = "";
    }
    if (c.type === "personal") {
      const labels: Record<string, string> = {
        name: "姓名",
        email: "邮箱",
        phone: "电话",
        location: "所在地",
        summary: "个人简介",
        targetRole: "求职意向",
      };
      chunks.push(`${labels[c.field]}：${escape(entry.text)}`);
    } else {
      if (previousFact !== material.fact.id)
        chunks.push(`### ${escape(materialHeading(material))}`);
      const prefix = attribution(material);
      const text =
        prefix && entry.text.startsWith(`${prefix}：`)
          ? entry.text
          : `${prefix ? `${prefix}：` : ""}${entry.text}`;
      chunks.push(`- ${escape(text).split("\n").join("\n  ")}`);
    }
    previousFact = material.fact.id;
  }
  return `${chunks.join("\n\n")}\n`;
}
