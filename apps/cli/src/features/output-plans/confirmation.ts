import { randomUUID } from "node:crypto";
import { inputsAreCurrent, type InputSnapshot } from "../../domain/revisions.ts";
import { createInteraction, confirmInteraction } from "../interaction/plan.ts";
import { ResumeSchema, type Resume } from "./resume.ts";
import { ConfirmationSchema, type Confirmation } from "./application-contracts.ts";
export { renderMarkdown as finalResumeText } from "./markdown.ts";
import { renderMarkdown as finalResumeText } from "./markdown.ts";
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
