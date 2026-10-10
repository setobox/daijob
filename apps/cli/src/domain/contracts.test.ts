import { describe, expect, it } from "vite-plus/test";
import { InputSnapshotSchema, RevisionRefSchema, inputsAreCurrent } from "./revisions.ts";
import {
  SourceCitationSchema,
  SourceSchema,
  resolveCitation,
} from "../features/sources/contracts.ts";
import { ConfirmedFactSchema, ProfileContentSchema } from "../features/profile/contracts.ts";
import { ProposalSchema } from "../features/proposals/contracts.ts";
import { OutputPlanSchema } from "../features/output-plans/contracts.ts";
import { ProviderSnapshotSchema } from "../features/providers/contracts.ts";
import { TaskEventSchema, TaskSchema } from "../features/tasks/contracts.ts";
import {
  citation,
  fact,
  inputs,
  makePlan,
  makeProposal,
  makeTask,
  provider,
  source,
} from "../testing/fixtures.ts";

describe("versioned boundary contracts", () => {
  it.each([0, -1, 1.5, "1", null, Number.MAX_SAFE_INTEGER, Infinity])(
    "rejects invalid revision %s",
    (revision) => {
      expect(RevisionRefSchema.safeParse({ id: "x", revision }).success).toBe(false);
    },
  );
  it("requires stable nonempty IDs and rejects unknown fields", () => {
    expect(RevisionRefSchema.safeParse({ id: "  ", revision: 1 }).success).toBe(false);
    expect(RevisionRefSchema.safeParse({ id: "x", revision: 1, unexpected: true }).success).toBe(
      false,
    );
  });
  it("rejects duplicate/conflicting input versions and treats deletion as stale", () => {
    expect(InputSnapshotSchema.safeParse([inputs[0], inputs[0]]).success).toBe(false);
    expect(
      InputSnapshotSchema.safeParse([...inputs, { kind: "source", id: source.id, revision: 2 }])
        .success,
    ).toBe(false);
    expect(inputsAreCurrent(inputs, [])).toBe(false);
    expect(inputsAreCurrent(inputs, [...inputs].reverse())).toBe(true);
    expect(
      inputsAreCurrent(inputs, [...inputs, { kind: "job", id: "unrelated", revision: 2 }]),
    ).toBe(true);
  });
  it("keeps confirmed facts, proposed changes and output expressions distinct", () => {
    for (const candidate of [makeProposal(), makePlan()])
      expect(ConfirmedFactSchema.safeParse(candidate).success).toBe(false);
    expect(ProposalSchema.safeParse(fact).success).toBe(false);
    expect(OutputPlanSchema.safeParse(fact).success).toBe(false);
    expect(ConfirmedFactSchema.safeParse({ ...fact, sources: [] }).success).toBe(false);
    expect(
      ProfileContentSchema.safeParse({
        type: "skill",
        name: "Docker",
        selfAssessment: "掌握",
        contribution: "部署生产集群",
      }).success,
    ).toBe(false);
    expect(
      ProfileContentSchema.safeParse({ type: "project", name: "Foo", teamOutcome: "团队完成部署" })
        .success,
    ).toBe(false);
  });
  it.each([
    { type: "personal", field: "name", value: "档案甲" },
    { type: "employment", employer: "公司", role: "工程师" },
    { type: "project", name: "Foo", contribution: "完成应用", teamOutcome: "上线产品" },
    { type: "skill", name: "Docker", selfAssessment: "入门" },
  ])("allows minimal $type facts without inventing unknown fields", (content) => {
    expect(ProfileContentSchema.parse(content)).toEqual(content);
  });
  it("does not silently accept blank fact content or raw credentials", () => {
    expect(
      ProfileContentSchema.safeParse({ type: "skill", name: "Docker", selfAssessment: "\n " })
        .success,
    ).toBe(false);
    expect(ProviderSnapshotSchema.safeParse({ ...provider, apiKey: "test-secret" }).success).toBe(
      false,
    );
    expect(
      ProviderSnapshotSchema.safeParse({
        ...provider,
        capabilities: { ...provider.capabilities, structuredOutput: true },
      }).success,
    ).toBe(false);
    expect(ProviderSnapshotSchema.parse(provider).capabilities.structuredOutput).toBe("unknown");
  });
});

describe("historical source citations", () => {
  it("locates a Chinese/emoji excerpt by UTF-16 offsets in its exact revision", () => {
    const original = SourceSchema.parse({ ...source, text: "前言🙂中文片段\n末尾" });
    const ref = SourceCitationSchema.parse({ ...citation, start: 2, end: 8, quote: "🙂中文片段" });
    expect(resolveCitation(ref, original)).toBe("🙂中文片段");
    expect(resolveCitation(ref, { ...original, revision: 2 })).toBeNull();
    expect(resolveCitation(ref, { ...original, id: "another" })).toBeNull();
    expect(resolveCitation(ref, { ...original, text: "已被替换的文字" })).toBeNull();
    expect(resolveCitation(ref, original)).toBe("🙂中文片段");
  });
  it.each([
    { ...citation, start: -1 },
    { ...citation, end: 0 },
    { ...citation, quote: "" },
    { ...citation, end: citation.end + 1 },
    { ...citation, start: 1.5 },
  ])("rejects malformed citation %#", (value) => {
    expect(SourceCitationSchema.safeParse(value).success).toBe(false);
  });
  it("preserves original text and import metadata", () => {
    const imported = {
      ...source,
      text: "  原文\r\n",
      origin: { kind: "file", filename: "resume.md", format: "markdown" },
    };
    expect(SourceSchema.parse(imported)).toEqual(imported);
    expect(
      SourceSchema.safeParse({ ...imported, origin: { kind: "file", format: "markdown" } }).success,
    ).toBe(false);
    expect(SourceSchema.safeParse({ ...source, text: " " }).success).toBe(false);
  });
});

describe("cross-object contract invariants", () => {
  it("requires proposal evidence and target revisions in its input snapshot", () => {
    expect(ProposalSchema.safeParse({ ...makeProposal(), inputs: [] }).success).toBe(false);
    expect(
      ProposalSchema.safeParse({
        ...makeProposal(),
        state: { status: "confirmed", applied: { id: fact.id, revision: 1 } },
      }).success,
    ).toBe(false);
    const proposal = makeProposal();
    expect(
      ProposalSchema.safeParse({
        ...proposal,
        change: { type: "create", targetId: fact.id, after: fact.content, sources: fact.sources },
      }).success,
    ).toBe(false);
  });
  it("rejects dangling or duplicate output entries and empty confirmed plans", () => {
    const plan = makePlan();
    expect(OutputPlanSchema.safeParse({ ...plan, inputs: [] }).success).toBe(false);
    expect(
      OutputPlanSchema.safeParse({ ...plan, entries: [...plan.entries, ...plan.entries] }).success,
    ).toBe(false);
    expect(
      OutputPlanSchema.safeParse({ ...plan, entries: [], state: { status: "confirmed" } }).success,
    ).toBe(false);
    expect(
      OutputPlanSchema.safeParse({
        ...plan,
        entries: plan.entries.map((entry) => ({
          ...entry,
          facts: [...entry.facts, ...entry.facts],
        })),
      }).success,
    ).toBe(false);
  });
  it("binds jobs to task/plan owners and rejects mixed workspaces", () => {
    for (const jobId of ["job-b", ""]) {
      expect(
        TaskSchema.safeParse({
          ...makeTask(),
          owner: { sessionId: "s", workspace: { kind: "job", jobId } },
        }).success,
      ).toBe(false);
      expect(
        OutputPlanSchema.safeParse({ ...makePlan(), workspace: { kind: "job", jobId } }).success,
      ).toBe(false);
    }
    expect(
      TaskSchema.safeParse({
        ...makeTask(),
        inputs: [...makeTask().inputs, { kind: "job", id: "job-b", revision: 1 }],
      }).success,
    ).toBe(false);
    expect(
      makeTask({ owner: { sessionId: "s", workspace: { kind: "general" } }, inputs }).owner
        .workspace.kind,
    ).toBe("general");
    expect(makePlan({ workspace: { kind: "general" }, inputs }).workspace.kind).toBe("general");
  });
  it("rejects malformed persisted states and incomplete provider results", () => {
    const task = makeTask();
    for (const state of [
      { status: "failed" },
      { status: "succeeded" },
      { status: "cancelled", result: { kind: "message", id: "m", revision: 1 } },
    ]) {
      expect(TaskSchema.safeParse({ ...task, state }).success).toBe(false);
    }
    expect(TaskSchema.safeParse({ ...task, previousAttemptIds: [task.attemptId] }).success).toBe(
      false,
    );
    expect(TaskSchema.safeParse({ ...task, lastSequence: 1 }).success).toBe(false);
    expect(TaskSchema.safeParse({ ...task, state: { status: "running" } }).success).toBe(false);
    expect(
      TaskSchema.safeParse({
        ...task,
        state: { status: "expired", previousResult: { kind: "message", id: "m", revision: 1 } },
      }).success,
    ).toBe(false);
    expect(
      TaskEventSchema.safeParse({
        type: "succeeded",
        taskId: task.id,
        attemptId: task.attemptId,
        sequence: 2,
      }).success,
    ).toBe(false);
    expect(
      TaskEventSchema.safeParse({
        type: "progress",
        taskId: task.id,
        attemptId: task.attemptId,
        sequence: 0,
        text: "partial",
      }).success,
    ).toBe(false);
  });
});
