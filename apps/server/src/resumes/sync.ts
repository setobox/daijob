import { createHash } from "node:crypto";
import type { ResumeItem, WebResume, ResumeSyncPreview } from "@daijob/core";

function describe(item: ResumeItem) {
  return [...new Set([item.heading, item.subheading, item.period, item.text].filter(Boolean))].join(
    "\n",
  );
}

export function planResumeSync(resumes: WebResume[], current: ResumeItem[]) {
  const byFact = new Map(current.map((item) => [item.factId, item]));
  const token = createHash("sha256")
    .update(JSON.stringify([resumes, current.map(({ id: _, ...fact }) => fact)]))
    .digest("hex");
  const versions: ResumeSyncPreview["versions"] = [];
  const proposed = new Map<string, WebResume>();
  for (const resume of resumes) {
    const changes: ResumeSyncPreview["versions"][number]["changes"] = [];
    let protectedCount = 0;
    if (resume.pendingPlan) {
      versions.push({ id: resume.id, title: resume.title, pending: true, protectedCount, changes });
      continue;
    }
    const existing = new Set(resume.items.map((item) => item.factId));
    const available = new Set(
      resume.items.filter((item) => item.type === "personal").map((item) => item.field),
    );
    const updates = new Map<string, ResumeItem>();
    const items = resume.items.map((item) => {
      const latest = byFact.get(item.factId);
      if (!latest || item.type !== latest.type || item.field !== latest.field) return item;
      if (
        item.originalText === latest.text &&
        item.heading === latest.heading &&
        item.subheading === latest.subheading &&
        item.period === latest.period
      )
        return item;
      if (item.locked || item.text !== item.originalText) {
        protectedCount++;
        return item;
      }
      changes.push({ before: describe(item), after: describe(latest) });
      const updated = { ...latest, id: item.id, selected: item.selected };
      updates.set(item.id, updated);
      return updated;
    });
    const additions: ResumeItem[] = [];
    for (const item of current) {
      if (existing.has(item.factId)) continue;
      if (item.type === "personal" && available.has(item.field)) continue;
      additions.push({ ...item, selected: false });
      changes.push({ before: null, after: describe(item) });
    }
    versions.push({ id: resume.id, title: resume.title, pending: false, protectedCount, changes });
    if (!changes.length) continue;
    // A later rollback of AI edits should retain the source updates made here.
    const checkpoint = resume.lastCheckpoint;
    const lastCheckpoint = checkpoint && {
      ...checkpoint,
      previousItems: [
        ...checkpoint.previousItems.map((item) => {
          const latest = updates.get(item.id);
          return latest && !item.locked && item.text === item.originalText
            ? { ...latest, selected: item.selected }
            : item;
        }),
        ...additions,
      ],
    };
    proposed.set(resume.id, { ...resume, items: [...items, ...additions], lastCheckpoint });
  }
  return { preview: { token, versions }, proposed };
}
