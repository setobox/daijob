import { randomUUID } from "node:crypto";
import { inputsAreCurrent, type InputSnapshot } from "../../domain/revisions.ts";
import { createInteraction, confirmInteraction } from "../interaction/plan.ts";
import { materialHeading, attribution, ResumeSchema, type Resume } from "./resume.ts";
import { ConfirmationSchema, type Confirmation } from "./application-contracts.ts";
/** All final expressions and immutable factual metadata are reviewed together. */
export function finalResumeText(resume: Resume): string {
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
export function confirmationPanel(resume: Resume, id: string) {
  return createInteraction({
    id,
    revision: 1,
    target: {
      kind: "resume",
      label: resume.title,
      scope:
        "统一确认这份简历的全部最终正文、选材、顺序、时间、归属及来源修订；只更新这份简历，不更新个人资料。后续修改需再次确认。",
    },
    questions: [
      {
        id: "final-body",
        kind: "change",
        title: "核对全部最终正文",
        description: `模板 ${resume.plan.template.id} · 版本 ${resume.plan.template.revision}。要修改文字请返回编排；此处确认完整正文。`,
        required: true,
        inputs: [
          ...resume.plan.inputs,
          { kind: "output-plan", id: resume.id, revision: resume.plan.revision },
        ],
        before: "",
        after: finalResumeText(resume),
        reason: "最终确认前复核全部简历内容",
        source: {
          label: "已选事实及其来源修订",
          quote: resume.materials
            .flatMap((m) =>
              m.fact.sources.map((s) => `${s.source.id} · ${s.source.revision} · ${s.quote}`),
            )
            .join("\n"),
        },
      },
    ],
  });
}
export function prepareConfirmation(resume: Resume): Confirmation {
  if (!resume.plan.entries.length) throw new Error("空方案不能确认，请先选材");
  if (resume.plan.template.id !== "markdown-resume" || resume.plan.template.revision !== 1)
    throw new Error("模板版本不受支持");
  const id = randomUUID();
  return ConfirmationSchema.parse({
    id,
    basePlanRevision: resume.plan.revision,
    panel: confirmationPanel(resume, id),
    confirmedRevision: null,
  });
}
export function confirmResume(resume: Resume, currentInputs: InputSnapshot): Resume {
  const c = resume.confirmation;
  if (
    !c ||
    c.basePlanRevision !== resume.plan.revision ||
    !inputsAreCurrent(resume.plan.inputs, currentInputs)
  )
    throw new Error("方案或来源已变更，请重新核对全部正文");
  if (JSON.stringify(c.panel.plan) !== JSON.stringify(confirmationPanel(resume, c.id).plan))
    throw new Error("最终确认内容已变化");
  if (c.panel.index !== c.panel.plan.questions.length) throw new Error("请先核对最终汇总");
  const answer = c.panel.progress["final-body"]?.answer;
  if (
    answer?.kind !== "change" ||
    answer.decision === "exclude" ||
    answer.text !== finalResumeText(resume)
  )
    throw new Error("请接受全部最终正文；改写请先返回编排");
  const panel = confirmInteraction(c.panel, 1, currentInputs);
  if (panel.status !== "completed") throw new Error(panel.error);
  const revision = resume.revision + 1;
  return ResumeSchema.parse({
    ...resume,
    revision,
    plan: { ...resume.plan, revision, state: { status: "confirmed" } },
    confirmation: { ...c, panel, confirmedRevision: revision },
  });
}
