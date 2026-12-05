// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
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
  vi.stubGlobal("fetch", async () => Response.json({ ok: true, version: "0.1.0" }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("应用外壳", () => {
  it("响应系统配色变化，手动切换后重新打开会记住选择", async () => {
    const media = mockColorScheme(false);
    const user = userEvent.setup();
    const view = renderApp("/settings");

    expect(screen.getByRole("radio", { name: "跟随系统" })).toHaveProperty("checked", true);
    expect(document.documentElement.dataset.theme).toBe("light");
    act(() => {
      media.matches = true;
      media.dispatchEvent(new Event("change"));
    });
    expect(document.documentElement.dataset.theme).toBe("dark");

    await user.click(screen.getByText("浅色", { exact: true }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("daijob.theme")).toBe("light");
    view.unmount();
    renderApp("/settings");
    expect(screen.getByRole("radio", { name: "浅色" })).toHaveProperty("checked", true);
    expect(document.documentElement.dataset.theme).toBe("light");

    await user.click(screen.getByText("跟随系统", { exact: true }));
    expect(window.localStorage.getItem("daijob.theme")).toBe("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("用 Ctrl+J 开关助手并归还焦点", async () => {
    const user = userEvent.setup();
    renderApp();
    const action = screen.getByRole("link", { name: "前往事实库" });
    action.focus();
    await user.keyboard("{Control>}j{/Control}");
    expect(screen.getByRole("dialog", { name: "AI 助手" })).toBeTruthy();
    expect(screen.getByText("配置模型后可用")).toBeTruthy();
    await user.keyboard("{Control>}j{/Control}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(action));
  });

  it("输入框内和输入法组合期间的按键不会打开助手或切换页面", async () => {
    const user = userEvent.setup();
    const view = render(
      <MemoryRouter>
        <label>
          测试输入
          <input />
        </label>
        <App />
      </MemoryRouter>,
    );
    const input = screen.getByRole("textbox", { name: "测试输入" });
    await user.click(input);
    await user.keyboard("gf{Control>}j{/Control}");
    expect(input).toHaveProperty("value", "gf");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "工作台" })).toBeTruthy();

    input.blur();
    fireEvent.keyDown(view.container, { key: "j", ctrlKey: true, isComposing: true });
    fireEvent.keyDown(view.container, { key: "g" });
    fireEvent.keyDown(view.container, { key: "f", isComposing: true });
    await user.keyboard("f");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "工作台" })).toBeTruthy();

    await user.keyboard("gf");
    expect(screen.getByRole("heading", { name: "事实库" })).toBeTruthy();
  });

  it("重新打开应用后保留侧栏展开状态", async () => {
    const user = userEvent.setup();
    const view = renderApp();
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
  renderApp();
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
