import { randomUUID } from "node:crypto";
import { inputsAreCurrent, type InputSnapshot } from "../../domain/revisions.ts";
import {
  createInteraction,
  confirmInteraction,
  type Interaction,
  type Question,
} from "../interaction/plan.ts";
import {
  suggestionGap,
  suggestionLabels,
  type Suggestion,
  type SuggestionReview,
} from "../jobs/suggestions.ts";
import {
  ResumeSchema,
  editResume,
  materialOptions,
  materialHeading,
  type Resume,
} from "./resume.ts";
import { ApplicationSchema, type Application } from "./application-contracts.ts";

type Operation =
  | { kind: "order"; ids: string[] }
  | { kind: "replace"; remove: string; factId: string; part: string }
  | { kind: "text"; id: string; text: string }
  | { kind: "add"; factId: string; part: string; text: string };
export function suggestionOperation(
  resume: Resume,
  review: SuggestionReview,
  item: Suggestion,
  text: string,
  panel?: Interaction,
): Operation {
  const gap = suggestionGap({ ...item, after: text }, review.facts, review.requirements);
  if (gap) throw new Error(`依据不足：${gap}`);
  const selected = (id: string) =>
    resume.plan.entries.filter((e) => e.facts.some((f) => f.id === id));
  if (item.kind === "order") {
    const ids = item.facts.flatMap((f) => selected(f.id).map((e) => e.id));
    if (item.facts.some((f) => !selected(f.id).length))
      throw new Error("排序的经历未选入，请先手动选材");
    return { kind: "order", ids };
  }
  const factId = item.facts[0]!.id;
  const entries = selected(factId);
  const choice = (key: string) => {
    const answer = panel?.progress[`${key}/${item.id}`]?.answer;
    return answer?.kind === "choice" ? answer.ids[0] : undefined;
  };
  const target = entries.length === 1 ? entries[0] : entries.find((e) => e.id === choice("entry"));
  if (item.kind === "replace") {
    const alternative = review.facts.find((f) => f.id === item.facts[1]!.id)!;
    const options = materialOptions(alternative);
    const option =
      options.length === 1 ? options[0] : options.find((o) => o.part === choice("part"));
    if (!target || !option) throw new Error("请在目标选择题中选定原表述和替代事实条目");
    if (resume.materials.some((m) => m.fact.id === alternative.id && m.part === option.part))
      throw new Error("替代事实条目已选入，不能重复替换");
    return {
      kind: "replace",
      remove: target.id,
      factId: alternative.id,
      part: option.part,
    };
  }
  if (entries.length > 1 && !target) throw new Error("请在目标选择题中选定具体表述");
  if (target) return { kind: "text", id: target.id, text };
  if (item.kind !== "skill") throw new Error("表达建议的事实尚未选入简历");
  const fact = review.facts.find((f) => f.id === factId)!;
  return { kind: "add", factId, part: materialOptions(fact)[0]!.part, text };
}
export function operationPreview(
  resume: Resume,
  review: SuggestionReview,
  item: Suggestion,
  panel?: Interaction,
): string {
  try {
    const op = suggestionOperation(resume, review, item, item.after, panel);
    const heading = (id: string) =>
      materialHeading(resume.materials.find((m) => m.entryId === id)!);
    if (op.kind === "order") return `按以下顺序置于前面：${op.ids.map(heading).join(" → ")}`;
    if (op.kind === "replace")
      return `移除 ${heading(op.remove)}；选入 ${materialOptions(review.facts.find((f) => f.id === op.factId)!).find((o) => o.part === op.part)!.text}，保留其时间与归属`;
    if (op.kind === "text") return `${heading(op.id)}\n最终表述：${op.text}`;
    return `添加技能自评：${op.text}`;
  } catch (e) {
    return `需处理：${e instanceof Error ? e.message : "不能应用"}`;
  }
}
export function applicationPanel(
  resume: Resume,
  review: SuggestionReview,
  id: string,
): Interaction {
  const selected = review.submission?.selected ?? [];
  if (review.submission?.status !== "prepared" || !selected.length)
    throw new Error("请先在岗位建议汇总保存待提交建议");
  return createInteraction({
    id,
    revision: 1,
    target: {
      kind: "resume",
      label: resume.title,
      scope:
        "只更新这份简历的选材、顺序和表述；不更新个人资料。锁定及冲突在提交前复核。排序按事实引用顺序置前；替换使用替代事实原文，候选文字是操作说明。",
    },
    questions: selected.flatMap((s): Question[] => {
      const item = review.items.find((i) => i.id === s.id)!;
      const targets: Question[] = [];
      const entries = resume.plan.entries.filter((e) =>
        e.facts.some((f) => f.id === item.facts[0]?.id),
      );
      const inputs = [
        ...review.inputs,
        { kind: "output-plan" as const, id: resume.id, revision: resume.plan.revision },
      ];
      if (item.kind !== "order" && entries.length > 1)
        targets.push({
          id: `entry/${item.id}`,
          kind: "single",
          title: "选择要修改的具体表述",
          description: "同一经历有多条表述，请明确目标；排除后不操作此目标。",
          required: false,
          inputs,
          options: entries.map((e) => ({
            id: e.id,
            label: e.text,
            description: materialHeading(resume.materials.find((m) => m.entryId === e.id)!),
          })),
        });
      if (item.kind === "replace") {
        const fact = review.facts.find((f) => f.id === item.facts[1]!.id)!;
        const options = materialOptions(fact);
        if (options.length > 1)
          targets.push({
            id: `part/${item.id}`,
            kind: "single",
            title: "选择替代事实条目",
            description: "明确选入哪条事实表述；排除后不操作此目标。",
            required: false,
            inputs,
            options: options.map((o) => ({ id: o.part, label: o.text, description: o.label })),
          });
      }
      return [
        ...targets,
        {
          id: item.id,
          kind: "change",
          title: suggestionLabels[item.kind],
          description: operationPreview(resume, review, { ...item, after: s.text }),
          required: true,
          inputs: [
            ...review.inputs,
            { kind: "output-plan", id: resume.id, revision: resume.plan.revision },
          ],
          before: resume.plan.entries
            .filter((e) => e.facts.some((f) => item.facts.some((i) => i.id === f.id)))
            .map((e) => e.text)
            .join("\n"),
          after: s.text,
          reason: item.reason,
          source: {
            label: item.sources.map((s) => `${s.source.id} · 修订 ${s.source.revision}`).join("；"),
            quote: item.sources.map((s) => s.quote).join("\n"),
          },
        },
      ];
    }),
  });
}
export function prepareApplication(resume: Resume, review: SuggestionReview): Application {
  if (resume.plan.workspace.kind !== "job" || resume.plan.workspace.jobId !== review.job.id)
    throw new Error("建议与简历不属于同一岗位");
  const id = randomUUID();
  return ApplicationSchema.parse({
    id,
    basePlanRevision: resume.plan.revision,
    review,
    panel: applicationPanel(resume, review, id),
    appliedRevision: null,
  });
}
export function applySuggestions(
  resume: Resume,
  application: Application,
  current: InputSnapshot,
): Resume {
  if (application.appliedRevision) return resume;
  if (
    resume.plan.revision !== application.basePlanRevision ||
    !inputsAreCurrent(application.review.inputs, current) ||
    !inputsAreCurrent(resume.plan.inputs, current)
  )
    throw new Error("简历或建议依据已变化，请重新核对");
  if (application.panel.index !== application.panel.plan.questions.length)
    throw new Error("请先核对最终汇总");
  const expected = applicationPanel(resume, application.review, application.id).plan;
  if (JSON.stringify(expected) !== JSON.stringify(application.panel.plan))
    throw new Error("建议应用面板已变化");
  const checked = confirmInteraction(application.panel, 1, current);
  if (checked.status !== "completed") throw new Error(checked.error);
  const operations = application.panel.plan.questions.flatMap((q) => {
    if (q.kind !== "change") return [];
    const answer = application.panel.progress[q.id]?.answer;
    if (answer?.kind !== "change") throw new Error("建议尚未核对");
    if (answer.decision === "exclude") return [];
    const item = application.review.items.find((i) => i.id === q.id)!;
    return [suggestionOperation(resume, application.review, item, answer.text, application.panel)];
  });
  const touched = new Set<string>();
  const touch = (id: string) => {
    if (touched.has(id)) throw new Error("操作冲突：同一条目不能同时移除、置顶或改写");
    if (resume.plan.entries.some((e) => e.id === id && e.locked))
      throw new Error("操作冲突：条目已锁定");
    touched.add(id);
  };
  for (const op of operations) {
    if (op.kind === "order") op.ids.forEach(touch);
    else if (op.kind === "replace") touch(op.remove);
    else if (op.kind === "text") touch(op.id);
  }
  let next = resume;
  for (const op of operations) {
    if (op.kind === "text")
      next = editResume(next, { kind: "text", entryId: op.id, text: op.text });
    else if (op.kind === "add" || op.kind === "replace") {
      const oldIndex =
        op.kind === "replace"
          ? next.plan.entries.findIndex((e) => e.id === op.remove)
          : next.plan.entries.length;
      if (op.kind === "replace") next = editResume(next, { kind: "remove", entryId: op.remove });
      next = editResume(next, {
        kind: "add",
        fact: application.review.facts.find((f) => f.id === op.factId)!,
        part: op.part,
      });
      let added = next.plan.entries.at(-1)!;
      if (op.kind === "add")
        next = editResume(next, { kind: "text", entryId: added.id, text: op.text });
      added = next.plan.entries.at(-1)!;
      const entries = [...next.plan.entries];
      entries.splice(entries.length - 1, 1);
      entries.splice(oldIndex, 0, added);
      next = { ...next, plan: { ...next.plan, entries } };
    } else {
      const entries = [
        ...op.ids.map((id) => next.plan.entries.find((e) => e.id === id)!),
        ...next.plan.entries.filter((e) => !op.ids.includes(e.id)),
      ];
      next = { ...next, plan: { ...next.plan, entries } };
    }
  }
  if (resume.plan.entries.some((e, i) => e.locked && next.plan.entries[i]?.id !== e.id))
    throw new Error("操作冲突：不能改变锁定条目的位置");
  if (!operations.length)
    return ResumeSchema.parse({
      ...resume,
      revision: resume.revision + 1,
      application: { ...application, panel: checked, appliedRevision: resume.plan.revision },
    });
  const revision = resume.revision + 1;
  return ResumeSchema.parse({
    ...next,
    revision,
    plan: { ...next.plan, revision, state: { status: "draft" } },
    application: { ...application, panel: checked, appliedRevision: revision },
    undo: {
      appliedRevision: revision,
      title: resume.title,
      plan: resume.plan,
      materials: resume.materials,
    },
  });
}
