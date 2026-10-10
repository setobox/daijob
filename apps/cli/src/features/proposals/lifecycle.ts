import { inputsAreCurrent, sameRevision, type InputSnapshot } from "../../domain/revisions.ts";
import { ConfirmedFactSchema, type ConfirmedFact } from "../profile/contracts.ts";
import { resolveCitation, type Source } from "../sources/contracts.ts";
import { ProposalSchema, type Proposal } from "./contracts.ts";

export type ConfirmationResult =
  | {
      outcome: "apply";
      proposal: Proposal;
      fact: ConfirmedFact;
      expected: { proposalRevision: number; factRevision: number | null; inputs: InputSnapshot };
    }
  | {
      outcome: "unchanged" | "expired" | "revision-conflict" | "invalid-evidence";
      proposal: Proposal;
      fact: null;
    };

export function expireProposal(proposal: Proposal, currentInputs: InputSnapshot): Proposal {
  if (proposal.state.status !== "pending" || inputsAreCurrent(proposal.inputs, currentInputs))
    return proposal;
  return ProposalSchema.parse({
    ...proposal,
    revision: proposal.revision + 1,
    state: { status: "expired" },
  });
}

/** A pure transaction plan: the storage layer must compare revisions and commit both objects atomically. */
export function confirmProposal(
  proposal: Proposal,
  expectedRevision: number,
  context: { currentFact: ConfirmedFact | null; currentInputs: InputSnapshot; sources: Source[] },
): ConfirmationResult {
  if (proposal.state.status !== "pending") return { outcome: "unchanged", proposal, fact: null };
  if (proposal.revision !== expectedRevision)
    return { outcome: "revision-conflict", proposal, fact: null };
  const { change } = proposal;
  const current = context.currentFact;
  const targetMatches =
    change.type === "create"
      ? current === null
      : current !== null && current.status === "active" && sameRevision(change.target, current);
  if (!targetMatches || !inputsAreCurrent(proposal.inputs, context.currentInputs)) {
    return {
      outcome: "expired",
      proposal: ProposalSchema.parse({
        ...proposal,
        revision: proposal.revision + 1,
        state: { status: "expired" },
      }),
      fact: null,
    };
  }
  const evidenceMatches = change.sources.every((citation) =>
    context.sources.some((source) => resolveCitation(citation, source) !== null),
  );
  if (!evidenceMatches) return { outcome: "invalid-evidence", proposal, fact: null };
  const fact = ConfirmedFactSchema.parse({
    id: change.type === "create" ? change.targetId : change.target.id,
    revision: change.type === "create" ? 1 : change.target.revision + 1,
    kind: "confirmed-fact",
    status: "active",
    content: change.after,
    sources: change.sources,
  });
  return {
    outcome: "apply",
    proposal: ProposalSchema.parse({
      ...proposal,
      revision: proposal.revision + 1,
      state: { status: "confirmed", applied: { id: fact.id, revision: fact.revision } },
    }),
    fact,
    expected: {
      proposalRevision: proposal.revision,
      factRevision: current?.revision ?? null,
      inputs: structuredClone(proposal.inputs),
    },
  };
}

export function rejectProposal(proposal: Proposal, expectedRevision: number): Proposal {
  if (
    proposal.revision !== expectedRevision ||
    !["pending", "expired"].includes(proposal.state.status)
  )
    return proposal;
  return ProposalSchema.parse({
    ...proposal,
    revision: proposal.revision + 1,
    state: { status: "rejected" },
  });
}

/** Rechecking an expired proposal requires an explicit replacement of its base and evidence. */
export function reviseProposal(
  proposal: Proposal,
  expectedRevision: number,
  next: Pick<Proposal, "change" | "inputs">,
): Proposal {
  if (
    proposal.revision !== expectedRevision ||
    !["pending", "expired"].includes(proposal.state.status)
  )
    return proposal;
  return ProposalSchema.parse({
    ...proposal,
    change: next.change,
    inputs: next.inputs,
    revision: proposal.revision + 1,
    state: { status: "pending" },
  });
}
