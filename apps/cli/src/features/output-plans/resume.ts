import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  IdSchema,
  TextSchema,
  type InputSnapshot,
  type Workspace,
} from "../../domain/revisions.ts";
import { ConfirmedFactSchema, type ConfirmedFact } from "../profile/contracts.ts";
import { factTitle } from "../profile/forms.ts";
import { type ProfileItem, skillLevelLabels } from "../profile/modern.ts";
import { OutputPlanSchema } from "./contracts.ts";
import { ApplicationSchema, ConfirmationSchema } from "./application-contracts.ts";

export const MaterialSchema = z.strictObject({
  entryId: IdSchema,
  part: IdSchema,
  fact: ConfirmedFactSchema,
});
export const ResumeSchema = z
  .strictObject({
    id: IdSchema,
    revision: z.int().positive(),
    title: TextSchema,
    plan: OutputPlanSchema,
    materials: z.array(MaterialSchema),
    application: ApplicationSchema.nullable().default(null),
    confirmation: ConfirmationSchema.nullable().default(null),
    undo: z
      .strictObject({
        appliedRevision: z.int().positive(),
        title: TextSchema,
        plan: OutputPlanSchema,
        materials: z.array(MaterialSchema),
      })
      .nullable()
      .default(null),
  })
  .superRefine((value, ctx) => {
    if (
      value.confirmation &&
      (value.confirmation.panel.plan.id !== value.confirmation.id ||
        value.confirmation.panel.plan.target.label !== value.title)
    )
      ctx.addIssue({ code: "custom", message: "最终正文确认归属无效" });
    if (
      value.application &&
      (value.plan.workspace.kind !== "job" ||
        value.application.review.job.id !== value.plan.workspace.jobId ||
        value.application.panel.plan.id !== value.application.id)
    )
      ctx.addIssue({ code: "custom", message: "简历建议应用归属无效" });
    if (
      value.undo &&
      (value.undo.plan.id !== value.id ||
        JSON.stringify(value.undo.plan.workspace) !== JSON.stringify(value.plan.workspace))
    )
      ctx.addIssue({ code: "custom", message: "撤销快照不属于这份简历" });
    if (
      value.id !== value.plan.id ||
      value.plan.revision > value.revision ||
      value.materials.length !== value.plan.entries.length ||
      new Set(value.materials.map((m) => m.entryId)).size !== value.materials.length ||
      new Set(value.materials.map((m) => `${m.fact.id}/${m.part}`)).size !==
        value.materials.length ||
      value.materials.some((m) => {
        const entry = value.plan.entries.find((e) => e.id === m.entryId);
        return (
          !entry ||
          entry.facts.length !== 1 ||
          entry.facts[0]?.id !== m.fact.id ||
          entry.facts[0]?.revision !== m.fact.revision ||
          !materialOptions(m.fact).some((o) => o.part === m.part)
        );
      })
    )
      ctx.addIssue({ code: "custom", message: "简历选材与方案修订不一致" });
  });
export type Resume = z.infer<typeof ResumeSchema>;
export type Material = z.infer<typeof MaterialSchema>;
export type MaterialOption = { part: string; text: string; label: string };

/** Stable sub-item IDs let users choose individual facts instead of entire experiences. */
export function materialOptions(fact: ConfirmedFact): MaterialOption[] {
  const c = fact.content;
  const options: MaterialOption[] = [];
  const add = (part: string, text: string | undefined, label = part) => {
    if (text) options.push({ part, text, label });
  };
  switch (c.type) {
    case "personal":
      add("value", c.value, factTitle(c));
      break;
    case "skill":
      add(
        "selfAssessment",
        c.selfAssessment ?? ("level" in c && c.level ? skillLevelLabels[c.level] : "未填写程度"),
        "技能自评",
      );
      break;
    case "employment":
      add("description", c.description, "任职描述");
      break;
    case "project":
      add("contribution", c.contribution, "本人贡献");
      add("teamOutcome", c.teamOutcome, "团队成果");
      break;
    case "education":
      break;
    case "certificate":
      break;
  }
  if ("formatVersion" in c) {
    for (const key of [
      "responsibilities",
      "achievements",
      "descriptions",
      "experiences",
    ] as const) {
      if (key in c) {
        const items = itemGroups(fact).find((g) => g.key === key)?.items;
        for (const item of items ?? [])
          add(
            `${key}/${item.id}`,
            item.text,
            item.attribution === "team"
              ? "团队成果"
              : key === "responsibilities"
                ? "职责"
                : "事实条目",
          );
      }
    }
  }
  if (!options.length) add("record", factTitle(c), "经历记录");
  return options;
}
export function materialHeading(material: Material): string {
  const c = material.fact.content;
  const period =
    "period" in c && c.period
      ? [c.period.start, c.period.current ? "至今" : c.period.end].filter(Boolean).join(" — ")
      : "";
  const role = "role" in c && c.role ? c.role : "";
  const details =
    c.type === "education"
      ? [c.degree, c.major].filter(Boolean).join(" · ")
      : c.type === "certificate"
        ? (c.awardedAt ?? "")
        : "";
  return [factTitle(c), c.type === "project" ? role : "", period, details]
    .filter(Boolean)
    .join(" · ");
}
export function attribution(material: Material): string {
  const c = material.fact.content;
  if (c.type === "skill") return "自评";
  if (material.part === "teamOutcome") return "团队成果";
  if (material.part === "contribution") return "本人贡献";
  if ("formatVersion" in c) {
    for (const key of ["responsibilities", "achievements", "descriptions", "experiences"] as const)
      if (
        key in c &&
        itemGroups(material.fact)
          .find((g) => g.key === key)
          ?.items.some((i) => `${key}/${i.id}` === material.part && i.attribution === "team")
      )
        return "团队成果";
  }
  return "";
}
export function resumeInputs(
  workspace: Workspace,
  materials: Material[],
  jobRevision?: number,
): InputSnapshot {
  const inputs: InputSnapshot =
    workspace.kind === "job" ? [{ kind: "job", id: workspace.jobId, revision: jobRevision! }] : [];
  for (const m of materials) {
    inputs.push({ kind: "profile", id: m.fact.id, revision: m.fact.revision });
    inputs.push(...m.fact.sources.map((s) => ({ kind: "source" as const, ...s.source })));
  }
  const unique = new Map<string, InputSnapshot[number]>();
  for (const ref of inputs) {
    const key = `${ref.kind}/${ref.id}`;
    const previous = unique.get(key);
    if (previous && previous.revision !== ref.revision)
      throw new Error("同一来源存在不同修订，请重新选材");
    unique.set(key, ref);
  }
  return [...unique.values()];
}
export function newResume(title: string, workspace: Workspace, jobRevision?: number): Resume {
  const id = randomUUID();
  return ResumeSchema.parse({
    id,
    revision: 1,
    title,
    materials: [],
    plan: {
      id,
      revision: 1,
      kind: "output-plan",
      workspace,
      inputs: resumeInputs(workspace, [], jobRevision),
      entries: [],
      template: { id: "markdown-resume", revision: 1 },
      state: { status: "draft" },
    },
  });
}
export type ResumeEdit =
  | { kind: "add"; fact: ConfirmedFact; part: string }
  | { kind: "remove"; entryId: string }
  | { kind: "lock"; entryId: string }
  | { kind: "move"; entryId: string; direction: -1 | 1 }
  | { kind: "text"; entryId: string; text: string };
export function editResume(resume: Resume, edit: ResumeEdit): Resume {
  let entries = [...resume.plan.entries];
  let materials = [...resume.materials];
  if (edit.kind === "add") {
    const fact = ConfirmedFactSchema.parse(edit.fact);
    if (fact.status !== "active") throw new Error("只能选入有效的已确认事实");
    const option = materialOptions(fact).find((o) => o.part === edit.part);
    if (!option) throw new Error("事实条目不存在");
    if (materials.some((m) => m.fact.id === fact.id && m.part === edit.part))
      throw new Error("该事实条目已选入");
    const id = randomUUID();
    entries.push({
      id,
      text: option.text,
      facts: [{ id: fact.id, revision: fact.revision }],
      locked: false,
    });
    materials.push({ entryId: id, part: edit.part, fact });
  } else {
    const index = entries.findIndex((e) => e.id === edit.entryId);
    const entry = entries[index];
    if (!entry) throw new Error("简历条目不存在");
    if (edit.kind === "lock") entries[index] = { ...entry, locked: !entry.locked };
    else {
      if (entry.locked) throw new Error("条目已锁定，请先解锁");
      if (edit.kind === "text") entries[index] = { ...entry, text: TextSchema.parse(edit.text) };
      else if (edit.kind === "remove") {
        entries.splice(index, 1);
        materials = materials.filter((m) => m.entryId !== edit.entryId);
      } else {
        const target = index + edit.direction;
        if (target < 0 || target >= entries.length) return resume;
        if (entries[target]?.locked) throw new Error("相邻条目已锁定，不能改变其顺序");
        entries.splice(index, 1);
        entries.splice(target, 0, entry);
      }
    }
  }
  const revision = resume.revision + 1;
  return ResumeSchema.parse({
    ...resume,
    revision,
    materials,
    plan: {
      ...resume.plan,
      revision,
      entries,
      state: { status: "draft" },
      inputs: resumeInputs(
        resume.plan.workspace,
        materials,
        resume.plan.inputs.find((r) => r.kind === "job")?.revision,
      ),
    },
  });
}

function itemGroups(fact: ConfirmedFact): { key: string; items: ProfileItem[] }[] {
  const c = fact.content;
  if (!("formatVersion" in c)) return [];
  const groups: { key: string; items: ProfileItem[] }[] = [];
  if ("responsibilities" in c)
    groups.push({ key: "responsibilities", items: c.responsibilities ?? [] });
  if ("achievements" in c) groups.push({ key: "achievements", items: c.achievements ?? [] });
  if ("descriptions" in c) groups.push({ key: "descriptions", items: c.descriptions ?? [] });
  if ("experiences" in c) groups.push({ key: "experiences", items: c.experiences ?? [] });
  return groups;
}
