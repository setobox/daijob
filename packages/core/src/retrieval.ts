import type { WorkspaceStore } from "./ports.js";

import { Entries, chunkEntry } from "./entries.js";
import { Resumes } from "./resumes.js";
import { exportSchema, type RetrievedPassage, type SearchResult } from "./contracts.js";
export interface Embedder {
  signature: string;
  embed(texts: string[], signal: AbortSignal): Promise<number[][]>;
}
export interface Reranker {
  active(): boolean;
  rank(
    query: string,
    passages: RetrievedPassage[],
    signal: AbortSignal,
  ): Promise<RetrievedPassage[]>;
}
export interface SearchScope {
  resumeId?: string | undefined;
  snapshotId?: string | undefined;
}
export function tokens(text: string): string[] {
  const clean = text.toLowerCase();
  const terms = [...new Intl.Segmenter("zh", { granularity: "word" }).segment(clean)]
    .filter((x) => x.isWordLike)
    .map((x) => x.segment);
  for (const match of clean.matchAll(/[\u3400-\u9fff]+/gu)) {
    const s = match[0];
    for (let i = 0; i < s.length - 1; i++) terms.push(s.slice(i, i + 2));
  }
  return [...new Set(terms)]
    .filter((t) => t.length > 1 || /[\u3400-\u9fff]/u.test(t))
    .slice(0, 5000);
}
export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    aa += a[i]! ** 2;
    bb += b[i]! ** 2;
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
export class Retrieval {
  constructor(
    readonly store: WorkspaceStore,
    readonly entries: Entries,
    readonly resumes: Resumes,
    readonly embedder: () => Embedder | null,
    readonly reranker?: Reranker,
  ) {}
  passages(scope: SearchScope = {}): RetrievedPassage[] {
    if (scope.snapshotId) {
      const s = this.store.get("export", scope.snapshotId, exportSchema);
      return [
        ...s.entries.flatMap(chunkEntry),
        ...this.jd(s.resumeId, s.resumeRevisionId, s.content.jd),
      ];
    }
    if (scope.resumeId) {
      const r = this.resumes.get(scope.resumeId);
      return [...new Set(r.revision.content.blocks.map((b) => b.revisionId))]
        .flatMap((id) => chunkEntry(this.entries.revision(id)))
        .concat(this.jd(r.id, r.revisionId, r.revision.content.jd));
    }
    return this.store.passages();
  }
  private jd(id: string, revisionId: string, text: string): RetrievedPassage[] {
    return text.trim()
      ? text
          .split(/\n\s*\n/u)
          .flatMap((p) =>
            Array.from({ length: Math.ceil(p.length / 1200) }, (_, i) =>
              p.slice(i * 1200, (i + 1) * 1200),
            ),
          )
          .map((text, position) => ({
            id: `jd:${revisionId}:${position}`,
            sourceId: id,
            revisionId,
            kind: "jd",
            title: "岗位要求（不是个人经历）",
            text,
            position,
          }))
      : [];
  }
  async index(signal: AbortSignal) {
    const provider = this.embedder();
    if (!provider) return;
    const all = this.store.passages();
    const indexed = this.store.vectors(provider.signature);
    const missing = all.filter((p) => !indexed.has(p.id));
    for (let i = 0; i < missing.length; i += 16) {
      signal.throwIfAborted();
      const batch = missing.slice(i, i + 16);
      const vectors = await provider.embed(
        batch.map((p) => p.text),
        signal,
      );
      signal.throwIfAborted();
      this.store.saveVectors(provider.signature, batch, vectors);
    }
  }
  async search(
    query: string,
    scope: SearchScope = {},
    signal = AbortSignal.timeout(30000),
  ): Promise<SearchResult> {
    signal.throwIfAborted();
    const all = this.passages(scope);
    const terms = tokens(query).slice(0, 40);
    const candidates = new Map<string, number>();
    // FTS uses pre-segmented Chinese words; pinned history is scored from its immutable passages below.
    const lexical = all
      .map((p) => ({
        p,
        score: terms.reduce((n, t) => n + (p.text.toLowerCase().includes(t) ? 1 : 0), 0),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map((x) => x.p);
    if (!scope.resumeId && !scope.snapshotId && terms.length) {
      const order = new Map(this.store.keywordIds(terms).map((id, i) => [id, i]));
      lexical.sort((a, b) => (order.get(a.id) ?? 100) - (order.get(b.id) ?? 100));
    }
    const fuse = (list: RetrievedPassage[]) =>
      list.forEach((p, i) => candidates.set(p.id, (candidates.get(p.id) ?? 0) + 1 / (60 + i + 1)));
    fuse(lexical);
    let mode: SearchResult["mode"] = "keyword";
    let notice: string | undefined;
    const provider = this.embedder();
    if (provider) {
      try {
        const [q] = await provider.embed([query], signal);
        if (!q) throw new Error("missing embedding");
        const vectors = this.store.vectors(provider.signature);
        if (scope.resumeId || scope.snapshotId) {
          const missing = all.filter((p) => !vectors.has(p.id));
          for (let i = 0; i < missing.length; i += 16) {
            const batch = missing.slice(i, i + 16);
            const result = await provider.embed(
              batch.map((p) => p.text),
              signal,
            );
            batch.forEach((p, j) => {
              if (result[j]) vectors.set(p.id, result[j]);
            });
          }
        }
        const semantic = all
          .map((p) => ({ p, score: cosine(q, vectors.get(p.id) ?? []) }))
          .filter((x) => x.score > 0.25)
          .sort((a, b) => b.score - a.score)
          .slice(0, 20)
          .map((x) => x.p);
        if (vectors.size) {
          fuse(semantic);
          mode = "hybrid";
        } else notice = "向量索引正在准备，本次使用关键词检索。";
      } catch {
        signal.throwIfAborted();
        notice = "Embedding 暂不可用，本次使用关键词检索。";
      }
    }
    const seen = new Set<string>();
    let selected = [...candidates]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => all.find((p) => p.id === id)!)
      .filter((p) => {
        const key = `${p.kind}:${p.text}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 20);
    let reranked = false;
    if (this.reranker?.active() && selected.length) {
      try {
        selected = await this.reranker.rank(query, selected, signal);
        reranked = true;
      } catch {
        signal.throwIfAborted();
        notice = [notice, "此次未完成 Jev 重排，已使用基础检索结果。"].filter(Boolean).join(" ");
      }
    }
    signal.throwIfAborted();
    return { passages: selected.slice(0, 8), mode, reranked, ...(notice ? { notice } : {}) };
  }
}
