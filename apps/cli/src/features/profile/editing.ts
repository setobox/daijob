import type { ConfirmedFact } from "./contracts.ts";
import type { ProfileStore, ProfileStateChange } from "./store.ts";
import type { ProfileDraft, ProfileItem, ProfileType } from "./modern.ts";
import {
  cleanDraft,
  contentFromDraft,
  draftFromFact,
  emptyProfileDraft,
  meaningfulDraft,
} from "./document.ts";
import { skillLevelLabels, skillLevels } from "./modern.ts";

export type ProfileRecord = {
  draft: ProfileDraft;
  fact?: ConfirmedFact;
  deleted: boolean;
  dirty: boolean;
  status: "saved" | "saving" | "draft" | "error";
  message: string;
};
type Snapshot = { draft: ProfileDraft; fact?: ConfirmedFact; deleted: boolean };
type HistoryEntry = { id: string; before?: Snapshot; after?: Snapshot; related?: HistoryEntry[] };
const snapshot = (record: ProfileRecord): Snapshot =>
  structuredClone({
    draft: record.draft,
    ...(record.fact ? { fact: record.fact } : {}),
    deleted: record.deleted,
  });

/** Application state owns debounce, optimistic revisions and reversible manual operations. */
export class ProfileEditing {
  private readonly records = new Map<string, ProfileRecord>();
  private readonly draftRevisions = new Map<string, number>();
  private readonly factRevisions = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private readonly undoEntries: HistoryEntry[] = [];
  private readonly redoEntries: HistoryEntry[] = [];
  private pending: { key: string; entry: HistoryEntry } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private revision = 0;
  lastError = "";
  constructor(private readonly store: ProfileStore) {
    this.refresh();
    for (const draft of store.listProfileDrafts()) {
      const fact = draft.target ? store.getFact(draft.target.id, draft.target.revision) : undefined;
      if (draft.target) this.factRevisions.set(draft.id, draft.target.revision);
      this.records.set(draft.id, {
        draft,
        ...(fact ? { fact } : {}),
        deleted: false,
        dirty: false,
        status: "draft",
        message: "草稿已恢复",
      });
      this.draftRevisions.set(draft.id, draft.revision);
    }
    for (const record of this.records.values())
      for (const ref of record.draft.replaces ?? []) {
        const replaced = this.records.get(ref.id);
        if (replaced) replaced.deleted = true;
      }
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.revision;
  private notify() {
    this.revision++;
    for (const listener of this.listeners) listener();
  }
  get(id: string): ProfileRecord | undefined {
    return this.records.get(id);
  }
  list(): ProfileRecord[] {
    return [...this.records.values()].filter((record) => !record.deleted);
  }
  refresh(): void {
    for (const fact of this.store.listFacts()) {
      const current = this.records.get(fact.id);
      const observed = this.factRevisions.get(fact.id);
      if (current?.dirty || this.draftRevisions.has(fact.id)) continue;
      if (
        observed !== undefined &&
        observed !== fact.revision &&
        [...this.undoEntries, ...this.redoEntries].some((entry) => entry.id === fact.id)
      ) {
        if (current) {
          current.status = "error";
          current.message = "外部修订已变化；本地内容保留，请核对来源与历史";
        }
        continue;
      }
      if (observed !== fact.revision) {
        this.factRevisions.set(fact.id, fact.revision);
        this.records.set(fact.id, {
          draft: draftFromFact(fact),
          fact,
          deleted: fact.status === "archived",
          dirty: false,
          status: "saved",
          message: "",
        });
      }
    }
    this.notify();
  }
  add(type: ProfileType, fields: Record<string, string> = {}): string {
    this.flush();
    const draft = emptyProfileDraft(type, fields);
    const record: ProfileRecord = {
      draft,
      deleted: false,
      dirty: false,
      status: "draft",
      message: "",
    };
    this.records.set(draft.id, record);
    this.undoEntries.push({ id: draft.id, after: snapshot(record) });
    this.redoEntries.length = 0;
    this.notify();
    return draft.id;
  }
  personal(field: string): string {
    const record = this.list().find(
      (record) => record.draft.type === "personal" && record.draft.fields.field === field,
    );
    return record?.draft.id ?? this.add("personal", { field });
  }
  skills(): ProfileRecord[] {
    return this.list().filter((record) => record.draft.type === "skill");
  }
  skillsText(): string {
    return this.skills()
      .map(({ draft }) => {
        const level = skillLevels.find((level) => level === draft.fields.level);
        const label = level ? skillLevelLabels[level] : draft.fields.selfAssessment ? "待分级" : "";
        return [
          label ? `${label}：${draft.fields.name ?? ""}` : (draft.fields.name ?? ""),
          draft.fields.selfAssessment,
        ]
          .filter(Boolean)
          .join("\n");
      })
      .filter(Boolean)
      .join("\n\n");
  }
  skillSection(): string {
    return this.skills()[0]?.draft.id ?? this.add("skill");
  }
  editSkills(id: string, text: string): void {
    if (text === this.skillsText()) return;
    const others = this.skills().filter((record) => record.draft.id !== id);
    const record = this.start(id, "skills");
    const linked = [
      ...others,
      ...(record.draft.replaces ?? []).flatMap((ref) => {
        const previous = this.records.get(ref.id);
        return previous ? [previous] : [];
      }),
    ];
    if (linked.length) {
      const related = (this.pending!.entry.related ??= []);
      for (const other of linked)
        if (!related.some((entry) => entry.id === other.draft.id))
          related.push({ id: other.draft.id, before: snapshot(other) });
    }
    if (others.length) {
      record.draft.replaces = [
        ...(record.draft.replaces ?? []),
        ...others.map((other) => ({
          id: other.draft.id,
          revision: this.factRevisions.get(other.draft.id) ?? null,
          draftRevision: this.draftRevisions.get(other.draft.id) ?? null,
        })),
      ];
      for (const other of others) other.deleted = true;
    }
    record.draft = { ...record.draft, fields: { name: text } };
    this.changed(record);
  }
  private start(id: string, key: string): ProfileRecord {
    const record = this.records.get(id);
    if (!record) throw new Error("资料对象不存在");
    if (this.pending?.key !== `${id}/${key}`) {
      this.flush();
      this.pending = { key: `${id}/${key}`, entry: { id, before: snapshot(record) } };
    }
    this.redoEntries.length = 0;
    return record;
  }
  editFields(
    id: string,
    fields: Record<string, string>,
    group = Object.keys(fields).join("/"),
  ): void {
    const current = this.records.get(id);
    if (
      current &&
      Object.entries(fields).every(([key, value]) => (current.draft.fields[key] ?? "") === value)
    )
      return;
    const record = this.start(id, group);
    record.draft = { ...record.draft, fields: { ...record.draft.fields, ...fields } };
    this.changed(record);
  }
  editItems(id: string, key: string, items: ProfileItem[], group = key): void {
    if (JSON.stringify(this.records.get(id)?.draft.items[key] ?? []) === JSON.stringify(items))
      return;
    const record = this.start(id, group);
    record.draft = { ...record.draft, items: { ...record.draft.items, [key]: items } };
    this.changed(record);
  }
  private changed(record: ProfileRecord): void {
    record.deleted = false;
    record.dirty = true;
    record.status = "saving";
    record.message = "保存中";
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, 800);
    this.notify();
  }
  private finishGroup(): void {
    if (!this.pending) return;
    const record = this.records.get(this.pending.entry.id);
    if (record) {
      const after = snapshot(record);
      if (
        JSON.stringify(this.pending.entry.before?.draft) !== JSON.stringify(after.draft) ||
        this.pending.entry.before?.deleted !== after.deleted
      )
        this.undoEntries.push({ ...this.pending.entry, after });
      for (const related of this.pending.entry.related ?? []) {
        const record = this.records.get(related.id);
        if (record) related.after = snapshot(record);
      }
    }
    this.pending = undefined;
  }
  private clearDraft(id: string): void {
    const revision = this.draftRevisions.get(id);
    if (revision !== undefined) {
      this.store.removeProfileDraft(id, revision);
      this.draftRevisions.delete(id);
    }
  }
  private persist(record: ProfileRecord): boolean {
    const id = record.draft.id;
    try {
      if (!meaningfulDraft(record.draft) && !record.fact && !record.draft.replaces?.length) {
        this.clearDraft(id);
        record.dirty = false;
        record.status = "draft";
        record.message = "";
        return true;
      }
      const draft = this.store.saveProfileDraft(
        cleanDraft(record.draft),
        this.draftRevisions.get(id) ?? null,
      );
      this.draftRevisions.set(id, draft.revision);
      record.draft = { ...record.draft, revision: draft.revision };
      if (record.draft.type === "skill") {
        const refs = record.draft.replaces ?? [];
        const blank = !meaningfulDraft(record.draft);
        let content;
        if (!blank) {
          try {
            content = contentFromDraft(record.draft);
          } catch (cause) {
            record.status = "draft";
            record.message = `草稿已保存 · ${cause instanceof Error ? cause.message : "请补全资料"}`;
            record.dirty = false;
            return true;
          }
        }
        const changes: ProfileStateChange[] = [
          {
            id,
            expectedRevision: this.factRevisions.get(id) ?? null,
            expectedDraft: draft.revision,
            ...(blank
              ? record.fact
                ? {
                    fact: {
                      content: record.fact.content,
                      sources: record.fact.sources,
                      status: "archived",
                    },
                  }
                : {}
              : content
                ? { fact: { content, status: "active" } }
                : {}),
          },
          ...refs.map((ref): ProfileStateChange => {
            const old =
              ref.revision === null ? undefined : this.store.getFact(ref.id, ref.revision);
            return {
              id: ref.id,
              expectedRevision: ref.revision,
              expectedDraft: ref.draftRevision,
              ...(old
                ? { fact: { content: old.content, sources: old.sources, status: "archived" } }
                : {}),
            };
          }),
        ];
        const results = this.store.restoreProfileStates(changes);
        for (const [index, change] of changes.entries()) {
          const saved = results[index]!;
          if (saved.fact) this.factRevisions.set(change.id, saved.fact.revision);
          this.draftRevisions.delete(change.id);
          const target = this.records.get(change.id);
          if (target) {
            if (saved.fact) target.fact = saved.fact;
            target.deleted = index !== 0 || blank;
            target.dirty = false;
            target.status = "saved";
            target.message = blank ? "已清空" : "已保存";
          }
        }
        delete record.draft.replaces;
        if (record.fact) record.draft.target = { id, revision: record.fact.revision };
        return true;
      }
      if (record.draft.type === "personal" && !record.draft.fields.value?.trim() && record.fact) {
        const saved = this.store.applyProfileChange({
          id,
          expectedRevision: this.factRevisions.get(id) ?? record.fact.revision,
          content: record.fact.content,
          status: "archived",
          sources: record.fact.sources,
          draft: { id, revision: draft.revision },
        });
        this.factRevisions.set(id, saved.revision);
        this.draftRevisions.delete(id);
        record.fact = saved;
        record.deleted = true;
        record.dirty = false;
        record.status = "saved";
        record.message = "已清空";
        return true;
      }
      let content;
      try {
        content = contentFromDraft(record.draft);
      } catch (cause) {
        record.status = "draft";
        record.message = `草稿已保存 · ${cause instanceof Error ? cause.message : "请补全资料"}`;
        record.dirty = false;
        return true;
      }
      const expected = this.factRevisions.get(id) ?? record.draft.target?.revision ?? null;
      const latest = this.store.getFact(id);
      if ((latest?.revision ?? null) !== expected)
        throw new Error("资料已变更，本地编辑已保留；请核对最新修订");
      if (
        latest?.status === "active" &&
        JSON.stringify(latest.content) === JSON.stringify(content)
      ) {
        this.clearDraft(id);
        record.fact = latest;
      } else {
        const saved = this.store.applyProfileChange({
          id,
          expectedRevision: expected,
          content,
          status: "active",
          draft: { id, revision: draft.revision },
        });
        record.fact = saved;
        this.factRevisions.set(id, saved.revision);
        this.draftRevisions.delete(id);
      }
      record.draft.target = { id, revision: record.fact.revision };
      record.deleted = false;
      record.dirty = false;
      record.status = "saved";
      record.message = "已保存";
      return true;
    } catch (cause) {
      record.status = "error";
      record.message = `保存失败 · ${cause instanceof Error ? cause.message : "输入已保留"}`;
      this.lastError = record.message;
      return false;
    }
  }
  flush(): boolean {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.lastError = "";
    let success = true;
    for (const record of this.records.values())
      if (record.dirty && !record.deleted) success = this.persist(record) && success;
    this.finishGroup();
    this.notify();
    return success;
  }
  remove(id: string): boolean {
    if (!this.flush()) return false;
    const record = this.records.get(id);
    if (!record) return false;
    const before = snapshot(record);
    try {
      const result = this.store.restoreProfileState({
        id,
        expectedRevision: this.factRevisions.get(id) ?? null,
        expectedDraft: this.draftRevisions.get(id) ?? null,
        ...(record.fact?.status === "active"
          ? {
              fact: {
                content: record.fact.content,
                sources: record.fact.sources,
                status: "archived",
              },
            }
          : {}),
      });
      if (result.fact) {
        record.fact = result.fact;
        this.factRevisions.set(id, result.fact.revision);
      }
      this.draftRevisions.delete(id);
      record.deleted = true;
      record.dirty = false;
      this.undoEntries.push({ id, before, after: snapshot(record) });
      this.redoEntries.length = 0;
      this.notify();
      return true;
    } catch (cause) {
      record.message = cause instanceof Error ? cause.message : "删除失败";
      record.status = "error";
      this.lastError = record.message;
      this.notify();
      return false;
    }
  }
  recover(id: string): boolean {
    if (!this.flush()) return false;
    const record = this.records.get(id);
    if (!record?.fact || !record.deleted) return false;
    const before = snapshot(record);
    if (
      !this.restore(id, { ...before, deleted: false, fact: { ...record.fact, status: "active" } })
    )
      return false;
    this.undoEntries.push({ id, before, after: snapshot(this.records.get(id)!) });
    this.redoEntries.length = 0;
    return true;
  }
  useLatest(id: string): boolean {
    const record = this.records.get(id);
    const latest = this.store.getFact(id);
    if (!record || !latest) return false;
    this.finishGroup();
    const before = snapshot(record);
    const related = (record.draft.replaces ?? []).flatMap((ref): HistoryEntry[] => {
      const member = this.records.get(ref.id);
      return member ? [{ id: ref.id, before: snapshot(member) }] : [];
    });
    try {
      this.store.restoreProfileState({
        id,
        expectedRevision: latest.revision,
        expectedDraft: this.draftRevisions.get(id) ?? null,
      });
      this.draftRevisions.delete(id);
      this.factRevisions.set(id, latest.revision);
      const updated: ProfileRecord = {
        draft: draftFromFact(latest),
        fact: latest,
        deleted: latest.status === "archived",
        dirty: false,
        status: "saved",
        message: "已读取最新修订",
      };
      this.records.set(id, updated);
      for (const entry of related) {
        const member = this.records.get(entry.id)!;
        member.deleted = member.fact?.status === "archived";
        entry.after = snapshot(member);
      }
      this.undoEntries.push({ id, before, after: snapshot(updated), related });
      this.redoEntries.length = 0;
      this.lastError = "";
      this.notify();
      return true;
    } catch (cause) {
      this.lastError = cause instanceof Error ? cause.message : "读取最新修订失败";
      this.notify();
      return false;
    }
  }
  private restore(
    id: string,
    state: Snapshot | undefined,
    related: { id: string; state: Snapshot | undefined }[] = [],
  ): boolean {
    try {
      const preparations = [...related, { id, state }].map(({ id, state }) => {
        const current = this.records.get(id);
        const actual = this.store.getFact(id);
        const expected = this.factRevisions.get(id) ?? null;
        if ((actual?.revision ?? null) !== expected)
          throw new Error("资料已变更，本次撤销／重做未覆盖新修订");
        const restored = state ? structuredClone(state) : undefined;
        const asFact =
          restored?.fact &&
          JSON.stringify(cleanDraft(restored.draft).fields) ===
            JSON.stringify(draftFromFact(restored.fact).fields) &&
          JSON.stringify(cleanDraft(restored.draft).items) ===
            JSON.stringify(draftFromFact(restored.fact).items);
        const draft =
          restored && !restored.deleted && !asFact && meaningfulDraft(restored.draft)
            ? cleanDraft(restored.draft)
            : undefined;
        const desired = state?.fact
          ? {
              content: state.fact.content,
              sources: state.fact.sources,
              status: state.fact.status,
            }
          : actual?.status === "active"
            ? { content: actual.content, sources: actual.sources, status: "archived" as const }
            : undefined;
        const change: ProfileStateChange = {
          id,
          expectedRevision: expected,
          expectedDraft: this.draftRevisions.get(id) ?? null,
          ...(desired ? { fact: desired } : {}),
          ...(draft ? { draft } : {}),
        };
        return { id, current, restored, change };
      });
      for (const { change } of preparations)
        if (change.draft?.replaces)
          change.draft.replaces = change.draft.replaces.map((ref) => {
            const related = preparations.find((entry) => entry.id === ref.id)?.change;
            const revision = related?.expectedRevision ?? this.factRevisions.get(ref.id) ?? null;
            return {
              id: ref.id,
              revision: related?.fact ? (revision ?? 0) + 1 : revision,
              draftRevision: related
                ? related.draft
                  ? (related.expectedDraft ?? 0) + 1
                  : null
                : (this.draftRevisions.get(ref.id) ?? null),
            };
          });
      const results = this.store.restoreProfileStates(preparations.map((entry) => entry.change));
      for (const [index, { id, current, restored }] of preparations.entries()) {
        const result = results[index]!;
        if (result.fact) this.factRevisions.set(id, result.fact.revision);
        if (result.draft) this.draftRevisions.set(id, result.draft.revision);
        else this.draftRevisions.delete(id);
        if (!restored || restored.deleted) {
          if (current)
            this.records.set(id, {
              ...current,
              ...restored,
              ...(result.fact ? { fact: result.fact } : {}),
              ...(result.draft ? { draft: result.draft } : {}),
              deleted: true,
              dirty: false,
            });
        } else {
          const record: ProfileRecord = {
            ...restored,
            draft: result.draft ?? restored.draft,
            ...(result.fact ? { fact: result.fact } : {}),
            dirty: false,
            status: result.draft ? "draft" : "saved",
            message: result.draft ? "草稿已恢复" : "已恢复",
          };
          if (result.fact) record.draft.target = { id, revision: result.fact.revision };
          this.records.set(id, record);
        }
      }
      this.lastError = "";
      this.notify();
      return true;
    } catch (cause) {
      this.lastError = cause instanceof Error ? cause.message : "撤销／重做失败";
      this.notify();
      return false;
    }
  }
  undo(): string | undefined {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.finishGroup();
    const entry = this.undoEntries.at(-1);
    if (
      !entry ||
      !this.restore(
        entry.id,
        entry.before,
        entry.related?.map((item) => ({ id: item.id, state: item.before })),
      )
    )
      return undefined;
    this.undoEntries.pop();
    this.redoEntries.push(entry);
    return entry.id;
  }
  redo(): string | undefined {
    if (this.pending) this.flush();
    const entry = this.redoEntries.at(-1);
    if (
      !entry ||
      !this.restore(
        entry.id,
        entry.after,
        entry.related?.map((item) => ({ id: item.id, state: item.after })),
      )
    )
      return undefined;
    this.redoEntries.pop();
    this.undoEntries.push(entry);
    return entry.id;
  }
  get canUndo(): boolean {
    return Boolean(this.pending || this.undoEntries.length);
  }
  get canRedo(): boolean {
    return Boolean(this.redoEntries.length);
  }
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
  }
}
