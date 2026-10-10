import { expect, test } from "vite-plus/test";
import { Store, Entries, Resumes, Proposals } from "../src/index.js";

test("multi-role updates preserve expressions, check both bases and roll back the batch", () => {
  const store = new Store(":memory:");
  const entries = new Entries(store);
  const resumes = new Resumes(store, entries);
  const proposals = new Proposals(store, entries, resumes);
  const entry = entries.create({ kind: "project", title: "商城", body: "完成支付" });
  const create = (role: string) =>
    resumes.create({
      title: role,
      targetRole: role,
      jd: "",
      blocks: [
        {
          id: role === "前端" ? "front" : "full",
          entryId: entry.id,
          revisionId: entry.revisionId,
          expression: role + "：完成支付",
          visible: true,
        },
      ],
    });
  const front = create("前端");
  const full = create("全栈");
  const updated = entries.save(entry.id, {
    baseRevisionId: entry.revisionId,
    content: { ...entry.revision.content, body: "支付耗时降低 20%" },
  });
  expect(resumes.get(front.id).outdatedBlockIds).toEqual(["front"]);
  const pending = proposals.sync([front.id, full.id]);
  expect(pending).toHaveLength(2);
  const changed = resumes.save(full.id, {
    baseRevisionId: full.revisionId,
    content: { ...full.revision.content, title: "全栈二稿" },
  });
  expect(() => proposals.accept(pending.map((p) => ({ id: p.id })))).toThrow("重新比较");
  expect(resumes.get(front.id).revisionId).toBe(front.revisionId);
  expect(proposals.get(pending[0]!.id).status).toBe("pending");
  const fresh = proposals.sync([front.id, full.id]);
  proposals.accept(fresh.map((p) => ({ id: p.id })));
  expect(resumes.get(front.id).revision.content.blocks[0]?.expression).toBe("前端：完成支付");
  expect(resumes.get(full.id).revision.content.blocks[0]?.expression).toBe("全栈：完成支付");
  expect(resumes.get(front.id).outdatedBlockIds).toEqual([]);
  expect(resumes.revision(front.revisionId).content.blocks[0]?.revisionId).toBe(entry.revisionId);
  entries.archive(entry.id, true, updated.revisionId);
  expect(entries.get(entry.id).usedBy).toHaveLength(2);
  resumes.restore(full.id, changed.revisionId, resumes.get(full.id).revisionId);
  expect(resumes.get(full.id).outdatedBlockIds).toHaveLength(1);
  const retry = proposals.sync([full.id]);
  entries.save(entry.id, {
    baseRevisionId: updated.revisionId,
    content: { ...updated.revision.content, body: "新事实" },
  });
  expect(() => proposals.accept(retry.map((p) => ({ id: p.id })))).toThrow("重新比较");
  const current = entries.get(entry.id);
  const dated = resumes.create({
    title: "时间调整",
    targetRole: "前端",
    jd: "",
    blocks: [
      {
        id: "dated",
        entryId: entry.id,
        revisionId: current.revisionId,
        expression: "定制岗位表达",
        visible: true,
      },
    ],
  });
  entries.save(entry.id, {
    baseRevisionId: current.revisionId,
    content: { ...current.revision.content, fields: { 开始时间: "2024.01" } },
  });
  expect(proposals.sync([dated.id])[0]?.needsReview).toBe(true);
  store.close();
});
