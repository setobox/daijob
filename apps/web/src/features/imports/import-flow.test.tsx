// @vitest-environment jsdom
import type { ImportProgress } from "@daijob/core/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { TooltipProvider } from "../../components/ui/tooltip.tsx";
import { ImportDialog } from "./import-dialog.tsx";
import { ImportOverlay } from "./import-overlay.tsx";
import { useImportFlow } from "./use-import-flow.ts";

const id = "d4e83189-6e9a-4b4f-b508-4ae95d523578";

class FakeEvents {
  static active: FakeEvents | undefined;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  close = vi.fn();
  constructor() {
    FakeEvents.active = this;
  }
  static emit(progress: ImportProgress) {
    FakeEvents.active?.onmessage?.(new MessageEvent("message", { data: JSON.stringify(progress) }));
  }
}

function Harness() {
  const flow = useImportFlow();
  return (
    <>
      <button type="button" onClick={() => flow.setOpen(true)}>
        打开导入
      </button>
      <ImportDialog
        {...flow}
        onOpenChange={flow.setOpen}
        onStart={flow.start}
        onCancel={flow.cancel}
        onReset={flow.reset}
      />
      {flow.isDropping && <ImportOverlay />}
    </>
  );
}

function mount(path = "/facts") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <Harness />
        </TooltipProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const fetcher = vi.fn(async (url: string, _init?: RequestInit) =>
  url.endsWith("/cancel")
    ? Response.json({ status: "cancelled" })
    : Response.json({ importId: id }, { status: 202 }),
);
const file = (name: string) => new File(["应用开发经历"], name, { type: "text/plain" });

beforeEach(() => {
  sessionStorage.clear();
  FakeEvents.active = undefined;
  fetcher.mockClear();
  vi.stubGlobal("EventSource", FakeEvents);
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function open() {
  fireEvent.click(screen.getByRole("button", { name: "打开导入" }));
  return within(screen.getByRole("dialog", { name: "导入旧简历" }));
}

it("从任意页拖入文件，离开窗口隐藏投放层，投放后进入待上传列表", () => {
  mount("/jobs");
  const dataTransfer = { types: ["Files"], files: [file("投放简历.txt")] };
  fireEvent.dragEnter(document.body, { dataTransfer });
  expect(screen.getByText("松开以导入")).toBeTruthy();
  fireEvent.dragLeave(window, { dataTransfer });
  expect(screen.queryByText("松开以导入")).toBeNull();
  fireEvent.dragEnter(document.body, { dataTransfer });
  fireEvent.drop(document.body, { dataTransfer });
  expect(screen.queryByText("松开以导入")).toBeNull();
  expect(screen.getByText("投放简历.txt")).toBeTruthy();
});

it("选择多个文件并移除其中一份，只上传剩下的文件", async () => {
  mount();
  const dialog = open();
  fireEvent.change(dialog.getByLabelText("选择简历文件"), {
    target: { files: [file("经历.txt"), file("教育.md")] },
  });
  expect(dialog.getByText("经历.txt")).toBeTruthy();
  expect(dialog.getByText("教育.md")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "移除 教育.md" }));
  expect(dialog.queryByText("教育.md")).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "开始识别" }));
  await dialog.findByText("解析文件");
  const body = fetcher.mock.calls[0]?.[1]?.body;
  expect(
    body instanceof FormData &&
      body.getAll("files").map((item) => item instanceof File && item.name),
  ).toEqual(["经历.txt"]);
});

it("根据 SSE 标记已完成阶段，取消后关闭进度连接", async () => {
  mount();
  const dialog = open();
  fireEvent.change(dialog.getByLabelText("选择简历文件"), {
    target: { files: [file("经历.txt")] },
  });
  fireEvent.click(dialog.getByRole("button", { name: "开始识别" }));
  await dialog.findByText("解析文件");
  act(() => FakeEvents.emit({ status: "running", stage: "generate" }));
  expect(dialog.getByText("关联原文").closest("li")?.getAttribute("aria-current")).toBe("step");
  expect(dialog.getAllByLabelText("已完成")).toHaveLength(2);
  fireEvent.click(dialog.getByRole("button", { name: "取消导入" }));
  fireEvent.click(await screen.findByRole("button", { name: "停止导入" }));
  await dialog.findByText("已取消导入");
  expect(fetcher).toHaveBeenCalledWith(
    `/api/imports/${id}/cancel`,
    expect.objectContaining({ method: "POST" }),
  );
  expect(FakeEvents.active?.close).toHaveBeenCalled();
});

it("事实库粘贴原文，缺少模型时可选择配置或继续手动整理", async () => {
  mount();
  fireEvent.paste(document.body, {
    clipboardData: { files: [], getData: () => "档案 C，岗位名称" },
  });
  const dialog = within(await screen.findByRole("dialog", { name: "导入旧简历" }));
  expect(dialog.getByDisplayValue("档案 C，岗位名称")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "开始识别" }));
  await dialog.findByText("解析文件");
  act(() =>
    FakeEvents.emit({
      status: "failed",
      error: { code: "PROVIDER_REQUIRED", message: "原文已保存。" },
    }),
  );
  expect(dialog.getByText("尚未配置模型")).toBeTruthy();
  expect(dialog.getByRole("link", { name: "配置模型" }).getAttribute("href")).toBe(
    `/settings?import=${id}`,
  );
  expect(dialog.getByRole("link", { name: "手动整理" }).getAttribute("href")).toBe(
    `/facts/import/${id}?manual=1`,
  );
});
