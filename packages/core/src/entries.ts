import type { WorkspaceStore } from "./ports.js";
import { randomUUID } from "node:crypto";
import {
  entryContentSchema,
  entrySchema,
  entryRevisionSchema,
  entryDraftSchema,
  resumeSchema,
  resumeRevisionSchema,
  saveEntrySchema,
  draftInputSchema,
  type EntryContent,
  type Source,
  type EntryRevision,
  type EntryView,
  type RetrievedPassage,
} from "./contracts.js";
import { conflict, now, same, DomainError } from "./domain.js";

export function entryText(content: EntryContent) {
  return [
    content.title,
    ...Object.entries(content.fields)
      .filter(([, v]) => v.trim())
      .map(([k, v]) => `${k}：${v}`),
    content.tags.join("、"),
    content.body,
  ]
    .filter(Boolean)
    .join("\n");
}
export function chunkEntry(revision: EntryRevision): RetrievedPassage[] {
  const text = entryText(revision.content);
  const chunks: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/u)) {
    for (let i = 0; i < paragraph.length; i += 1000) chunks.push(paragraph.slice(i, i + 1200));
  }
  return chunks.map((text, position) => ({
    id: `${revision.id}:${position}`,
    sourceId: revision.entryId,
    revisionId: revision.id,
    kind: "entry",
    title: revision.content.title,
    text,
    position,
  }));
}
export class Entries {
  constructor(readonly store: WorkspaceStore) {}
  list(includeArchived = false): EntryView[] {
    return this.store
      .list("entry", entrySchema)
      .filter((x) => includeArchived || !x.archived)
      .map((x) => this.get(x.id));
  }
  get(id: string): EntryView {
    const entry = this.store.get("entry", id, entrySchema);
    const usedBy = this.store.list("resume", resumeSchema).flatMap((r) => {
      const rev = this.store.get("resume-revision", r.revisionId, resumeRevisionSchema);
      return rev.content.blocks.some((b) => b.entryId === id)
        ? [{ id: r.id, title: rev.content.title }]
        : [];
    });
    return {
      ...entry,
      revision: this.revision(entry.revisionId),
      draft: this.store.find("entry-draft", id, entryDraftSchema),
      usedBy,
    };
  }
  revision(id: string) {
    return this.store.get("entry-revision", id, entryRevisionSchema);
  }
  history(id: string) {
    this.get(id);
    return this.store
      .list("entry-revision", entryRevisionSchema)
      .filter((r) => r.entryId === id)
      .sort((a, b) => b.number - a.number);
  }
  create(input: unknown, source: Source = { kind: "manual", label: "手动创建" }): EntryView {
    const content = entryContentSchema.parse(input);
    const id = randomUUID();
    const at = now();
    return this.store.transaction(() => {
      const revision: EntryRevision = {
        id: randomUUID(),
        entryId: id,
        number: 1,
        content,
        source,
        summary: "创建资料",
        createdAt: at,
      };
      this.store.put("entry-revision", revision.id, entryRevisionSchema.parse(revision));
      this.store.put("entry", id, {
        id,
        revisionId: revision.id,
        archived: false,
        createdAt: at,
        updatedAt: at,
      });
      this.store.replacePassages(id, chunkEntry(revision));
      return this.get(id);
    });
  }
  save(id: string, input: unknown): EntryView {
    const parsed = saveEntrySchema.parse(input);
    return this.store.transaction(() => {
      const entry = this.get(id);
      if (entry.revisionId !== parsed.baseRevisionId) conflict();
      if (same(entry.revision.content, parsed.content)) {
        this.store.remove("entry-draft", id);
        return this.get(id);
      }
      const revision: EntryRevision = {
        id: randomUUID(),
        entryId: id,
        number: entry.revision.number + 1,
        content: parsed.content,
        source: parsed.source,
        summary: parsed.summary,
        createdAt: now(),
      };
      this.store.put("entry-revision", revision.id, entryRevisionSchema.parse(revision));
      this.store.put("entry", id, {
        id,
        revisionId: revision.id,
        archived: entry.archived,
        createdAt: entry.createdAt,
        updatedAt: revision.createdAt,
      });
      this.store.remove("entry-draft", id);
      this.store.replacePassages(id, entry.archived ? [] : chunkEntry(revision));
      return this.get(id);
    });
  }
  saveDraft(id: string, input: unknown) {
    const draft = draftInputSchema.parse(input);
    const entry = this.get(id);
    if (entry.revisionId !== draft.baseRevisionId) conflict();
    const value = { entryId: id, ...draft, updatedAt: now() };
    if (same(entry.revision.content, draft.content)) this.store.remove("entry-draft", id);
    else this.store.put("entry-draft", id, value);
    return value;
  }
  restore(id: string, revisionId: string, baseRevisionId: string) {
    const revision = this.revision(revisionId);
    if (revision.entryId !== id) throw new DomainError("该版本不属于当前资料。");
    return this.save(id, {
      baseRevisionId,
      content: revision.content,
      summary: `恢复至版本 ${revision.number}`,
      source: { kind: "restore", label: `版本 ${revision.number}` },
    });
  }
  archive(id: string, archived: boolean, baseRevisionId: string) {
    return this.store.transaction(() => {
      const entry = this.get(id);
      if (entry.revisionId !== baseRevisionId) conflict();
      this.store.put("entry", id, {
        id: entry.id,
        revisionId: entry.revisionId,
        createdAt: entry.createdAt,
        updatedAt: now(),
        archived,
      });
      this.store.replacePassages(id, archived ? [] : chunkEntry(entry.revision));
      return this.get(id);
    });
  }
}
