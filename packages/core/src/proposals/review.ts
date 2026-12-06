import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { isModern, modernContentFromText } from "../profile/document.ts";
import {
  InputSnapshotSchema,
  RevisionSchema,
  inputsAreCurrent,
  type InputSnapshot,
} from "../domain/revisions.ts";
import {
  ModelChangeSchema,
  ProviderResultSchema,
  type ProviderResult,
} from "../providers/result.ts";
import { ProposalSchema, type Proposal } from "./contracts.ts";
import {
  describeContent,
  factTitle,
  formFields,
  labels,
  contentFromFields,
  personalFields,
} from "../profile/forms.ts";
import type { ConfirmedFact, ProfileContent } from "../profile/contracts.ts";
import { resolveCitation, type Source } from "../sources/contracts.ts";
import {
  createInteraction,
  reviseInteraction,
  interactionSummary,
  type Interaction,
  type InteractionPlan,
} from "../interaction/plan.ts";
import type { ExtractionBatch } from "../sources/extraction.ts";
import {
  ImportReviewSchema,
  duplicateFacts,
  importIdentity,
  importDecisionId,
  mergeImportContent,
  combinedCitations,
} from "./imports.ts";

export const ProfileReviewSchema = z
  .strictObject({
    id: z.string().min(1),
    revision: RevisionSchema,
    target: z.enum(["profile", "resume"]),
    taskId: z.string().min(1),
    attemptId: z.string().min(1),
    inputs: InputSnapshotSchema,
    changes: z.array(ModelChangeSchema),
    proposals: z.array(ProposalSchema),
    questions: z.array(z.string().min(1)),
    importReview: ImportReviewSchema.optional(),
    submission: z
      .strictObject({
        status: z.enum(["confirmed", "rejected"]),
        proposals: z.array(ProposalSchema),
      })
      .nullable()
      .default(null),
  })
  .superRefine((review, ctx) => {
    const profileChanges = review.changes.filter((item) => item.target === "profile");
    if (
      review.proposals.length !== profileChanges.length ||
      review.changes.some(
        (item) =>
          item.target !== review.target ||
          item.support !== "supported" ||
          item.change.sources.length === 0,
      ) ||
      new Set(review.changes.map((item) => item.id)).size !== review.changes.length ||
      new Set(review.proposals.map((item) => item.id)).size !== review.proposals.length
    )
      ctx.addIssue({ code: "custom", message: "计划项目或事实提案不一致" });
    for (const proposal of review.proposals) {
      const item = profileChanges.find((item) => proposal.id === `${review.id}/${item.id}`);
      if (
        !item ||
        proposal.revision !== review.revision ||
        JSON.stringify(proposal.change) !== JSON.stringify(item.change) ||
        proposal.state.status !== "pending" ||
        (review.importReview?.manual
          ? proposal.origin.kind !== "user"
          : proposal.origin.kind !== "ai" ||
            proposal.origin.taskId !== review.taskId ||
            proposal.origin.attemptId !== review.attemptId) ||
        !inputsAreCurrent(proposal.inputs, review.inputs)
      )
        ctx.addIssue({ code: "custom", message: "事实提案必须绑定待审阅的 AI 计划和执行" });
    }
    if (review.importReview) {
      const matches = review.importReview.matches;
      if (
        review.target !== "profile" ||
        matches.length !== review.changes.length ||
        new Set(matches.map((match) => match.itemId)).size !== matches.length ||
        new Set(matches.flatMap((match) => match.candidateIds)).size !==
          matches.flatMap((match) => match.candidateIds).length
      )
        ctx.addIssue({ code: "custom", message: "导入候选映射无效" });
      for (const match of matches) {
        const item = review.changes.find((item) => item.id === match.itemId);
        if (
          !item ||
          item.change.type !== "create" ||
          new Set(match.facts.map((fact) => fact.id)).size !== match.facts.length ||
          match.facts.some(
            (fact) =>
              fact.status !== "active" ||
              importIdentity(fact.content) !== importIdentity(item.change.after) ||
              !inputsAreCurrent(
                [{ kind: "profile", id: fact.id, revision: fact.revision }],
                review.inputs,
              ),
          )
        )
          ctx.addIssue({ code: "custom", message: "重复资料快照无效" });
      }
    }
    if (review.submission) {
      const submitted = review.submission.proposals;
      if (
        review.target !== "profile" ||
        submitted.length !== review.proposals.length ||
        new Set(submitted.map((proposal) => proposal.id)).size !== submitted.length
      )
        ctx.addIssue({ code: "custom", message: "提交记录与资料计划不一致" });
      for (const proposal of submitted) {
        const original = review.proposals.find((item) => item.id === proposal.id);
        if (
          !original ||
          !["confirmed", "rejected"].includes(proposal.state.status) ||
          (review.submission.status === "rejected" && proposal.state.status !== "rejected") ||
          proposal.revision !== original.revision + 1 ||
          (!review.importReview &&
            JSON.stringify({
              ...proposal,
              revision: original.revision,
              state: original.state,
              change: { ...proposal.change, after: original.change.after },
            }) !== JSON.stringify(original)) ||
          (review.importReview &&
            (proposal.origin.kind !== original.origin.kind ||
              (proposal.state.status === "rejected" &&
                JSON.stringify({
                  ...proposal,
                  revision: original.revision,
                  state: original.state,
                }) !== JSON.stringify(original)))) ||
          proposal.change.after.type !== original.change.after.type ||
          (proposal.state.status === "rejected" &&
            JSON.stringify(proposal.change) !== JSON.stringify(original.change))
        )
          ctx.addIssue({ code: "custom", message: "提交提案的修订、目标或来源无效" });
      }
    }
  });
export type ProfileReview = z.infer<typeof ProfileReviewSchema>;
export function reviewInstruction(
  facts: ConfirmedFact[],
  sources: Source[],
  previous: ProfileReview | null,
  interaction: Interaction | null,
  target: ProfileReview["target"],
): string {
  return `提出${target === "profile" ? "个人事实" : "简历表达（不得改变个人事实）"}修改计划。只能提出，不执行更新。所有 changes.target 必须是 ${target}。before 必须精确复制下列已有资料的 before；新建 before 用空串。保留上一版未变化项目的 id、目标和来源；只修改讨论涉及项目。无依据转为 questions；技能自评不能变成项目实践。sources 使用给出的引用和 UTF-16 start/end。\n当前资料及已确认引用片段：${JSON.stringify(facts.map((fact) => ({ id: fact.id, revision: fact.revision, content: fact.content, before: describeContent(fact.content), sources: fact.sources })))}\n本次用户材料来源：${JSON.stringify(sources.map((source) => ({ id: source.id, revision: source.revision, text: source.text })))}\n上一版计划：${JSON.stringify(previous?.changes ?? [])}\n用户审阅进度：${JSON.stringify(interaction ? interactionSummary(interaction).items : [])}`;
}
/** Unsupported assertions become questions; valid AI proposals never write confirmed facts. */
export function prepareReview(
  input: ProviderResult,
  context: {
    facts: ConfirmedFact[];
    sources: Source[];
    inputs: InputSnapshot;
    taskId: string;
    attemptId: string;
    target: ProfileReview["target"];
    previous?: ProfileReview | null;
  },
): ProfileReview {
  const result = ProviderResultSchema.parse(input);
  if (result.kind !== "profile-plan") throw new Error("修改计划用途不符");
  if (new Set(result.changes.map((item) => item.id)).size !== result.changes.length)
    throw new Error("修改项目标识重复");
  const questions = [...result.questions];
  const changes: z.infer<typeof ModelChangeSchema>[] = [];
  const targets = new Set<string>();
  const proposals: Proposal[] = [];
  const id = context.previous?.id ?? randomUUID();
  const revision = (context.previous?.revision ?? 0) + 1;
  for (const item of result.changes) {
    if (item.target !== context.target) throw new Error("修改目标混淆了个人事实与简历表达");
    const change = item.change;
    const targetId = change.type === "create" ? change.targetId : change.target.id;
    if (targets.has(targetId)) throw new Error("同一目标不能有重复修改");
    targets.add(targetId);
    const fact = context.facts.find((fact) => fact.id === targetId);
    if (
      change.type === "update" &&
      (!fact ||
        fact.status !== "active" ||
        fact.revision !== change.target.revision ||
        fact.content.type !== change.after.type ||
        item.before !== describeContent(fact.content))
    )
      throw new Error("目标修订或修改前内容不符");
    if (change.type === "create" && (fact || item.before !== ""))
      throw new Error("新建目标已存在或伪造了修改前内容");
    const evidence =
      change.sources.length > 0 &&
      change.sources.every((citation) =>
        context.sources.some((source) => resolveCitation(citation, source) !== null),
      );
    const skillSources = context.facts
      .filter((fact) => fact.content.type === "skill")
      .flatMap((fact) => fact.sources.map((citation) => citation.source.id));
    const selfAssessmentOnly =
      ["project", "employment"].includes(change.after.type) &&
      change.sources.length > 0 &&
      change.sources.every((citation) => skillSources.includes(citation.source.id));
    if (item.support !== "supported" || !evidence || selfAssessmentOnly) {
      questions.push(`请补充「${factTitle(change.after)}」的事实依据：${item.reason}`);
      continue;
    }
    const inputs: InputSnapshot = Array.from(
      new Map(
        [
          ...change.sources.map((citation) => ({ kind: "source" as const, ...citation.source })),
          ...(change.type === "update" ? [{ kind: "profile" as const, ...change.target }] : []),
        ].map((ref) => [`${ref.kind}:${ref.id}`, ref]),
      ).values(),
    );
    if (!inputsAreCurrent(inputs, context.inputs)) {
      questions.push(`「${factTitle(change.after)}」的依据不在本次输入中，请重新提供来源。`);
      continue;
    }
    changes.push(item);
    if (item.target === "profile")
      proposals.push(
        ProposalSchema.parse({
          id: `${id}/${item.id}`,
          revision,
          kind: "profile-change-proposal",
          origin: { kind: "ai", taskId: context.taskId, attemptId: context.attemptId },
          inputs,
          change,
          state: { status: "pending" },
        }),
      );
  }
  const importReview = context.previous?.importReview;
  const matches = importReview
    ? changes.map((item) => {
        const previous = importReview.matches.find((match) => match.itemId === item.id);
        if (!previous || item.change.type !== "create")
          throw new Error("导入讨论须保留候选标识及新建类型；合并对象由本人选择");
        return { ...previous, facts: duplicateFacts(item.change.after, context.facts) };
      })
    : [];
  const inputs = importReview
    ? Array.from(
        new Map(
          [
            ...context.inputs,
            ...matches.flatMap((match) =>
              match.facts.flatMap((fact) => [
                { kind: "profile" as const, id: fact.id, revision: fact.revision },
                ...fact.sources.map((citation) => ({
                  kind: "source" as const,
                  ...citation.source,
                })),
              ]),
            ),
          ].map((ref) => [`${ref.kind}:${ref.id}`, ref]),
        ).values(),
      )
    : context.inputs;
  return ProfileReviewSchema.parse({
    id,
    revision,
    target: context.target,
    taskId: context.taskId,
    attemptId: context.attemptId,
    inputs,
    changes,
    proposals,
    questions: [...new Set(questions)],
    ...(importReview ? { importReview: { ...importReview, manual: false, matches } } : {}),
  });
}
export function reviewInteraction(
  review: ProfileReview,
  previous: Interaction | null = null,
): Interaction {
  const plan: InteractionPlan = {
    id: review.id,
    revision: review.revision,
    target: {
      kind: review.target,
      label: review.target === "profile" ? "个人资料" : "简历表达建议（不改变个人事实）",
      scope:
        review.target === "profile"
          ? "统一更新所选个人事实及来源；排除项保持原内容，不修改简历"
          : "只审阅表达；简历事务待 P2",
    },
    questions: [
      ...review.changes.flatMap((item) => {
        const match = review.importReview?.matches.find((match) => match.itemId === item.id);
        return [
          ...(match
            ? [
                {
                  id: importDecisionId(item.id),
                  kind: "single" as const,
                  title: `导入处理：${factTitle(item.change.after)}`,
                  description: `${match.facts.length ? `发现 ${match.facts.length} 项可能重复资料，请明确选择` : "未发现同名资料"}。${match.candidateIds.length > 1 ? `对应 ${match.candidateIds.length} 项同批同名候选，请核对汇总内容并编辑冲突值。` : ""}未确认前不进入已确认资料。`,
                  required: true,
                  inputs: review.inputs,
                  options: [
                    ...match.facts.map((fact) => ({
                      id: `merge/${fact.id}`,
                      label: `合并到：${factTitle(fact.content)} · 修订 ${fact.revision}`,
                      description: `已有内容：${describeContent(fact.content)}\n合并预览：${describeContent(mergeImportContent(fact.content, item.change.after))}\n保留双方来源；下一题可编辑本次候选。`,
                    })),
                    {
                      id: "create",
                      label: "新建资料",
                      description: "确认新建一份独立资料；不会覆盖已有同名资料",
                    },
                    {
                      id: "ignore",
                      label: "忽略候选",
                      description: "本项不修改资料；原文与候选仍可回看",
                    },
                  ],
                },
              ]
            : []),
          {
            id: item.id,
            kind: "change" as const,
            title: `${item.target === "profile" ? "个人事实" : "简历表达"}：${factTitle(item.change.after)}`,
            description: `${review.importReview?.manual ? "本人手动整理" : "模型判断"}：有来源支持，仍需本人核对；${item.target === "profile" ? "不会直接写入事实库" : "不会改变个人事实"}`,
            required: true,
            inputs:
              review.proposals.find((proposal) => proposal.id === `${review.id}/${item.id}`)
                ?.inputs ??
              Array.from(
                new Map(
                  item.change.sources.map((citation) => [
                    citation.source.id,
                    { kind: "source" as const, ...citation.source },
                  ]),
                ).values(),
              ),
            before: item.before || "尚无此资料",
            after: describeContent(item.change.after),
            reason: item.reason,
            source: {
              label: item.change.sources
                .map((citation) => `${citation.source.id} · 修订 ${citation.source.revision}`)
                .join("；"),
              quote: item.change.sources.map((citation) => citation.quote).join("\n"),
            },
          },
        ];
      }),
      ...review.questions.map((text) => ({
        id: `question/${createHash("sha256").update(text).digest("hex").slice(0, 16)}`,
        kind: "text" as const,
        title: text,
        description: "缺少依据时只追问，不补造个人经历。可记录回答或讨论。",
        required: true,
        inputs: [],
      })),
    ],
  };
  if (!plan.questions.length)
    plan.questions.push({
      id: "no-change",
      kind: "text",
      title: "本次没有可核对的修改，请补充目标或事实来源",
      description: "不会写入个人事实",
      required: true,
      inputs: [],
    });
  return previous?.plan.id === plan.id
    ? reviseInteraction(previous, plan)
    : createInteraction(plan);
}
/** User-facing labels keep edits readable while retaining a typed future transaction input. */
export function contentFromReviewText(original: ProfileContent, text: string): ProfileContent {
  if (isModern(original)) return modernContentFromText(original, text);
  const fields = formFields[original.type];
  const values: Record<string, string> = {};
  let active: string | undefined;
  for (const line of text.split("\n")) {
    const field = fields.find((field) => line.startsWith(`${labels[field]}：`));
    if (field) {
      if (field in values) throw new Error("字段重复，请保留每个字段的一份内容");
      active = field;
      values[field] = line.slice(labels[field]!.length + 1);
    } else if (active) values[active] += `\n${line}`;
    else if (line.trim()) throw new Error("请保留字段名称并编辑字段内容");
  }
  if (original.type === "personal")
    values.field =
      personalFields.find((field) => labels[field] === values.field) ?? values.field ?? "";
  return contentFromFields(original.type, values);
}
export function reviewedProposals(
  review: ProfileReview,
  state: Interaction,
  currentInputs: InputSnapshot,
): Proposal[] {
  if (
    state.plan.id !== review.id ||
    state.plan.revision !== review.revision ||
    state.status !== "pending" ||
    !inputsAreCurrent(review.inputs, currentInputs)
  )
    throw new Error("计划或依据已变化，请重新核对");
  if (interactionSummary(state).pending) throw new Error("仍有待回答或待核对项目");
  return review.proposals.flatMap((proposal) => {
    const item = review.changes.find((item) => proposal.id === `${review.id}/${item.id}`)!;
    const answer = state.progress[item.id]?.answer;
    const match = review.importReview?.matches.find((match) => match.itemId === item.id);
    const decision = match ? state.progress[importDecisionId(item.id)]?.answer : null;
    if (
      match &&
      (decision?.kind !== "choice" || decision.supplement.trim() || decision.ids.length !== 1)
    )
      throw new Error("请选择明确的新建、合并或忽略操作");
    if (decision?.kind === "choice" && decision.ids[0] === "ignore") return [];
    if (answer?.kind !== "change" || answer.decision === "exclude") return [];
    const after =
      answer.decision === "edit"
        ? (answer.content ?? contentFromReviewText(proposal.change.after, answer.text))
        : proposal.change.after;
    if (after.type !== proposal.change.after.type) throw new Error("编辑时不能改变事实类型");
    const mergeId =
      decision?.kind === "choice" && decision.ids[0]?.startsWith("merge/")
        ? decision.ids[0].slice(6)
        : null;
    if (mergeId) {
      const fact = match?.facts.find((fact) => fact.id === mergeId);
      if (!fact) throw new Error("合并目标不在重复资料中");
      if (importIdentity(fact.content) !== importIdentity(after))
        throw new Error("合并编辑不能改变资料对象；请选择新建");
      return [
        ProposalSchema.parse({
          ...proposal,
          inputs: Array.from(
            new Map(
              [
                ...proposal.inputs,
                { kind: "profile" as const, id: fact.id, revision: fact.revision },
                ...fact.sources.map((citation) => ({
                  kind: "source" as const,
                  ...citation.source,
                })),
              ].map((ref) => [`${ref.kind}:${ref.id}`, ref]),
            ).values(),
          ),
          change: {
            type: "update",
            target: { id: fact.id, revision: fact.revision },
            after: answer.decision === "edit" ? after : mergeImportContent(fact.content, after),
            sources: combinedCitations(fact.sources, proposal.change.sources),
          },
        }),
      ];
    }
    return [
      ProposalSchema.parse({
        ...proposal,
        change: {
          ...proposal.change,
          after,
        },
      }),
    ];
  });
}
export function extractionReview(
  batch: ExtractionBatch,
  inputs: InputSnapshot,
  facts: ConfirmedFact[],
  sources: Source[],
  manual = false,
): ProfileReview {
  if (/(?:岗位|招聘|\bJD\b)/i.test(batch.purpose))
    throw new Error("岗位材料尚未接入 P2；不能当作个人事实");
  const target = /简历/.test(batch.purpose) ? "resume" : "profile";
  const groups = new Map<string, ExtractionBatch["candidates"]>();
  for (const candidate of batch.candidates) {
    const key =
      candidate.support === "supported"
        ? `supported:${importIdentity(candidate.content)}`
        : `unsupported:${candidate.id}`;
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }
  const candidates = Array.from(groups.values()).map((group) => ({
    ...group[0]!,
    content: group
      .slice(1)
      .reduce(
        (content, candidate) => mergeImportContent(content, candidate.content),
        group[0]!.content,
      ),
    sources: combinedCitations(...group.map((candidate) => candidate.sources)),
  }));
  const matched =
    target === "profile"
      ? candidates.map((candidate) => ({
          itemId: candidate.id,
          candidateIds: [...groups.values()]
            .find((group) => group[0]?.id === candidate.id)!
            .map((candidate) => candidate.id),
          facts: duplicateFacts(candidate.content, facts),
        }))
      : [];
  const allInputs = Array.from(
    new Map(
      [
        ...inputs,
        ...matched.flatMap((match) =>
          match.facts.flatMap((fact) => [
            { kind: "profile" as const, id: fact.id, revision: fact.revision },
            ...fact.sources.map((citation) => ({ kind: "source" as const, ...citation.source })),
          ]),
        ),
      ].map((ref) => [`${ref.kind}:${ref.id}`, ref]),
    ).values(),
  );
  const review = prepareReview(
    {
      kind: "profile-plan",
      text: "候选资料修改计划",
      questions: batch.questions,
      changes: candidates.map((candidate) => ({
        id: candidate.id,
        target,
        before: "",
        reason: candidate.reason,
        support: candidate.support,
        change: {
          type: "create",
          targetId: `candidate/${batch.id}/${candidate.id}`,
          after: candidate.content,
          sources: candidate.sources,
        },
      })),
    },
    { target, facts, sources, inputs: allInputs, taskId: batch.taskId, attemptId: batch.attemptId },
  );
  if (target !== "profile") return review;
  return ProfileReviewSchema.parse({
    ...review,
    ...(manual
      ? {
          proposals: review.proposals.map((proposal) => ({
            ...proposal,
            origin: { kind: "user" },
          })),
        }
      : {}),
    importReview: {
      batchId: batch.id,
      manual,
      matches: matched.filter((match) => review.changes.some((item) => item.id === match.itemId)),
    },
  });
}
