// @vitest-environment jsdom
import type { FactLibrary, ImportReviewView } from "@daijob/core/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { TooltipProvider } from "../../components/ui/tooltip.tsx";
import { ReviewWorkspace } from "./review-workspace.tsx";

const library: FactLibrary = {
  entries: [],
  personalFields: [],
  skillLevels: [],
  types: [
    {
      type: "skill",
      label: "专业技能",
      fields: [{ key: "name", label: "技能名称", required: true }],
    },
  ],
};
const view: ImportReviewView = {
  documents: [{ id: "source", name: "履历.txt", text: "Vue TypeScript Webpack" }],
  revision: 1,
  progress: { status: "ready", count: 3 },
  submitted: false,
  manual: false,
  canRetry: false,
  questions: [],
  suggestions: ["Vue", "TypeScript", "Webpack"].map((title, i) => {
    const start = i === 0 ? 0 : i === 1 ? 4 : 15;
    return {
      title,
      id: title,
      draft: { type: "skill", fields: { name: title }, items: {} },
      citations: [
        { source: { id: "source", revision: 1 }, start, end: start + title.length, quote: title },
      ],
      candidateCount: 1,
      duplicates: [],
    };
  }),
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function mount(data = view) {
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  const save = vi.fn();
  render(
    <MemoryRouter>
      <TooltipProvider>
        <ReviewWorkspace view={data} library={library} save={save} error="" isSaving={false} />
      </TooltipProvider>
    </MemoryRouter>,
  );
  return save;
}
const key = (value: string, extra?: KeyboardEventInit) =>
  fireEvent.keyDown(document.body, { key: value, ...extra });

it("J/K 切换事实和来源高亮，A/R 更新计数，输入法组合态不处理快捷键", () => {
  const save = mount();
  expect(screen.getByRole("button", { name: "确认入库（0）" }).hasAttribute("disabled")).toBe(true);
  key("j");
  expect(screen.getByText("TypeScript", { selector: "mark" })).toBeTruthy();
  key("a", { isComposing: true });
  expect(screen.getByText("待核对 3 · 已接受 0 · 已拒绝 0")).toBeTruthy();
  key("a");
  key("k");
  expect(screen.getByText("Vue", { selector: "mark" })).toBeTruthy();
  key("r");
  expect(screen.getByText("待核对 1 · 已接受 1 · 已拒绝 1")).toBeTruthy();
  expect(screen.getByRole("button", { name: "确认入库（1）" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "全部接受" }));
  fireEvent.click(screen.getByRole("button", { name: "确认入库（2）" }));
  expect(save).toHaveBeenCalledWith({
    revision: 1,
    acknowledged: false,
    decisions: [
      { id: "TypeScript", action: "accept" },
      { id: "Vue", action: "reject" },
      { id: "Webpack", action: "accept" },
    ],
  });
});

it("全部接受保留重复项待核对，明确合并才计入已接受", () => {
  const first = view.suggestions[0];
  if (!first) throw new Error("缺少重复项测试资料");
  mount({
    ...view,
    suggestions: [
      {
        ...first,
        duplicates: [{ id: "existing", title: "Vue", draft: first.draft, merged: first.draft }],
      },
      ...view.suggestions.slice(1),
    ],
  });
  fireEvent.click(screen.getByRole("button", { name: "全部接受" }));
  expect(screen.getByText("待核对 1 · 已接受 2 · 已拒绝 0")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^合并$/ }));
  expect(screen.getByRole("button", { name: "确认入库（3）" }).hasAttribute("disabled")).toBe(
    false,
  );
});
