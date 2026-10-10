import { test, expect } from "vite-plus/test";
import { Store, Entries, Resumes, Retrieval } from "../src/index.js";
test("Chinese short words, archived sources and pinned revisions stay isolated", async () => {
  const store = new Store(":memory:");
  const entries = new Entries(store);
  const resumes = new Resumes(store, entries);
  const rag = new Retrieval(store, entries, resumes, () => null);
  const old = entries.create({
    kind: "project",
    title: "小程序",
    body: "支付接口优化与购物车设计",
  });
  entries.create({ kind: "other", title: "旅行", body: "旅行摄影和手工制作" });
  const resume = resumes.create({
    title: "前端",
    targetRole: "前端",
    jd: "需要熟悉支付风控",
    blocks: [
      {
        id: "b",
        entryId: old.id,
        revisionId: old.revisionId,
        expression: "支付设计",
        visible: true,
      },
    ],
  });
  expect((await rag.search("支付")).passages.map((p) => p.sourceId)).toEqual([old.id]);
  expect((await rag.search("航天动力")).passages).toHaveLength(0);
  const latest = entries.save(old.id, {
    baseRevisionId: old.revisionId,
    content: { ...old.revision.content, body: "退款接口" },
  });
  expect((await rag.search("支付")).passages).toHaveLength(0);
  const pinned = await rag.search("支付", { resumeId: resume.id });
  expect(pinned.passages.some((p) => p.revisionId === old.revisionId)).toBe(true);
  expect(pinned.passages.some((p) => p.kind === "jd")).toBe(true);
  entries.archive(old.id, true, latest.revisionId);
  expect((await rag.search("退款")).passages).toHaveLength(0);
  store.close();
});
test("hybrid RRF, vector invalidation and unavailable embeddings fall back truthfully", async () => {
  const store = new Store(":memory:");
  const entries = new Entries(store);
  const resumes = new Resumes(store, entries);
  const old = entries.create({ kind: "project", title: "商城", body: "性能优化" });
  let fail = false;
  const rag = new Retrieval(store, entries, resumes, () => ({
    signature: "test",
    async embed(texts) {
      if (fail) throw new Error("offline");
      return texts.map(() => [1, 0]);
    },
  }));
  await rag.index(new AbortController().signal);
  expect((await rag.search("速度")).mode).toBe("hybrid");
  expect((await rag.search("速度")).passages).toHaveLength(1);
  entries.save(old.id, {
    baseRevisionId: old.revisionId,
    content: { ...old.revision.content, body: "退款" },
  });
  expect(store.db.prepare("SELECT * FROM vectors").all()).toHaveLength(0);
  fail = true;
  const fallback = await rag.search("退款");
  expect(fallback.mode).toBe("keyword");
  expect(fallback.notice).toContain("暂不可用");
  store.close();
});
