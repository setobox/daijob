import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { z } from "zod";
import {
  SettingsService,
  Store,
  Entries,
  Resumes,
  DomainError,
  evaluationSchema,
  now,
  type RetrievedPassage,
  type EvaluationResult,
} from "@daijob/core";
import { Tasks } from "./tasks.js";
const probabilities = z
  .record(z.enum(["0", "1", "2", "3"]), z.number().min(0).max(1))
  .refine((p) => Math.abs(Object.values(p).reduce((a, b) => a + b, 0) - 1) < 0.025);
const scoreSchema = z.object({
  type: z.literal("score"),
  score: z.number().min(0).max(3),
  confidence: z.number().min(0).max(1),
  probabilities,
  legend: z.record(z.enum(["0", "1", "2", "3"]), z.string()),
});
const responseSchema = z.object({
  model: z.string().min(1),
  answers: z.record(z.string(), scoreSchema),
});
type Question = { type: "score"; instructions: string; criteria: string[] };
export class Jev {
  constructor(
    readonly settings: SettingsService,
    readonly fetcher: typeof fetch = fetch,
    readonly timeout = 15000,
  ) {}
  active() {
    return this.settings.public().jev.active;
  }
  async judge(state: unknown, questions: Record<string, Question>, signal: AbortSignal) {
    if (!this.active()) throw new DomainError("此功能未启用。", 404);
    const config = this.settings.get().jev;
    for (let attempt = 0; attempt < 3; attempt++) {
      signal.throwIfAborted();
      let response: Response;
      try {
        response = await this.fetcher("https://api.typesafe.ai/v1/systemone", {
          method: "POST",
          headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: config.modelId, state, questions }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeout)]),
        });
      } catch {
        signal.throwIfAborted();
        throw new DomainError("Jev 请求超时或网络不可用，请重试。", 502);
      }
      if ([429, 529].includes(response.status) && attempt < 2) {
        await setTimeout(400 * 2 ** attempt, undefined, { signal });
        continue;
      }
      if (!response.ok)
        throw new DomainError(
          response.status === 401
            ? "Jev 鉴权失败，请检查 TypeSafe 凭据。"
            : response.status === 429 || response.status === 529
              ? "Jev 服务繁忙，请稍后重试。"
              : "Jev 评估失败，请检查模型配置后重试。",
          502,
        );
      try {
        const result = responseSchema.parse(await response.json());
        if (Object.keys(questions).some((id) => !result.answers[id])) throw new Error("incomplete");
        return result;
      } catch {
        throw new DomainError("Jev 返回了不完整或无效的判断，未保存分数，请重试。", 502);
      }
    }
    throw new DomainError("Jev 请求未完成。", 502);
  }
  async rank(query: string, passages: RetrievedPassage[], signal: AbortSignal) {
    const questions = Object.fromEntries(
      passages.map((_, i) => [
        `p${i}`,
        {
          type: "score" as const,
          instructions: `判断 state.passages[${i}] 是否能帮助回答 state.query。个人事实与岗位要求须区分，不能把主题相似误判为已有经历的证据。`,
          criteria: ["无关", "仅主题相关，无法回答", "可以部分回答", "可以直接回答"],
        },
      ]),
    );
    const result = await this.judge({ query, passages }, questions, signal);
    return passages
      .map((p, i) => ({ p, score: result.answers[`p${i}`]!.score }))
      .filter((x) => x.score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((x) => x.p);
  }
}
export class Evaluations {
  constructor(
    readonly store: Store,
    readonly entries: Entries,
    readonly resumes: Resumes,
    readonly tasks: Tasks,
    readonly jev: Jev,
  ) {}
  list(resumeId: string) {
    if (!this.jev.active()) throw new DomainError("此功能未启用。", 404);
    const current = this.resumes.get(resumeId);
    return this.store
      .list("evaluation", evaluationSchema)
      .filter((e) => e.resumeId === resumeId)
      .map((e) => ({
        ...e,
        stale:
          e.resumeRevisionId !== current.revisionId ||
          Object.entries(e.entryRevisionIds).some(
            ([id, revision]) => this.entries.get(id).revisionId !== revision,
          ),
      }));
  }
  start(resumeId: string, baseRevisionId: string) {
    if (!this.jev.active()) throw new DomainError("此功能未启用。", 404);
    const resume = this.resumes.get(resumeId);
    if (resume.revisionId !== baseRevisionId)
      throw new DomainError("简历已修改，请重新评估。", 409);
    const visibleBlocks = resume.revision.content.blocks.filter((b) => b.visible);
    const facts = [...new Set(visibleBlocks.map((b) => b.revisionId))].map((id) =>
      this.entries.revision(id),
    );
    const jd = resume.revision.content.jd
      .split(/[\n；;。]+/u)
      .map((s) => s.trim())
      .filter(Boolean);
    if (jd.length > 200) throw new DomainError("JD 条目超过 200 项，请整理后评估。");
    const definitions = [
      {
        label: "事实支撑",
        instructions:
          "简历中的表达是否被 facts 中的个人资料支持？缺少资料只能说明未提供证据，不能说明没有能力。",
        criteria: [
          "没有资料支撑或与资料矛盾",
          "只有少量表达有资料支撑",
          "大部分表达有资料支撑",
          "所有个人事实均可由资料支持",
        ],
      },
      {
        label: "表达清晰度",
        instructions: "简历中的职责、行动和上下文是否清楚？",
        criteria: ["难以理解", "存在多处模糊表达", "大部分表达清晰", "职责与行动清楚且无歧义"],
      },
      {
        label: "成果具体度",
        instructions:
          "成果是否有具体且受 facts 支撑的结果？不要把编造数字当作具体成果，也不强制要求数字。",
        criteria: [
          "未描述具体成果",
          "成果模糊或无法由资料支撑",
          "有具体且受到支持的成果",
          "具体成果与个人贡献清晰，证据充分",
        ],
      },
      ...jd.map((requirement, i) => ({
        label: `JD ${i + 1}：${requirement}`,
        instructions: `对于岗位要求「${requirement}」，简历所述经历得到 facts 多少支持？缺少资料不等于缺少能力。`,
        criteria: [
          "资料尚未提供相关证据",
          "只有主题相关资料",
          "资料部分支持该项要求",
          "资料直接且充分支持该项要求",
        ],
      })),
    ];
    const questions = Object.fromEntries(
      definitions.map((d, i) => [
        `q${i}`,
        { type: "score" as const, instructions: d.instructions, criteria: d.criteria },
      ]),
    );
    return this.tasks.start("evaluation", async (signal, progress) => {
      progress(20, "Jev 正在逐项评估");
      const result = await this.jev.judge(
        {
          resume: { ...resume.revision.content, blocks: visibleBlocks },
          facts: facts.map((f) => ({ entryId: f.entryId, revisionId: f.id, ...f.content })),
          jobRequirements: jd,
        },
        questions,
        signal,
      );
      signal.throwIfAborted();
      const evaluation: EvaluationResult = {
        id: randomUUID(),
        resumeId,
        resumeRevisionId: baseRevisionId,
        entryRevisionIds: Object.fromEntries(facts.map((f) => [f.entryId, f.id])),
        rubricVersion: 1,
        model: result.model,
        createdAt: now(),
        results: definitions.map((d, i) => {
          const s = result.answers[`q${i}`]!;
          return {
            label: d.label,
            score: s.score,
            confidence: s.confidence,
            probabilities: s.probabilities,
            legend: s.legend,
            sourceIds: facts.map((f) => f.id),
          };
        }),
      };
      this.store.put("evaluation", evaluation.id, evaluationSchema.parse(evaluation));
      return evaluation.id;
    });
  }
}
