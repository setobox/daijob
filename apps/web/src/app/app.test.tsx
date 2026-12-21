// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { App } from "./app.tsx";

function renderApp(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

function mockColorScheme(matches: boolean) {
  const media = Object.assign(new EventTarget(), { matches });
  vi.stubGlobal("matchMedia", () => media);
  return media;
}

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  mockColorScheme(false);
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/api/profile")) return Response.json({ facts: [], draft: null });
    if (url.endsWith("/api/jobs/workspace")) return Response.json([]);
    if (url.endsWith("/api/agent/connection")) {
      return Response.json({
        connected: false,
        activeProvider: null,
        region: 0,
        customEndpoint: "",
        model: "",
        thinkingEffort: "auto",
        oversight: "checkpoint",
        sendingScope: "profile-without-contacts",
        credential: { kind: "none", hasKey: false },
        savedProviders: [],
        models: [],
        activeModelVision: false,
        activeModelThinkingLevels: [],
        chatCount: 0,
      });
    }
    return Response.json({ ok: true, version: "0.1.0" });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("应用外壳", () => {
  it("在事实库、导入核对和简历工作室之间切换时保留应用外壳", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/facts"]}>
        <Link to="/facts/import/example">核对</Link>
        <Link to="/resumes/example">编辑简历</Link>
        <App />
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { name: "事实库" });
    const shell = screen.getByRole("main");
    await user.click(screen.getByRole("link", { name: "核对" }));
    await screen.findByRole("link", { name: "返回事实库" });
    await user.click(screen.getByRole("link", { name: "编辑简历" }));
    await screen.findByRole("link", { name: "返回简历列表" });
    await user.click(screen.getByRole("link", { name: "事实库" }));
    await screen.findByRole("heading", { name: "事实库" });
    expect(screen.getByRole("main")).toBe(shell);
  });

  it("默认进入事实库，并记住上次访问的核心工作区", async () => {
    const view = renderApp("/");
    await screen.findByRole("heading", { name: "事实库" });
    view.unmount();

    const second = renderApp("/jobs");
    await screen.findByRole("heading", { name: "岗位" });
    expect(window.localStorage.getItem("daijob.last-route")).toBe("/jobs");
    second.unmount();

    renderApp("/");
    await screen.findByRole("heading", { name: "岗位" });
  });

  it("响应系统配色与三态动效偏好，手动切换后重新打开会记住选择", async () => {
    const media = mockColorScheme(false);
    const user = userEvent.setup();
    const view = renderApp("/settings");

    expect(screen.getByRole("radio", { name: "浅色" })).toHaveProperty("checked", false);
    expect(document.documentElement.dataset.theme).toBe("light");
    act(() => {
      media.matches = true;
      media.dispatchEvent(new Event("change"));
    });
    expect(document.documentElement.dataset.theme).toBe("dark");

    await user.click(screen.getByText("浅色", { exact: true }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("daijob.theme")).toBe("light");

    await user.click(screen.getByText("减弱", { exact: true }));
    expect(window.localStorage.getItem("daijob.motion")).toBe("reduced");
    expect(document.documentElement.dataset.reducedMotion).toBe("1");

    view.unmount();
    renderApp("/settings");
    expect(screen.getByRole("radio", { name: "浅色" })).toHaveProperty("checked", true);
    expect(screen.getByRole("radio", { name: "减弱" })).toHaveProperty("checked", true);
    expect(document.documentElement.dataset.reducedMotion).toBe("1");
  });

  it("用 Ctrl+J 开关助手并归还焦点", async () => {
    const user = userEvent.setup();
    renderApp("/jobs");
    const action = await screen.findByRole("button", { name: "添加岗位" });
    action.focus();
    await user.keyboard("{Control>}j{/Control}");
    expect(screen.getByRole("dialog", { name: "AI 助手" })).toBeTruthy();
    await user.keyboard("{Control>}j{/Control}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(action));
  });

  it("输入框内和输入法组合期间的按键不会打开助手或切换页面", async () => {
    const user = userEvent.setup();
    const view = render(
      <MemoryRouter initialEntries={["/jobs"]}>
        <label>
          搜索关键词
          <input />
        </label>
        <App />
      </MemoryRouter>,
    );
    const input = screen.getByRole("textbox", { name: "搜索关键词" });
    await user.click(input);
    await user.keyboard("gf{Control>}j{/Control}");
    expect(input).toHaveProperty("value", "gf");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "岗位" })).toBeTruthy();

    input.blur();
    fireEvent.keyDown(view.container, { key: "j", ctrlKey: true, isComposing: true });
    fireEvent.keyDown(view.container, { key: "g" });
    fireEvent.keyDown(view.container, { key: "f", isComposing: true });
    await user.keyboard("f");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "岗位" })).toBeTruthy();

    await user.keyboard("gf");
    await screen.findByRole("heading", { name: "事实库" });
  });

  it("重新打开应用后保留侧栏展开状态，主导航仅保留 3 个核心入口", async () => {
    const user = userEvent.setup();
    const view = renderApp("/facts");
    expect(screen.getByRole("navigation", { name: "主导航" }).querySelectorAll("a")).toHaveLength(
      3,
    );
    await user.click(screen.getByRole("button", { name: "展开侧栏" }));
    expect(window.localStorage.getItem("daijob.sidebar-expanded")).toBe("true");
    view.unmount();

    renderApp("/jobs");
    const toggle = screen.getByRole("button", { name: "收起侧栏" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("link", { name: "岗位" }).getAttribute("aria-current")).toBe("page");
    await user.click(toggle);
    expect(window.localStorage.getItem("daijob.sidebar-expanded")).toBe("false");
  });
});

it("按拼音过滤命令、执行导航并将使用过的命令置顶", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
  const user = userEvent.setup();
  renderApp("/jobs");
  await user.keyboard("{Control>}k{/Control}");
  const input = screen.getByRole("combobox");
  await user.type(input, "sjk");
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(screen.getByRole("option").textContent).toContain("事实库");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(screen.getByRole("dialog")).toBeTruthy();
  await user.keyboard("{Enter}");
  await screen.findByRole("heading", { name: "事实库" });
  await user.click(screen.getByRole("button", { name: "搜索 / 命令" }));
  expect(screen.getAllByRole("option")[0]?.textContent).toContain("事实库");
  expect(screen.getByText("最近使用")).toBeTruthy();
});
