import { test, expect } from "vite-plus/test";
import { Store, Entries, Imports } from "../src/index.js";
test("导入先形成草稿，重复确认幂等，合并冲突整体回滚", () => {
  const store = new Store(":memory:");
  const entries = new Entries(store);
  const imports = new Imports(store, entries);
  try {
    const doc = imports.create(
      "前端.md",
      "## 项目经历\n### 商城\n实现订单流程\n### 管理后台\n开发权限模块",
    );
    expect(entries.list()).toHaveLength(0);
    expect(doc.drafts).toHaveLength(2);
    const decisions = doc.drafts.map((content, index) => ({ index, action: "create", content }));
    imports.confirm(doc.id, decisions);
    imports.confirm(doc.id, decisions);
    expect(entries.list()).toHaveLength(2);
    expect(imports.create("副本.md", doc.text).id).toBe(doc.id);
    const existing = entries.list()[0]!;
    const another = imports.create("全栈.md", "### 商城\n补充接口工作\n### 其他\n更多经历");
    expect(() =>
      imports.confirm(another.id, [
        { index: 1, action: "create", content: another.drafts[1] },
        {
          index: 0,
          action: "merge",
          entryId: existing.id,
          baseRevisionId: "stale",
          content: another.drafts[0],
        },
      ]),
    ).toThrow();
    expect(entries.list()).toHaveLength(2);
  } finally {
    store.close();
  }
});
