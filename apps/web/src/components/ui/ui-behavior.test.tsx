// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { Button } from "./button.tsx";
import { Dialog, DialogClose } from "./dialog.tsx";
import { Select } from "./select.tsx";
import { TagInput } from "./tag-input.tsx";
import { ToastViewport, showUndo } from "./toast.tsx";
import { TooltipProvider } from "./tooltip.tsx";
beforeEach(() => {
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), {
      matches: false,
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function Tags({ initial = [] }: { initial?: string[] }) {
  const [value, setValue] = useState(initial);
  return (
    <TooltipProvider>
      <TagInput aria-label="标签" value={value} onValueChange={setValue} />
      <button>下一个</button>
    </TooltipProvider>
  );
}
it("输入法确认候选词时不提交，组合结束后可回车或逗号添加", async () => {
  const user = userEvent.setup();
  render(<Tags />);
  const input = screen.getByRole("textbox");
  await user.click(input);
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: "设计" } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(screen.queryByRole("button", { name: "移除设计" })).toBeNull();
  expect(input).toHaveProperty("value", "设计");
  fireEvent.compositionEnd(input);
  await user.keyboard("{Enter}研究,");
  expect(screen.getByRole("button", { name: "移除设计" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "移除研究" })).toBeTruthy();
});
it("粘贴多种分隔符的标签会去空白去重，空输入退格移除最后一个", async () => {
  const user = userEvent.setup();
  render(<Tags initial={["交互"]} />);
  await user.click(screen.getByRole("textbox"));
  await user.paste(" 交互 ， 原型 ,原型\n 体验 \t ");
  expect(screen.getAllByRole("button", { name: /^移除/ })).toHaveLength(3);
  await user.keyboard("{Backspace}");
  expect(screen.queryByRole("button", { name: "移除体验" })).toBeNull();
});
it("单个标签最多 40 个字符，整组最多 40 个", async () => {
  const user = userEvent.setup();
  render(<Tags initial={Array.from({ length: 39 }, (_, i) => String(i))} />);
  await user.click(screen.getByRole("textbox"));
  const exact = "界".repeat(40);
  await user.paste(exact + "超," + exact + ",溢出");
  expect(screen.getAllByRole("button", { name: /^移除/ })).toHaveLength(40);
  expect(screen.getByRole("button", { name: "移除" + exact })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "移除溢出" })).toBeNull();
});
it("失焦时提交未完成的标签", async () => {
  const user = userEvent.setup();
  render(<Tags />);
  await user.type(screen.getByRole("textbox"), " 研究 ");
  await user.tab();
  expect(screen.getByRole("button", { name: "移除研究" })).toBeTruthy();
});
it("对话框循环约束 Tab 焦点，Esc 关闭后归还触发按钮", async () => {
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <Dialog trigger={<button>打开</button>} title="编辑" footer={<DialogClose>完成</DialogClose>}>
        <input aria-label="名称" />
      </Dialog>
      <button>外部</button>
    </TooltipProvider>,
  );
  const trigger = screen.getByRole("button", { name: "打开" });
  await user.click(trigger);
  const modal = screen.getByRole("dialog");
  expect(document.activeElement).toBe(within(modal).getByRole("textbox", { name: "名称" }));
  const first = within(modal).getByRole("button", { name: "关闭对话框" });
  const last = within(modal).getByRole("button", { name: "完成" });
  last.focus();
  await user.tab();
  expect(document.activeElement).toBe(first);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(last);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});
it("对话框没有可输入的控件时将焦点放在主要操作", async () => {
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <Dialog
        trigger={<Button>查看</Button>}
        title="预览"
        footer={
          <>
            <DialogClose>取消</DialogClose>
            <Button data-dialog-primary>确认</Button>
          </>
        }
      >
        <input aria-label="只读来源" disabled />
      </Dialog>
    </TooltipProvider>,
  );
  await user.click(screen.getByRole("button", { name: "查看" }));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "确认" }));
});
it("使用方向键与回车选择选项，跳过禁用项", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  render(
    <Select
      aria-label="岗位"
      options={[
        { value: "a", label: "设计" },
        { value: "b", label: "停售", disabled: true },
        { value: "c", label: "开发" },
      ]}
      onValueChange={change}
    />,
  );
  const trigger = screen.getByRole("combobox");
  trigger.focus();
  await user.keyboard("{ArrowDown}");
  await waitFor(() => expect(document.activeElement?.textContent).toBe("设计"));
  await user.keyboard("{ArrowDown}");
  await waitFor(() => expect(document.activeElement?.textContent).toBe("开发"));
  await user.keyboard("{Enter}");
  expect(change).toHaveBeenCalledWith("c");
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});
it("可撤销通知的按钮执行回调", async () => {
  const user = userEvent.setup();
  const undo = vi.fn();
  render(<ToastViewport />);
  act(() => {
    showUndo("已移除", undo);
  });
  const button = await screen.findByRole("button", { name: "撤销" });
  button.focus();
  await user.keyboard("{Enter}");
  expect(undo).toHaveBeenCalledTimes(1);
});
it("加载中的按钮阻止重复提交，复用为链接时也阻止激活", async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(
    <>
      <Button loading onClick={action}>
        加载
      </Button>
      <Button asChild loading>
        <a href="#preview" onClick={action}>
          预览
        </a>
      </Button>
    </>,
  );
  const submit = screen.getByRole("button", { name: "加载" });
  const link = screen.getByRole("link", { name: "预览" });
  for (const control of [submit, link]) {
    expect(within(control).getByRole("status").closest('[aria-hidden="true"]')).toBeNull();
  }
  expect(submit.getAttribute("aria-busy")).toBe("true");
  expect(link.getAttribute("aria-disabled")).toBe("true");
  await user.click(submit);
  await user.click(link);
  link.focus();
  await user.keyboard("{Enter}");
  expect(action).not.toHaveBeenCalled();
});
