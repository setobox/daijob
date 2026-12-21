import {
  JobStatusSchema,
  WebJobRequirementSchema,
  describeContent,
  factTitle,
  requirementTerms,
  type Job,
  type JobEvidenceHit,
  type JobEvidenceReport,
  type JobEvidenceRow,
  type JobRequirementCategory,
  type ProfileStore,
  type WebJobRequirement,
  type WebJobView,
} from "@daijob/core";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import type { AgentSettingsStore } from "../ai/agent-store.ts";
import { generatePlainText } from "../ai/runner.ts";

const MetaEntrySchema = z.object({
  company: z.string().default(""),
  status: JobStatusSchema.default("draft"),
  notes: z.string().default(""),
  archived: z.boolean().default(false),
  updatedAt: z.string().default(() => new Date().toISOString()),
  requirements: z.array(WebJobRequirementSchema).default([]),
});
type MetaEntry = z.infer<typeof MetaEntrySchema>;

const MetaFileSchema = z.record(z.string(), MetaEntrySchema);

export class JobMetaStore {
  private readonly filePath: string;

  constructor(private readonly dataDir: string) {
    this.filePath = resolve(dataDir, "job-meta.json");
  }

  private readAll(): Record<string, MetaEntry> {
    if (!existsSync(this.filePath)) return {};
    try {
      const parsed = MetaFileSchema.safeParse(JSON.parse(readFileSync(this.filePath, "utf8")));
      return parsed.success ? parsed.data : {};
    } catch {
      return {};
    }
  }

  private writeAll(data: Record<string, MetaEntry>) {
    mkdirSync(this.dataDir, { recursive: true });
    const temp = `${this.filePath}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(temp, JSON.stringify(data, null, 2));
    renameSync(temp, this.filePath);
  }

  get(jobId: string): MetaEntry {
    return this.readAll()[jobId] ?? MetaEntrySchema.parse({});
  }

  patch(jobId: string, update: Partial<MetaEntry>): MetaEntry {
    const all = this.readAll();
    const prev = all[jobId] ?? MetaEntrySchema.parse({});
    const next: MetaEntry = {
      ...prev,
      ...update,
      updatedAt: new Date().toISOString(),
    };
    all[jobId] = next;
    this.writeAll(all);
    return next;
  }
}

export function toWebJobView(job: Job, meta: MetaEntry): WebJobView {
  const fallbackReqs: WebJobRequirement[] =
    meta.requirements.length > 0
      ? meta.requirements
      : (job.requirements?.items.map((item) => ({
          id: item.id,
          category: item.category,
          basis: item.basis,
          text: item.text,
          quote: item.citations[0]?.quote,
        })) ?? []);

  return {
    id: job.id,
    revision: job.revision,
    name: job.name,
    company: meta.company,
    status: meta.status,
    notes: meta.notes,
    jdText: job.jd?.text ?? "",
    requirements: fallbackReqs,
    updatedAt: meta.updatedAt,
  };
}

function classifyLine(
  line: string,
  currentSection: JobRequirementCategory,
): JobRequirementCategory {
  if (/加分|优先|bonus|preferred|plus/i.test(line)) return "preferred";
  if (/学历|本科|硕士|年限|年以上|到岗|base|地点|英语|硬性/i.test(line)) return "constraint";
  if (
    /负责|参与|设计|推进|主导|维护|搭建|协作/i.test(line) &&
    currentSection === "responsibility"
  ) {
    return "responsibility";
  }
  return currentSection;
}

/**
 * 本地确定性 JD 拆解（无模型时也能即时拆解出清晰要求清单）。
 */
export function parseJdLocally(jdText: string): WebJobRequirement[] {
  const lines = jdText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let section: JobRequirementCategory = "required";
  const items: WebJobRequirement[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    if (/^(?:岗位职责|工作职责|工作内容|职位描述|你将负责)[：:]*$/i.test(rawLine)) {
      section = "responsibility";
      continue;
    }
    if (/^(?:任职要求|岗位要求|职位要求|基本要求|我们需要你)[：:]*$/i.test(rawLine)) {
      section = "required";
      continue;
    }
    if (/^(?:加分项|优先条件|优先考虑)[：:]*$/i.test(rawLine)) {
      section = "preferred";
      continue;
    }

    const cleaned = rawLine.replace(/^(?:[-*•·]|\d+[.、)）])\s*/, "").trim();
    if (cleaned.length < 4 || cleaned.length > 220) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);

    items.push({
      id: randomUUID(),
      category: classifyLine(cleaned, section),
      basis: "explicit",
      text: cleaned,
      quote: cleaned,
    });
    if (items.length >= 24) break;
  }

  return items;
}

const AiReqOutputSchema = z.array(
  z.object({
    category: z.enum(["required", "preferred", "responsibility", "constraint"]),
    basis: z.enum(["explicit", "inferred"]).default("explicit"),
    text: z.string().min(1),
    quote: z.string().optional(),
  }),
);

export async function parseJdRequirements(params: {
  jdText: string;
  agentStore: AgentSettingsStore;
  signal: AbortSignal;
}): Promise<{ items: WebJobRequirement[]; usedAi: boolean }> {
  const view = params.agentStore.getView();
  if (view.connected) {
    try {
      const raw = await generatePlainText({
        agentStore: params.agentStore,
        system:
          "请从岗位 JD 拆解出结构化要求数组，只输出纯 JSON 数组，不要 Markdown 代码块。每项包含 category(required|preferred|responsibility|constraint)、basis(explicit|inferred)、text、quote。",
        prompt: params.jdText.slice(0, 6000),
        signal: params.signal,
      });
      const jsonMatch = /\[[\s\S]*\]/.exec(raw);
      if (jsonMatch) {
        const parsed = AiReqOutputSchema.safeParse(JSON.parse(jsonMatch[0]));
        if (parsed.success && parsed.data.length > 0) {
          return {
            usedAi: true,
            items: parsed.data.slice(0, 24).map((item) => ({
              id: randomUUID(),
              category: item.category,
              basis: item.basis,
              text: item.text.trim(),
              ...(item.quote && { quote: item.quote.trim() }),
            })),
          };
        }
      }
    } catch {
      // 模型不可用时改用本地规则
    }
  }
  return { usedAi: false, items: parseJdLocally(params.jdText) };
}

/**
 * 基于本地已确认事实库（SQLite FTS5 + 中文 + 技术别名）即时生成「要求 × 我的证据」对照。
 * 仅有技能自评时不能判为项目实证。
 */
export function computeJobEvidence(
  store: ProfileStore,
  jobId: string,
  requirements: WebJobRequirement[],
): JobEvidenceReport {
  const rows: JobEvidenceRow[] = [];
  let supported = 0;
  let selfRated = 0;
  let gap = 0;

  for (const req of requirements) {
    const terms = requirementTerms(req.text);
    const hitsMap = new Map<string, JobEvidenceHit>();

    for (const term of terms.slice(0, 6)) {
      const page = store.searchFacts({ query: term, limit: 5 });
      for (const fact of page.items) {
        if (hitsMap.has(fact.id)) continue;
        hitsMap.set(fact.id, {
          factId: fact.id,
          title: factTitle(fact.content),
          type: fact.content.type,
          summary: describeContent(fact.content).slice(0, 140),
          reason: `命中关键词「${term}」`,
        });
      }
    }

    const hits = Array.from(hitsMap.values()).slice(0, 4);
    const hasPractice = hits.some(
      (hit) =>
        hit.type === "project" ||
        hit.type === "employment" ||
        hit.type === "education" ||
        hit.type === "certificate",
    );
    const hasSkillOnly = !hasPractice && hits.some((hit) => hit.type === "skill");

    const level: JobEvidenceRow["level"] = hasPractice
      ? "supported"
      : hasSkillOnly
        ? "self-rated"
        : "gap";

    if (level === "supported") supported++;
    else if (level === "self-rated") selfRated++;
    else gap++;

    rows.push({ requirement: req, level, hits });
  }

  return {
    jobId,
    summary: { supported, selfRated, gap },
    rows,
  };
}
