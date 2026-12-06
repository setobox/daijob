import { randomUUID } from "node:crypto";
import {
  answerQuestion,
  contentFromDraft,
  describeContent,
  draftFromFact,
  extractionReview,
  factTitle,
  importDecisionId,
  importIdentity,
  duplicateFacts,
  mergeImportContent,
  manualImportCandidate,
  reviewInteraction,
  validateProfileDraft,
  type ExtractionBatch,
  type ProfileContent,
  type ProfileStore,
  type Session,
  type Source,
} from "@daijob/core";
import type {
  FactDraft,
  ImportProgress,
  ImportReviewView,
  ManualImportSchema,
  ImportSubmissionSchema,
} from "@daijob/core/schema";
import type { z } from "zod";
import { describeDocuments, importSources } from "./materials.ts";

export function sourceInputs(sources: Source[]) {
  return sources.map(({ id, revision }) => ({ kind: "source" as const, id, revision }));
}

function toDraft(content: ProfileContent): FactDraft {
  const { fields, items, type } = draftFromFact({
    id: "import",
    revision: 1,
    kind: "confirmed-fact",
    status: "active",
    content,
    sources: [],
  });
  return { fields, items, type };
}

export function stageImport(
  store: ProfileStore,
  session: Session,
  batch: ExtractionBatch,
  manual = false,
) {
  const sources = [
    ...importSources(store, session).filter((source) => source.text.trim()),
    ...batch.sources,
  ];
  const review = extractionReview(batch, sourceInputs(sources), store.listFacts(), sources, manual);
  const revision = (session.profileReview?.revision ?? 0) + 1;
  const profileReview = {
    ...review,
    // A distinct plan id binds answers to one specific set of candidates and snapshots.
    revision,
    proposals: review.proposals.map((proposal) => ({ ...proposal, revision })),
  };
  return store.saveSession({
    ...session,
    extractions: [batch],
    profileReview,
    interaction: reviewInteraction(profileReview),
  });
}

export function importView(
  store: ProfileStore,
  session: Session | undefined,
  progress: ImportProgress,
): ImportReviewView {
  const review = session?.profileReview;
  return {
    progress,
    revision: review?.revision ?? null,
    documents: session
      ? describeDocuments(
          store,
          importSources(store, session),
          session.extractions[0]?.sources ?? [],
        )
      : [],
    suggestions:
      review?.changes.map((item) => {
        const match = review.importReview?.matches.find((match) => match.itemId === item.id);
        const content = item.change.after;
        return {
          id: item.id,
          title: factTitle(content),
          draft: toDraft(content),
          citations: item.change.sources,
          candidateCount: match?.candidateIds.length ?? 1,
          duplicates: (match?.facts ?? []).map((fact) => ({
            id: fact.id,
            title: factTitle(fact.content),
            draft: toDraft(fact.content),
            merged: toDraft(mergeImportContent(fact.content, content)),
          })),
        };
      }) ?? [],
    questions: review?.questions ?? [],
    submitted: !!review?.submission,
    canRetry:
      !!session &&
      !review &&
      progress.status !== "running" &&
      !(progress.status === "failed" && progress.error.code === "PDF_NO_TEXT"),
    manual: !!review?.importReview?.manual,
  };
}

export function addManualFact(
  store: ProfileStore,
  session: Session,
  input: z.infer<typeof ManualImportSchema>,
) {
  const review = session.profileReview;
  if (review?.submission || (review?.revision ?? null) !== input.revision)
    throw new Error("核对内容已更新，请重新打开");
  if (review && !review.importReview?.manual && review.changes.length)
    throw new Error("请先核对已识别的事实");
  const previous = review?.importReview?.manual ? session.extractions[0] : undefined;
  const content = readDraft(input.draft);
  const transcriptions = [...(session.extractions[0]?.sources ?? [])];
  let source = [...importSources(store, session), ...transcriptions].find(
    (source) => source.id === input.sourceId,
  );
  if (!source) throw new Error("请选择本批导入的原文");
  if (source.origin.kind === "image-file") {
    if (!input.transcription) throw new Error("请先填写截图中的原文");
    source = store.saveSource({
      id: randomUUID(),
      revision: 1,
      kind: "source",
      origin: { kind: "image-transcription", asset: source.origin.asset },
      text: input.transcription,
    });
    transcriptions.push(source);
  }
  if (!source.text.trim()) throw new Error("请换用有文字的原文或截图");
  const batch: ExtractionBatch = {
    id: session.id,
    revision: 1,
    purpose: "本人手动整理个人资料",
    status: "unreviewed",
    taskId: `manual/${session.id}`,
    attemptId: randomUUID(),
    sources: transcriptions,
    candidates: [
      ...(previous?.candidates ?? []),
      manualImportCandidate(randomUUID(), content, [source]),
    ],
    questions: [],
  };
  return stageImport(store, session, batch, true);
}

function readDraft(draft: FactDraft) {
  return contentFromDraft(validateProfileDraft({ id: "import", revision: 1, ...draft }));
}

export function submitImport(
  store: ProfileStore,
  session: Session,
  input: z.infer<typeof ImportSubmissionSchema>,
) {
  const review = session.profileReview;
  const interaction = session.interaction;
  if (!review || !interaction || review.revision !== input.revision)
    throw new Error("核对内容已更新，请重新打开");
  if (review.submission) return receipt(session);
  const decisions = new Map(input.decisions.map((decision) => [decision.id, decision]));
  if (
    !review.changes.length ||
    decisions.size !== review.changes.length ||
    decisions.size !== input.decisions.length ||
    (review.questions.length > 0 && !input.acknowledged)
  )
    throw new Error("请先核对每项事实和未识别的内容");

  let panel = interaction;
  for (const item of review.changes) {
    const decision = decisions.get(item.id);
    if (!decision) throw new Error("请先核对每项事实");
    const resolution =
      decision.action === "reject"
        ? "ignore"
        : decision.mergeId
          ? `merge/${decision.mergeId}`
          : "create";
    panel = answerQuestion(panel, importDecisionId(item.id), {
      kind: "choice",
      ids: [resolution],
      supplement: "",
    });
    if (panel.error) throw new Error("请选择列表中的合并目标");
    const draft = decision.action === "accept" ? decision.draft : undefined;
    if (draft) {
      const content = readDraft(draft);
      if (
        importIdentity(content) !== importIdentity(item.change.after) &&
        decision.action === "accept" &&
        (decision.mergeId || duplicateFacts(content, store.listFacts()).length)
      )
        throw new Error("修改后的事实对应其他已有条目，请保留原识别对象或手动重新整理");
      panel = answerQuestion(panel, item.id, {
        kind: "change",
        decision: "edit",
        text: describeContent(content),
        content,
      });
    } else {
      panel = answerQuestion(panel, item.id, {
        kind: "change",
        decision: decision.action === "reject" ? "exclude" : "accept",
        text: describeContent(item.change.after),
      });
    }
    if (panel.error) throw new Error("有一条事实无法确认，请检查编辑内容");
  }
  for (const question of panel.plan.questions)
    if (question.kind === "text")
      panel = answerQuestion(panel, question.id, {
        kind: "text",
        text: "已查看，缺少依据的内容不入库",
      });
  const result = store.submitProfileReview({ ...session, interaction: panel }, review.revision);
  return receipt(result.session);
}

function receipt(session: Session) {
  return {
    factIds:
      session.profileReview?.submission?.proposals.flatMap((proposal) =>
        proposal.state.status === "confirmed" ? [proposal.state.applied.id] : [],
      ) ?? [],
  };
}
