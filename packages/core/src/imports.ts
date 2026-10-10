import type { WorkspaceStore } from "./ports.js";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  entryContentSchema,
  importSchema,
  type EntryContent,
  type ImportDocument,
} from "./contracts.js";
import { Entries } from "./entries.js";
import { now, DomainError, same, conflict } from "./domain.js";

export function splitDocument(text: string, fileName: string): EntryContent[] {
  const result: EntryContent[] = [];
  let kind: EntryContent["kind"] = "other";
  let title = "";
  let lines: string[] = [];
  const classify = (name: string): EntryContent["kind"] | undefined => {
    if (/项目/u.test(name)) return "project";
    if (/工作|任职/u.test(name)) return "work";
    if (/技能|技术栈/u.test(name)) return "skill";
    if (/教育|学历/u.test(name)) return "education";
    if (/基本|联系|个人信息/u.test(name)) return "basic";
    return undefined;
  };
  const flush = () => {
    const body = lines.join("\n").trim();
    if (body || title)
      result.push(
        entryContentSchema.parse({ kind, title: title || fileName.replace(/\.[^.]+$/u, ""), body }),
      );
    lines = [];
    title = "";
  };
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    const heading = line.match(/^#{1,4}\s+(.+)$/u);
    if (heading?.[1]) {
      flush();
      const next = classify(heading[1]);
      if (next) kind = next;
      title = heading[1].trim();
    } else lines.push(line);
  }
  flush();
  return result.filter((item) => item.body.trim()).slice(0, 100);
}
export const importDecisionSchema = z.array(
  z.strictObject({
    index: z.number().int().nonnegative(),
    action: z.enum(["create", "merge", "skip"]),
    entryId: z.string().optional(),
    baseRevisionId: z.string().optional(),
    content: entryContentSchema,
  }),
);
export class Imports {
  constructor(
    readonly store: WorkspaceStore,
    readonly entries: Entries,
  ) {}
  create(fileName: string, text: string): ImportDocument {
    const hash = createHash("sha256").update(text).digest("hex");
    const existing = this.store.list("import", importSchema).find((x) => x.hash === hash);
    if (existing) return existing;
    const doc = importSchema.parse({
      id: randomUUID(),
      hash,
      fileName,
      text,
      createdAt: now(),
      drafts: splitDocument(text, fileName),
      decisions: {},
    });
    if (!doc.drafts.length) throw new DomainError("文件未包含可导入的文字。");
    this.store.put("import", doc.id, doc);
    return doc;
  }
  get(id: string) {
    return this.store.get("import", id, importSchema);
  }
  replaceDrafts(id: string, drafts: unknown, base: ImportDocument) {
    const next = z.array(entryContentSchema).min(1).max(100).parse(drafts);
    const current = this.get(id);
    if (!same(current, base) || Object.keys(current.decisions).length) conflict();
    const result = { ...current, drafts: next };
    this.store.put("import", id, result);
    return result;
  }
  confirm(id: string, input: unknown) {
    const decisions = importDecisionSchema.parse(input);
    return this.store.transaction(() => {
      const doc = this.get(id);
      for (const decision of decisions) {
        if (doc.decisions[String(decision.index)]) continue;
        if (!doc.drafts[decision.index]) throw new DomainError("导入条目不存在。");
        const source = {
          kind: "import" as const,
          label: doc.fileName,
          documentId: id,
          excerpt: doc.text.slice(0, 80000),
        };
        if (decision.action === "skip") doc.decisions[String(decision.index)] = "skipped";
        else if (decision.action === "merge") {
          if (!decision.entryId || !decision.baseRevisionId)
            throw new DomainError("合并需要选择已有资料及版本。");
          this.entries.save(decision.entryId, {
            baseRevisionId: decision.baseRevisionId,
            content: decision.content,
            summary: `合并导入 ${doc.fileName}`,
            source,
          });
          doc.decisions[String(decision.index)] = decision.entryId;
        } else
          doc.decisions[String(decision.index)] = this.entries.create(decision.content, source).id;
      }
      this.store.put("import", id, doc);
      return doc;
    });
  }
}
