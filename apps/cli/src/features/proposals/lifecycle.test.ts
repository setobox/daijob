import { describe, expect, it } from "vite-plus/test";
import { fact, inputs, makeProposal, source } from "../../testing/fixtures.ts";
import { confirmProposal, expireProposal, rejectProposal, reviseProposal } from "./lifecycle.ts";

const context = { currentFact: fact, currentInputs: inputs, sources: [source] };

describe("profile proposal review", () => {
  it("preserves proposal identity and origin when editing from a wider object", () => {
    const original = makeProposal();
    const other = makeProposal({ id: "foreign-proposal", origin: { kind: "user" } });
    const revised = reviseProposal(original, original.revision, other);
    expect(revised.id).toBe(original.id);
    expect(revised.origin).toEqual(original.origin);
  });
  it("creates a transaction plan only after explicit confirmation, then repeated confirmation is a no-op", () => {
    const proposal = makeProposal();
    const original = structuredClone({ proposal, fact });
    const decision = confirmProposal(proposal, proposal.revision, context);
    expect(decision.outcome).toBe("apply");
    if (decision.outcome !== "apply") throw new Error("expected an apply plan");
    expect(decision.fact).toEqual({ ...fact, revision: 2 });
    expect(decision.expected).toEqual({ proposalRevision: 1, factRevision: 1, inputs });
    expect(decision.proposal.state).toEqual({
      status: "confirmed",
      applied: { id: fact.id, revision: 2 },
    });
    expect(
      confirmProposal(decision.proposal, 1, { ...context, currentFact: decision.fact }),
    ).toMatchObject({ outcome: "unchanged", fact: null });
    expect(rejectProposal(decision.proposal, decision.proposal.revision)).toBe(decision.proposal);
    expect(reviseProposal(decision.proposal, decision.proposal.revision, proposal)).toBe(
      decision.proposal,
    );
    expect({ proposal, fact }).toEqual(original);
  });
  it("creates a new confirmed fact with an explicit absence precondition", () => {
    const proposal = makeProposal({
      inputs: inputs.filter((ref) => ref.kind !== "profile"),
      change: { type: "create", targetId: "new-skill", after: fact.content, sources: fact.sources },
    });
    const decision = confirmProposal(proposal, 1, { ...context, currentFact: null });
    expect(decision).toMatchObject({
      outcome: "apply",
      fact: { id: "new-skill", revision: 1 },
      expected: { factRevision: null },
    });
    expect(
      confirmProposal(proposal, 1, { ...context, currentFact: { ...fact, id: "new-skill" } }),
    ).toMatchObject({ outcome: "expired", fact: null });
  });
  it("rejects without producing a fact write and cannot confirm later", () => {
    const proposal = makeProposal();
    const rejected = rejectProposal(proposal, 1);
    expect(rejected.state.status).toBe("rejected");
    expect(confirmProposal(rejected, rejected.revision, context)).toMatchObject({
      outcome: "unchanged",
      fact: null,
    });
    expect(rejectProposal(rejected, rejected.revision)).toBe(rejected);
    expect(reviseProposal(rejected, rejected.revision, proposal)).toBe(rejected);
  });
  it.each([
    null,
    { ...fact, revision: 2 },
    { ...fact, id: "another" },
    { ...fact, status: "archived" as const },
  ])("expires a missing, changed, foreign or archived target %#", (currentFact) => {
    expect(confirmProposal(makeProposal(), 1, { ...context, currentFact })).toMatchObject({
      outcome: "expired",
      fact: null,
      proposal: { state: { status: "expired" } },
    });
  });
  it.each(["source", "profile"] as const)(
    "requires rechecking when a %s input changes or disappears",
    (kind) => {
      const proposal = makeProposal();
      for (const currentInputs of [
        inputs.filter((ref) => ref.kind !== kind),
        inputs.map((ref) => (ref.kind === kind ? { ...ref, revision: 2 } : ref)),
      ]) {
        const expired = expireProposal(proposal, currentInputs);
        expect(expired.state.status).toBe("expired");
        expect(confirmProposal(proposal, 1, { ...context, currentInputs }).outcome).toBe("expired");
        expect(confirmProposal(expired, expired.revision, context).outcome).toBe("unchanged");
        expect(expireProposal(expired, inputs)).toBe(expired);
        expect(rejectProposal(expired, expired.revision).state.status).toBe("rejected");
      }
    },
  );
  it("rejects invented/unresolvable quotes even when their lengths are valid", () => {
    const proposal = makeProposal();
    expect(confirmProposal(proposal, 1, { ...context, sources: [] })).toMatchObject({
      outcome: "invalid-evidence",
      fact: null,
    });
    expect(
      confirmProposal(proposal, 1, {
        ...context,
        sources: [{ ...source, text: "x".repeat(source.text.length) }],
      }),
    ).toMatchObject({ outcome: "invalid-evidence", fact: null });
  });
  it("requires the currently reviewed proposal revision and explicit rebase of stale input", () => {
    const original = makeProposal();
    const expired = expireProposal(original, []);
    const currentFact = { ...fact, revision: 2 };
    const currentInputs = inputs.map((ref) =>
      ref.kind === "profile" ? { ...ref, revision: 2 } : ref,
    );
    const revised = reviseProposal(expired, expired.revision, {
      inputs: currentInputs,
      change: {
        type: "update",
        target: { id: fact.id, revision: 2 },
        after: fact.content,
        sources: fact.sources,
      },
    });
    expect(revised.state.status).toBe("pending");
    expect(revised.revision).toBe(3);
    expect(confirmProposal(revised, 1, { ...context, currentFact, currentInputs })).toMatchObject({
      outcome: "revision-conflict",
      fact: null,
    });
    expect(rejectProposal(revised, 1)).toBe(revised);
    expect(reviseProposal(revised, 1, original)).toBe(revised);
    expect(
      confirmProposal(revised, revised.revision, { ...context, currentFact, currentInputs }),
    ).toMatchObject({ outcome: "apply", fact: { revision: 3 } });
  });
  it("keeps confirmed history after input changes and permits user-authored proposals", () => {
    const proposal = makeProposal({ origin: { kind: "user" } });
    const confirmed = confirmProposal(proposal, 1, context).proposal;
    expect(expireProposal(confirmed, [])).toBe(confirmed);
    expect(
      expireProposal(proposal, [...inputs, { kind: "profile", id: "unrelated", revision: 99 }]),
    ).toBe(proposal);
  });
});
