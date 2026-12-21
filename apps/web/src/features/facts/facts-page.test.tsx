// @vitest-environment jsdom
import type { FactDraft, FactEntry, FactLibrary } from "@daijob/core/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { TooltipProvider } from "../../components/ui/tooltip.tsx";
import { ToastViewport } from "../../components/ui/toast.tsx";
import { FactsPage } from "./facts-page.tsx";

const draft: FactDraft = {
  type: "employment",
  fields: { role: "岗位名称", employer: "任职单位" },
  items: {},
};
const original: FactEntry = {
  draft,
  fact: {
    id: "employment",
    revision: 1,
    status: "active",
    kind: "confirmed-fact",
    content: { type: "employment", employer: "任职单位", role: "岗位名称" },
    sources: [{ source: { id: "source", revision: 1 }, start: 0, end: 4, quote: "任职单位" }],
  },
};
const library: FactLibrary = {
  entries: [original],
  types: [
    {
      type: "employment",
      label: "工作经历",
      fields: [
        { key: "employer", label: "公司名称", required: true },
        { key: "role", label: "职位名称" },
      ],
    },
  ],
  personalFields: [],
  skillLevels: [],
};
const path = "/api/profile/facts/employment";
let head: FactEntry;
let queries: QueryClient;
const history = new Map<number, FactEntry>();
const writes = vi.fn();
let failNextWrite = false;

function commit(entry: FactEntry) {
  head = { ...entry, fact: { ...entry.fact, revision: head.fact.revision + 1 } };
  history.set(head.fact.revision, head);
  return Response.json(head);
}

async function tick(ms = 1) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount() {
  render(
    <QueryClientProvider client={queries}>
      <TooltipProvider>
        <FactsPage />
        <ToastViewport />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  await tick(10);
}
function editRole() {
  fireEvent.click(screen.getByRole("button", { name: "编辑 岗位名称 · 任职单位" }));
  return screen.getByRole("textbox", { name: "职位名称" });
}
function keyboard(target: Element, key: string, options?: KeyboardEventInit) {
  fireEvent.keyDown(target, { key, ...options });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }));
  queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  head = original;
  history.clear();
  history.set(1, original);
  writes.mockClear();
  failNextWrite = false;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!init?.method) {
      if (url.includes("?view=editor"))
        return Response.json({ ...library, entries: head.fact.status === "active" ? [head] : [] });
      if (url === path) return Response.json(head);
      if (url.includes("/profile/search"))
        return Response.json({ entries: [], terms: [], total: 0 });
      return Response.json({}, { status: 404 });
    }
    const body = JSON.parse(typeof init.body === "string" ? init.body : "{}");
    writes(url, init.method, body);
    if (failNextWrite) {
      failNextWrite = false;
      return Response.json(
        { error: { code: "REVISION_CONFLICT", message: "内容已在别处修改" } },
        { status: 409 },
      );
    }
    if (url.endsWith("/archive"))
      return commit({ ...head, fact: { ...head.fact, status: "archived" } });
    if (url.endsWith("/undo")) {
      const target = history.get(Number(body.targetRevision));
      if (target) return commit(target);
      return Response.json({}, { status: 404 });
    }
    return commit({ ...head, draft: body.draft });
  });
});

afterEach(() => {
  cleanup();
  queries.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("就地编辑时多次输入只在停止 600ms 后保存一次", async () => {
  await mount();
  const role = editRole();
  fireEvent.change(role, { target: { value: "资深" } });
  await tick(300);
  fireEvent.change(role, { target: { value: "当前岗位" } });
  await tick(599);
  expect(writes).not.toHaveBeenCalled();
  await tick(1);
  expect(writes).toHaveBeenCalledExactlyOnceWith(path, "PATCH", {
    expectedRevision: 1,
    draft: { ...draft, fields: { ...draft.fields, role: "当前岗位" } },
  });
  await tick();
  expect(screen.getByText("已保存")).toBeTruthy();
});

it("冲突时保留本地输入，载入最新后显示别处写入的内容", async () => {
  await mount();
  const role = editRole();
  failNextWrite = true;
  commit({ ...original, draft: { ...draft, fields: { ...draft.fields, role: "项目负责人" } } });
  fireEvent.change(role, { target: { value: "我的编辑" } });
  await tick(610);
  expect(screen.getByRole("alert").textContent).toContain("内容已在别处修改");
  expect(role).toHaveProperty("value", "我的编辑");
  fireEvent.click(screen.getByRole("button", { name: "载入最新" }));
  await tick(10);
  expect(role).toHaveProperty("value", "项目负责人");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("键盘撤销无需等待下一轮防抖，重做恢复同一张卡片并使用当前修订", async () => {
  await mount();
  const role = editRole();
  fireEvent.change(role, { target: { value: "当前岗位" } });
  await tick(610);
  keyboard(role, "z", { ctrlKey: true });
  await tick(10);
  expect(role).toHaveProperty("value", "岗位名称");
  expect(writes).toHaveBeenNthCalledWith(2, `${path}/undo`, "POST", {
    expectedRevision: 2,
    targetRevision: 1,
  });
  keyboard(role, "Z", { ctrlKey: true, shiftKey: true });
  await tick(10);
  expect(role).toHaveProperty("value", "当前岗位");
  expect(writes).toHaveBeenNthCalledWith(3, `${path}/undo`, "POST", {
    expectedRevision: 3,
    targetRevision: 2,
  });
});

it("归档立即移出列表，并可通过提示中的撤销恢复", async () => {
  await mount();
  editRole();
  fireEvent.click(screen.getByRole("button", { name: "归档事实" }));
  await tick(50);
  expect(screen.getByRole("heading", { name: "还没有录入经历" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "撤销" }));
  await tick(50);
  expect(screen.getByRole("button", { name: "编辑 岗位名称 · 任职单位" })).toBeTruthy();
  expect(writes).toHaveBeenNthCalledWith(2, `${path}/undo`, "POST", {
    expectedRevision: 2,
    targetRevision: 1,
  });
});

it("斜杠聚焦页内搜索，输入法组合中的快捷键和保存延后", async () => {
  await mount();
  keyboard(document.body, "/", { isComposing: true });
  const search = screen.getByRole("searchbox", { name: "搜索工作、项目或技能" });
  expect(document.activeElement).not.toBe(search);
  keyboard(document.body, "/");
  expect(document.activeElement).toBe(search);
  const role = editRole();
  role.focus();
  fireEvent.compositionStart(role);
  fireEvent.change(role, { target: { value: "项目负责" } });
  keyboard(role, "z", { ctrlKey: true });
  keyboard(document.body, "/");
  await tick(700);
  expect(writes).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(role);
  expect(role).toHaveProperty("value", "项目负责");
  fireEvent.compositionEnd(role);
  await tick(610);
  expect(writes).toHaveBeenCalledTimes(1);
});
