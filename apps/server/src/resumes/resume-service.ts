import {
  WebResumeSchema,
  factTitle,
  personalNamesLabels,
  type ConfirmedFact,
  type ProfileStore,
  type ResumeItem,
  type ResumeTailorPlan,
  type ResumeTailorStep,
  type WebJobView,
  type WebResume,
} from "@daijob/core";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import type { AgentSettingsStore } from "../ai/agent-store.ts";
import { generatePlainText } from "../ai/runner.ts";
import { planResumeSync } from "./sync.ts";

const ResumesFileSchema = z.array(WebResumeSchema);

function formatPeriod(period?: {
  start?: string | undefined;
  end?: string | undefined;
  current?: boolean | undefined;
}): string {
  if (!period) return "";
  const left = period.start ?? "";
  const right = period.current ? "至今" : (period.end ?? "");
  if (left && right) return `${left} – ${right}`;
  return left || right;
}

function itemTexts(list?: readonly { text: string }[]): string[] {
  return (list ?? []).map((item) => item.text.trim()).filter(Boolean);
}

export function factToResumeItem(fact: ConfirmedFact): ResumeItem {
  const c = fact.content;
  if (c.type === "personal") {
    const labels: Readonly<Record<string, string>> = personalNamesLabels;
    const label = labels[c.field] ?? c.field;
    return {
      id: randomUUID(),
      factId: fact.id,
      type: "personal",
      field: c.field,
      heading: label,
      subheading: "",
      period: "",
      text: c.value,
      originalText: c.value,
      selected: true,
      locked: false,
    };
  }
  if (c.type === "skill") {
    const text = "formatVersion" in c ? (c.selfAssessment ?? c.level ?? c.name) : c.selfAssessment;
    return {
      id: randomUUID(),
      factId: fact.id,
      type: "skill",
      heading: c.name,
      subheading: "",
      period: "",
      text,
      originalText: text,
      selected: true,
      locked: false,
    };
  }
  if (c.type === "employment") {
    const lines =
      "formatVersion" in c
        ? [...itemTexts(c.responsibilities), ...itemTexts(c.achievements)]
        : [c.description ?? ""].filter(Boolean);
    const role = c.role ?? "";
    const text = lines.join("\n") || role || c.employer;
    const period = "formatVersion" in c ? formatPeriod(c.period) : "";
    return {
      id: randomUUID(),
      factId: fact.id,
      type: "employment",
      heading: c.employer,
      subheading: role,
      period,
      text,
      originalText: text,
      selected: true,
      locked: false,
    };
  }
  if (c.type === "project") {
    const lines =
      "formatVersion" in c
        ? [...itemTexts(c.descriptions), ...itemTexts(c.achievements)]
        : [c.contribution, c.teamOutcome ? `团队成果：${c.teamOutcome}` : ""].filter(Boolean);
    const text = lines.join("\n") || c.name;
    const period = "formatVersion" in c ? formatPeriod(c.period) : "";
    return {
      id: randomUUID(),
      factId: fact.id,
      type: "project",
      heading: c.name,
      subheading: c.role ?? "",
      period,
      text,
      originalText: text,
      selected: true,
      locked: false,
    };
  }
  if (c.type === "education") {
    const period = formatPeriod(c.period);
    const sub = [c.degree, c.major].filter(Boolean).join(" · ");
    const text = itemTexts(c.experiences).join("\n") || sub || c.name;
    return {
      id: randomUUID(),
      factId: fact.id,
      type: "education",
      heading: c.name,
      subheading: sub,
      period,
      text,
      originalText: text,
      selected: true,
      locked: false,
    };
  }
  const certText = c.awardedAt ? `取得时间：${c.awardedAt}` : c.name;
  return {
    id: randomUUID(),
    factId: fact.id,
    type: "certificate",
    heading: factTitle(c),
    subheading: "",
    period: c.awardedAt ?? "",
    text: certText,
    originalText: certText,
    selected: true,
    locked: false,
  };
}

export class ResumeWorkspaceStore {
  private readonly filePath: string;

  constructor(private readonly dataDir: string) {
    this.filePath = resolve(dataDir, "resumes-web.json");
  }

  list(): WebResume[] {
    if (!existsSync(this.filePath)) return [];
    try {
      const parsed = ResumesFileSchema.safeParse(JSON.parse(readFileSync(this.filePath, "utf8")));
      return parsed.success
        ? [...parsed.data].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        : [];
    } catch {
      return [];
    }
  }

  get(id: string): WebResume | undefined {
    return this.list().find((item) => item.id === id);
  }

  private writeAll(list: WebResume[]) {
    mkdirSync(this.dataDir, { recursive: true });
    const temp = `${this.filePath}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(temp, JSON.stringify(list, null, 2));
    renameSync(temp, this.filePath);
  }

  syncFromFacts(profileStore: ProfileStore, selection?: { token: string; ids: string[] }) {
    const all = this.list();
    const facts = profileStore
      .listFacts()
      .filter((fact) => fact.status === "active")
      .map(factToResumeItem);
    const { preview, proposed } = planResumeSync(all, facts);
    if (!selection) return { preview };
    const ids = new Set(selection.ids);
    if (selection.token !== preview.token || [...ids].some((id) => !proposed.has(id))) return null;
    const updatedAt = new Date().toISOString();
    const updated = all.map((resume) => {
      const next = proposed.get(resume.id);
      return next && ids.has(resume.id) ? { ...next, updatedAt } : resume;
    });
    this.writeAll(updated);
    return { count: ids.size };
  }

  create(
    profileStore: ProfileStore,
    input: { title: string; jobId: string | null; jobName?: string },
  ): WebResume {
    const facts = profileStore.listFacts().filter((fact) => fact.status === "active");
    const items = facts
      .map(factToResumeItem)
      .map((item) =>
        input.jobId && item.type === "project" ? { ...item, selected: false } : item,
      );
    const resume: WebResume = {
      id: randomUUID(),
      title: input.title.trim(),
      jobId: input.jobId,
      ...(input.jobName && { jobName: input.jobName }),
      templateId: "modern-cn",
      density: "standard",
      items,
      pendingPlan: null,
      lastCheckpoint: null,
      updatedAt: new Date().toISOString(),
    };
    const all = this.list();
    this.writeAll([resume, ...all]);
    return resume;
  }

  save(resume: WebResume): WebResume {
    const updated: WebResume = {
      ...resume,
      updatedAt: new Date().toISOString(),
    };
    const all = this.list();
    const index = all.findIndex((item) => item.id === resume.id);
    if (index === -1) all.unshift(updated);
    else all[index] = updated;
    this.writeAll(all);
    return updated;
  }

  remove(id: string): boolean {
    const all = this.list();
    const next = all.filter((item) => item.id !== id);
    if (next.length === all.length) return false;
    this.writeAll(next);
    return true;
  }
}

const AiTailorOutputSchema = z.object({
  summary: z.string().min(1),
  steps: z.array(
    z.object({
      itemId: z.string().min(1),
      action: z.enum(["rewrite", "promote", "include"]),
      after: z.string().min(1),
      reason: z.string().min(1),
    }),
  ),
});

export function applyTailorPlan(resume: WebResume, plan: ResumeTailorPlan): WebResume {
  const checkpoint = {
    id: plan.id,
    createdAt: new Date().toISOString(),
    summary: plan.summary,
    previousItems: resume.items.map((item) => ({ ...item })),
  };

  let nextItems = resume.items.map((item) => ({ ...item }));
  for (const step of plan.steps) {
    const idx = nextItems.findIndex((item) => item.id === step.itemId);
    const target = nextItems[idx];
    if (!target || target.locked) continue;

    if (step.action === "rewrite") {
      nextItems[idx] = {
        ...target,
        selected: true,
        text: step.after,
        diffReason: step.reason,
      };
    } else if (step.action === "include") {
      nextItems[idx] = { ...target, selected: true, diffReason: step.reason };
    } else if (step.action === "promote") {
      const promoted = { ...target, selected: true, diffReason: step.reason };
      const firstSameType = nextItems.findIndex((item) => item.type === target.type);
      nextItems.splice(idx, 1);
      nextItems.splice(firstSameType === -1 ? 0 : firstSameType, 0, promoted);
    }
  }

  return {
    ...resume,
    items: nextItems,
    pendingPlan: null,
    lastCheckpoint: checkpoint,
  };
}

export async function buildTailorPlan(params: {
  resume: WebResume;
  job?: WebJobView | null;
  agentStore: AgentSettingsStore;
  signal: AbortSignal;
}): Promise<ResumeTailorPlan> {
  const editable = params.resume.items.filter(
    (item) =>
      !item.locked &&
      (item.type === "project" || item.type === "employment" || item.type === "skill"),
  );

  const view = params.agentStore.getView();
  if (view.connected && editable.length > 0) {
    try {
      const prompt = JSON.stringify({
        job: params.job
          ? {
              name: params.job.name,
              requirements: params.job.requirements.map((r) => r.text),
            }
          : null,
        items: editable.map((item) => ({
          itemId: item.id,
          type: item.type,
          selected: item.selected,
          heading: item.heading,
          text: item.text,
        })),
      });

      const raw = await generatePlainText({
        agentStore: params.agentStore,
        system:
          "按岗位要求从已有材料选出有直接依据的项目。优先用 include 加入匹配且未选的项目，用 promote 前置重点，有必要时再用 rewrite 调整原句。保留已有选择，说明每个项目对应的要求。无依据时跳过，禁止虚构。最多 4 条。include 与 promote 的 after 使用原文。只输出纯 JSON 对象：{ summary, steps: [{ itemId, action(rewrite|promote|include), after, reason }] }。",
        prompt,
        signal: params.signal,
      });
      const match = /\{[\s\S]*\}/.exec(raw);
      if (match) {
        const parsed = AiTailorOutputSchema.safeParse(JSON.parse(match[0]));
        if (parsed.success && parsed.data.steps.length > 0) {
          const steps: ResumeTailorStep[] = parsed.data.steps
            .map((step) => {
              const target = editable.find((item) => item.id === step.itemId);
              if (!target) return null;
              return {
                itemId: target.id,
                heading: target.heading,
                action: step.action,
                before: target.text,
                after: step.after.trim(),
                reason: step.reason.trim(),
              };
            })
            .filter((item): item is ResumeTailorStep => item !== null);

          if (steps.length > 0) {
            return {
              id: randomUUID(),
              summary: parsed.data.summary,
              steps,
            };
          }
        }
      }
    } catch {
      // 模型失败时降级到本地确定性排序建议
    }
  }

  // 本地确定性相关度排序建议（无模型或离线可用）
  const keywords = (params.job?.requirements ?? [])
    .flatMap((req) => req.text.toLowerCase().split(/[\s,，、；;()（）/]+/))
    .filter((word) => word.length >= 2);

  const scored = editable
    .filter((item) => item.type === "project")
    .map((item) => {
      const hay = `${item.heading} ${item.text}`.toLowerCase();
      const score = keywords.reduce((acc, kw) => (hay.includes(kw) ? acc + 1 : acc), 0);
      return { item, score };
    })
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  const steps: ResumeTailorStep[] =
    top && (top.score > 0 || !params.job)
      ? [
          {
            itemId: top.item.id,
            heading: top.item.heading,
            action: "promote",
            before: top.item.text,
            after: top.item.text,
            reason:
              params.job && top.score > 0
                ? `该项目与「${params.job.name}」要求中的关键词匹配度最高，建议置于项目经历首位。`
                : "建议将该核心项目置于项目经历首位，提升首屏重点。",
          },
        ]
      : [];

  return {
    id: randomUUID(),
    summary: steps[0]
      ? `拟将「${steps[0].heading}」置顶至项目经历首位（保留原事实，不改写未验证内容）`
      : "当前未发现可自动调整的未锁定条目，你可以直接在左侧微调内容。",
    steps,
  };
}
