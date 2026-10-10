import type { WorkspaceStore } from "./ports.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  resumeContentSchema,
  resumeRevisionSchema,
  resumeSchema,
  proposalSchema,
  proposalInputSchema,
  acceptProposalsSchema,
  type ResumeView,
  type ChangeProposal,
} from "./contracts.js";
import { Entries } from "./entries.js";
import { conflict, DomainError, now, same } from "./domain.js";

export class Resumes {
  constructor(
    readonly store: WorkspaceStore,
    readonly entries: Entries,
  ) {}
  list() {
    return this.store.list("resume", resumeSchema).map((r) => this.get(r.id));
  }
  get(id: string): ResumeView {
    const resume = this.store.get("resume", id, resumeSchema);
    const revision = this.revision(resume.revisionId);
    return {
      ...resume,
      revision,
      outdatedBlockIds: revision.content.blocks
        .filter((b) => this.entries.get(b.entryId).revisionId !== b.revisionId)
        .map((b) => b.id),
    };
  }
  revision(id: string) {
    return this.store.get("resume-revision", id, resumeRevisionSchema);
  }
  history(id: string) {
    this.get(id);
    return this.store
      .list("resume-revision", resumeRevisionSchema)
      .filter((r) => r.resumeId === id)
      .sort((a, b) => b.number - a.number);
  }
  private validate(input: unknown) {
    const content = resumeContentSchema.parse(input);
    if (new Set(content.blocks.map((b) => b.id)).size !== content.blocks.length)
      throw new DomainError("内容块标识重复。");
    for (const b of content.blocks)
      if (this.entries.revision(b.revisionId).entryId !== b.entryId)
        throw new DomainError("引用版本与来源资料不匹配。");
    return content;
  }
  create(input: unknown) {
    const content = this.validate(input);
    const id = randomUUID();
    const at = now();
    return this.store.transaction(() => {
      const rev = resumeRevisionSchema.parse({
        id: randomUUID(),
        resumeId: id,
        number: 1,
        content,
        summary: "创建简历",
        createdAt: at,
      });
      this.store.put("resume-revision", rev.id, rev);
      this.store.put("resume", id, { id, revisionId: rev.id, createdAt: at, updatedAt: at });
      return this.get(id);
    });
  }
  save(id: string, input: unknown) {
    const parsed = z
      .strictObject({
        baseRevisionId: z.string(),
        content: resumeContentSchema,
        summary: z.string().max(500).default("编辑简历"),
      })
      .parse(input);
    return this.store.transaction(() => {
      const old = this.get(id);
      if (old.revisionId !== parsed.baseRevisionId) conflict();
      const content = this.validate(parsed.content);
      if (same(old.revision.content, content)) return old;
      const rev = resumeRevisionSchema.parse({
        id: randomUUID(),
        resumeId: id,
        number: old.revision.number + 1,
        content,
        summary: parsed.summary,
        createdAt: now(),
      });
      this.store.put("resume-revision", rev.id, rev);
      this.store.put("resume", id, {
        id,
        revisionId: rev.id,
        createdAt: old.createdAt,
        updatedAt: rev.createdAt,
      });
      return this.get(id);
    });
  }
  restore(id: string, revisionId: string, baseRevisionId: string) {
    const rev = this.revision(revisionId);
    if (rev.resumeId !== id) throw new DomainError("版本不属于当前简历。");
    return this.save(id, {
      baseRevisionId,
      content: rev.content,
      summary: `恢复版本 ${rev.number}`,
    });
  }
}

export class Proposals {
  constructor(
    readonly store: WorkspaceStore,
    readonly entries: Entries,
    readonly resumes: Resumes,
  ) {}
  get(id: string) {
    return this.store.get("proposal", id, proposalSchema);
  }
  list() {
    return this.store.list("proposal", proposalSchema);
  }
  entry(input: unknown) {
    const data = proposalInputSchema.parse(input);
    if (this.entries.get(data.entryId).revisionId !== data.baseRevisionId) conflict();
    const proposal = proposalSchema.parse({
      ...data,
      id: randomUUID(),
      kind: "entry",
      status: "pending",
      createdAt: now(),
    });
    this.store.put("proposal", proposal.id, proposal);
    return proposal;
  }
  sync(ids: string[]) {
    return this.store.transaction(() =>
      ids.flatMap((id) => {
        const resume = this.resumes.get(id);
        return resume.revision.content.blocks
          .filter((b) => resume.outdatedBlockIds.includes(b.id))
          .map((block) => {
            const latest = this.entries.get(block.entryId);
            const before = this.entries.revision(block.revisionId).content;
            const after = latest.revision.content;
            const existing = this.list().find(
              (p) =>
                p.status === "pending" &&
                p.resumeRevisionId === resume.revisionId &&
                p.blockId === block.id &&
                p.targetRevisionId === latest.revisionId,
            );
            if (existing) return existing;
            // A customized expression is preserved for explicit review; full source expressions can follow the source directly.
            const expression = block.expression === before.body ? after.body : block.expression;
            const proposal: ChangeProposal = {
              id: randomUUID(),
              kind: "sync",
              status: "pending",
              createdAt: now(),
              resumeId: id,
              resumeRevisionId: resume.revisionId,
              blockId: block.id,
              entryId: block.entryId,
              baseRevisionId: block.revisionId,
              targetRevisionId: latest.revisionId,
              beforeExpression: block.expression,
              expression,
              needsReview: block.expression !== before.body && !same(before, after),
            };
            this.store.put("proposal", proposal.id, proposal);
            return proposal;
          });
      }),
    );
  }
  reject(id: string) {
    const p = this.get(id);
    if (p.status !== "pending") conflict();
    this.store.put("proposal", id, { ...p, status: "rejected" });
    return this.get(id);
  }
  accept(input: unknown) {
    const choices = acceptProposalsSchema.parse(input);
    if (new Set(choices.map((c) => c.id)).size !== choices.length)
      throw new DomainError("不能重复确认同一提案。");
    return this.store.transaction(() => {
      const changed = new Map<string, ReturnType<Resumes["get"]>>();
      const touched = new Set<string>();
      for (const choice of choices) {
        const p = this.get(choice.id);
        if (p.status !== "pending") conflict();
        if (p.kind === "entry") {
          this.entries.save(p.entryId, {
            baseRevisionId: p.baseRevisionId,
            content: choice.content ?? p.content,
            source: { kind: "agent", label: "确认 AI 建议" },
            summary: "确认修改提案",
          });
        } else {
          if (!p.resumeId || !p.resumeRevisionId || !p.targetRevisionId || !p.blockId)
            throw new DomainError("提案不完整。");
          const key = `${p.resumeId}:${p.blockId}`;
          if (touched.has(key)) conflict();
          touched.add(key);
          const resume = changed.get(p.resumeId) ?? this.resumes.get(p.resumeId);
          if (
            resume.revisionId !== p.resumeRevisionId ||
            this.entries.get(p.entryId).revisionId !== p.targetRevisionId
          )
            conflict();
          const block = resume.revision.content.blocks.find((b) => b.id === p.blockId);
          if (
            !block ||
            block.revisionId !== p.baseRevisionId ||
            block.expression !== p.beforeExpression
          )
            conflict();
          block.revisionId = p.targetRevisionId;
          block.expression = choice.expression ?? p.expression ?? block.expression;
          changed.set(p.resumeId, resume);
        }
        this.store.put("proposal", p.id, { ...p, status: "accepted" });
      }
      for (const [id, resume] of changed)
        this.resumes.save(id, {
          baseRevisionId: resume.revisionId,
          content: resume.revision.content,
          summary: "确认来源资料更新",
        });
      return choices.map((c) => this.get(c.id));
    });
  }
}
