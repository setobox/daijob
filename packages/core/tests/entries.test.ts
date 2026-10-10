import { test, expect } from "vite-plus/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Entries, Store } from "../src/index.js";

test("资料独立版本、草稿、冲突、归档和重启恢复", () => {
  const dir = mkdtempSync(join(tmpdir(), "daijob-core-"));
  let store = new Store(join(dir, "test.sqlite"));
  try {
    let entries = new Entries(store);
    const first = entries.create({
      kind: "project",
      title: "商城小程序",
      body: "独立开发支付流程",
    });
    entries.saveDraft(first.id, {
      baseRevisionId: first.revisionId,
      content: { ...first.revision.content, body: "新的草稿" },
    });
    expect(entries.get(first.id).revision.content.body).toBe("独立开发支付流程");
    const second = entries.save(first.id, {
      baseRevisionId: first.revisionId,
      content: { ...first.revision.content, body: "独立开发支付和退款流程" },
    });
    expect(entries.get(first.id).draft).toBeNull();
    expect(() =>
      entries.save(first.id, { baseRevisionId: first.revisionId, content: first.revision.content }),
    ).toThrow("重新比较");
    expect(entries.revision(first.revisionId).content.body).toBe("独立开发支付流程");
    expect(
      entries.save(first.id, {
        baseRevisionId: second.revisionId,
        content: second.revision.content,
      }).revisionId,
    ).toBe(second.revisionId);
    const restored = entries.restore(first.id, first.revisionId, second.revisionId);
    expect(restored.revision.number).toBe(3);
    expect(entries.history(first.id)).toHaveLength(3);
    expect(() => store.put("entry-revision", first.revisionId, first.revision)).toThrow(
      "Immutable",
    );
    entries.archive(first.id, true, restored.revisionId);
    expect(entries.list()).toHaveLength(0);
    expect(store.passages()).toHaveLength(0);
    store.close();
    store = new Store(join(dir, "test.sqlite"));
    entries = new Entries(store);
    expect(entries.list(true)[0]?.revision.content.body).toBe(first.revision.content.body);
    entries.archive(first.id, false, restored.revisionId);
    expect(store.passages().length).toBeGreaterThan(0);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
