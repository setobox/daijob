import { describe, expect, it } from "vite-plus/test";
import { fact, jobInputs, makePlan } from "../../testing/fixtures.ts";
import {
  canExportOutputPlan,
  confirmOutputPlan,
  editOutputPlan,
  expireOutputPlan,
} from "./lifecycle.ts";

describe("output plan confirmation", () => {
  it("preserves plan identity and workspace when editing from a wider object", () => {
    const original = makePlan();
    const other = { ...original, id: "foreign-plan", workspace: { kind: "general" as const } };
    const edited = editOutputPlan(original, original.revision, other);
    expect(edited.id).toBe(original.id);
    expect(edited.workspace).toEqual(original.workspace);
  });
  it("requires explicit confirmation and preserves fact content and locked entries", () => {
    const draft = makePlan();
    const original = structuredClone({ draft, fact });
    expect(canExportOutputPlan(draft, jobInputs)).toBe(false);
    const confirmed = confirmOutputPlan(draft, 1, jobInputs, [fact]);
    expect(confirmed.state.status).toBe("confirmed");
    expect(confirmed.revision).toBe(2);
    expect(confirmed.entries).toEqual(draft.entries);
    expect(canExportOutputPlan(confirmed, jobInputs)).toBe(true);
    expect(confirmOutputPlan(confirmed, 1, jobInputs, [fact])).toBe(confirmed);
    expect({ draft, fact }).toEqual(original);
  });
  it.each(["wording", "order", "template"])(
    "editing %s revokes confirmation and increments the same object's revision",
    (change) => {
      const draft = makePlan();
      draft.entries.push({
        id: "entry-2",
        text: "另一项表述",
        facts: [{ id: fact.id, revision: fact.revision }],
        locked: false,
      });
      const confirmed = confirmOutputPlan(draft, 1, jobInputs, [fact]);
      const next = {
        inputs: confirmed.inputs,
        entries: confirmed.entries,
        template: confirmed.template,
      };
      if (change === "wording")
        next.entries = next.entries.map((entry) => ({ ...entry, text: `${entry.text}。` }));
      if (change === "order") next.entries = [...next.entries].reverse();
      if (change === "template") next.template = { ...next.template, revision: 2 };
      const edited = editOutputPlan(confirmed, confirmed.revision, next);
      expect(edited).toMatchObject({ id: confirmed.id, revision: 3, state: { status: "draft" } });
      expect(canExportOutputPlan(edited, jobInputs)).toBe(false);
      expect(confirmOutputPlan(edited, confirmed.revision, jobInputs, [fact])).toBe(edited);
      expect(
        canExportOutputPlan(
          confirmOutputPlan(edited, edited.revision, jobInputs, [fact]),
          jobInputs,
        ),
      ).toBe(true);
      expect(confirmed.state.status).toBe("confirmed");
    },
  );
  it.each(["source", "profile", "job"] as const)(
    "expires when a referenced %s changes or disappears, including repeated confirmation",
    (kind) => {
      const confirmed = confirmOutputPlan(makePlan(), 1, jobInputs, [fact]);
      for (const current of [
        jobInputs.filter((ref) => ref.kind !== kind),
        jobInputs.map((ref) => (ref.kind === kind ? { ...ref, revision: 2 } : ref)),
      ]) {
        expect(canExportOutputPlan(confirmed, current)).toBe(false);
        const expired = expireOutputPlan(confirmed, current);
        expect(expired.state.status).toBe("expired");
        expect(expired.entries).toEqual(confirmed.entries);
        expect(confirmOutputPlan(confirmed, confirmed.revision, current, [fact]).state.status).toBe(
          "expired",
        );
        expect(confirmOutputPlan(expired, expired.revision, jobInputs, [fact])).toBe(expired);
        expect(expireOutputPlan(expired, jobInputs)).toBe(expired);
        const reviewed = editOutputPlan(expired, expired.revision, confirmed);
        expect(reviewed.state.status).toBe("draft");
      }
    },
  );
  it("does not expire on unrelated changes and rejects stale editing commands", () => {
    const draft = makePlan();
    expect(
      expireOutputPlan(draft, [...jobInputs, { kind: "profile", id: "other", revision: 2 }]),
    ).toBe(draft);
    expect(editOutputPlan(draft, 9, draft)).toBe(draft);
    expect(confirmOutputPlan(draft, 9, jobInputs, [fact])).toBe(draft);
  });
  it("cannot confirm an empty plan or missing, archived or mismatched evidence", () => {
    const empty = makePlan({ entries: [] });
    expect(confirmOutputPlan(empty, 1, jobInputs, [fact])).toBe(empty);
    for (const facts of [
      [],
      [{ ...fact, revision: 2 }],
      [{ ...fact, status: "archived" as const }],
      [{ ...fact, id: "another" }],
    ]) {
      const draft = makePlan();
      const checked = confirmOutputPlan(draft, 1, jobInputs, facts);
      expect(checked.state.status).toBe("expired");
      expect(canExportOutputPlan(checked, jobInputs)).toBe(false);
    }
  });
});
