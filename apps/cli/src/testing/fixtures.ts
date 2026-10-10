import { SourceCitationSchema, SourceSchema } from "../features/sources/contracts.ts";
import { ConfirmedFactSchema } from "../features/profile/contracts.ts";
import { ProviderSnapshotSchema } from "../features/providers/contracts.ts";
import { ProposalSchema, type Proposal } from "../features/proposals/contracts.ts";
import { OutputPlanSchema, type OutputPlan } from "../features/output-plans/contracts.ts";
import { TaskSchema, type Task } from "../features/tasks/contracts.ts";
import type { InputSnapshot } from "../domain/revisions.ts";

export const source = SourceSchema.parse({
  kind: "source",
  id: "source-1",
  revision: 1,
  origin: { kind: "user-statement" },
  text: "Docker 自评：掌握基础操作。",
});
export const citation = SourceCitationSchema.parse({
  source: { id: source.id, revision: source.revision },
  start: 0,
  end: source.text.length,
  quote: source.text,
});
export const fact = ConfirmedFactSchema.parse({
  kind: "confirmed-fact",
  id: "skill-docker",
  revision: 1,
  status: "active",
  content: { type: "skill", name: "Docker", selfAssessment: "掌握基础操作" },
  sources: [citation],
});
export const inputs: InputSnapshot = [
  { kind: "source", id: source.id, revision: source.revision },
  { kind: "profile", id: fact.id, revision: fact.revision },
];
export const jobInputs: InputSnapshot = [...inputs, { kind: "job", id: "job-a", revision: 1 }];
export const provider = ProviderSnapshotSchema.parse({
  config: { id: "provider-1", revision: 1 },
  type: "openai-compatible",
  model: "test-model",
  capabilities: {
    streaming: "supported",
    structuredOutput: "unknown",
    cancellation: "unsupported",
  },
});

export function makeTask(overrides: Partial<Task> = {}): Task {
  return TaskSchema.parse({
    id: "task-1",
    revision: 1,
    kind: "task",
    purpose: "profile-proposal",
    owner: { sessionId: "session-1", workspace: { kind: "job", jobId: "job-a" } },
    inputs: jobInputs,
    provider,
    attemptId: "attempt-1",
    previousAttemptIds: [],
    lastSequence: 0,
    state: { status: "queued" },
    ...overrides,
  });
}

export function makeProposal(overrides: Partial<Proposal> = {}): Proposal {
  return ProposalSchema.parse({
    id: "proposal-1",
    revision: 1,
    kind: "profile-change-proposal",
    origin: { kind: "ai", taskId: "task-1", attemptId: "attempt-1" },
    inputs,
    change: {
      type: "update",
      target: { id: fact.id, revision: fact.revision },
      after: fact.content,
      sources: fact.sources,
    },
    state: { status: "pending" },
    ...overrides,
  });
}

export function makePlan(overrides: Partial<OutputPlan> = {}): OutputPlan {
  return OutputPlanSchema.parse({
    id: "plan-1",
    revision: 1,
    kind: "output-plan",
    workspace: { kind: "job", jobId: "job-a" },
    inputs: jobInputs,
    entries: [
      {
        id: "entry-1",
        text: "掌握 Docker 基础操作",
        facts: [{ id: fact.id, revision: fact.revision }],
        locked: true,
      },
    ],
    template: { id: "markdown-basic", revision: 1 },
    state: { status: "draft" },
    ...overrides,
  });
}
