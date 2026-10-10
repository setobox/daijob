import { inputsAreCurrent, sameRevision, type InputSnapshot } from "../../domain/revisions.ts";
import type { ConfirmedFact } from "../profile/contracts.ts";
import { OutputPlanSchema, type OutputPlan } from "./contracts.ts";

export function expireOutputPlan(plan: OutputPlan, currentInputs: InputSnapshot): OutputPlan {
  if (plan.state.status === "expired" || inputsAreCurrent(plan.inputs, currentInputs)) return plan;
  return OutputPlanSchema.parse({
    ...plan,
    revision: plan.revision + 1,
    state: { status: "expired" },
  });
}

export function confirmOutputPlan(
  plan: OutputPlan,
  expectedRevision: number,
  currentInputs: InputSnapshot,
  facts: ConfirmedFact[],
): OutputPlan {
  const checked = expireOutputPlan(plan, currentInputs);
  if (checked !== plan) return checked;
  if (
    plan.revision !== expectedRevision ||
    plan.state.status !== "draft" ||
    plan.entries.length === 0
  )
    return plan;
  const hasEvidence = plan.entries.every((entry) =>
    entry.facts.every((ref) =>
      facts.some((fact) => fact.status === "active" && sameRevision(ref, fact)),
    ),
  );
  if (!hasEvidence)
    return OutputPlanSchema.parse({
      ...plan,
      revision: plan.revision + 1,
      state: { status: "expired" },
    });
  return OutputPlanSchema.parse({
    ...plan,
    revision: plan.revision + 1,
    state: { status: "confirmed" },
  });
}

/** User edit/review only; AI suggestion application and lock conflicts belong to P2.8. */
export function editOutputPlan(
  plan: OutputPlan,
  expectedRevision: number,
  next: Pick<OutputPlan, "inputs" | "entries" | "template">,
): OutputPlan {
  if (plan.revision !== expectedRevision) return plan;
  return OutputPlanSchema.parse({
    ...plan,
    inputs: next.inputs,
    entries: next.entries,
    template: next.template,
    revision: plan.revision + 1,
    state: { status: "draft" },
  });
}

/** Must be checked again at export time, not inferred from a cached confirmation. */
export function canExportOutputPlan(plan: OutputPlan, currentInputs: InputSnapshot): boolean {
  return plan.state.status === "confirmed" && inputsAreCurrent(plan.inputs, currentInputs);
}
