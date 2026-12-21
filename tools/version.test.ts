import { expect, it } from "vite-plus/test";
import { checkHistory, prepareVersion } from "./version.ts";

const history = "# 更新记录\n\n## 待发布\n\n- 支持导出\n\n## 0.9.9\n\n- 支持导入\n";
it.each([
  ["major", "1.0.0"],
  ["minor", "0.10.0"],
  ["patch", "0.9.10"],
])("按 %s 递增版本并保留历史", (change, target) => {
  const next = prepareVersion("0.9.9", change, history, "2026-12-21");
  expect(next.version).toEqual(target);
  expect(next.history).toBe(history.replace("待发布", target + " · 2026-12-21"));
});
it("拒绝缺失、空白、重复、乱序和不一致的条目", () => {
  expect(() =>
    prepareVersion("0.9.9", "patch", history.slice(history.indexOf("## 0.")), "2026-12-21"),
  ).toThrow();
  for (const bad of [
    history.replace("- 支持导出", ""),
    history + "## 0.9.9\n- 重复",
    history + "## 0.10.1\n- 乱序",
    history.replace("0.9.9", "0.9.8"),
  ]) {
    expect(() => checkHistory("0.9.9", bad)).toThrow();
  }
});
