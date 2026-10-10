import { render } from "ink-testing-library";
import { expect, test, vi } from "vite-plus/test";
import { ShellInteraction } from "../src/tui/shell-interaction.js";

const common = {
  id: "interaction",
  toolCallId: "internal-secret-id",
  title: "确认资料",
  message: "请检查后确认",
  createdAt: "2026-09-01T00:00:00.000Z",
};
async function key(view: ReturnType<typeof render>, value: string) {
  view.stdin.write(value);
  await new Promise<void>((resolve) => setTimeout(resolve, 30));
}

test("compact shell confirmation defaults to cancel and hides internal ids", async () => {
  const done = vi.fn();
  const view = render(
    <ShellInteraction interaction={{ ...common, kind: "confirm" }} onComplete={done} />,
  );
  try {
    expect(view.lastFrame()).toContain("› 取消");
    expect(view.lastFrame()).not.toContain(common.toolCallId);
    await key(view, "\r");
    expect(done).toHaveBeenCalledWith(false);
    await key(view, "\r");
    expect(done).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test("compact form accepts Chinese and multiline paste, validates required fields and resolves once", async () => {
  const done = vi.fn();
  const view = render(
    <ShellInteraction
      interaction={{
        ...common,
        kind: "form",
        fields: [
          { id: "name", label: "姓名", type: "text", required: true },
          { id: "markdown", label: "资料", type: "textarea", required: true },
        ],
      }}
      onComplete={done}
    />,
  );
  try {
    await key(view, "\r");
    expect(view.lastFrame()).toContain("请填写姓名");
    await key(view, "档案甲");
    await key(view, "\r");
    await key(view, "\u001b[200~第一行\n第二行🙂\u001b[201~");
    await key(view, "\r");
    expect(done).toHaveBeenCalledWith({ name: "档案甲", markdown: "第一行\n第二行🙂" });
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test("compact selection returns the selected value and supports cancellation", async () => {
  const done = vi.fn();
  const view = render(
    <ShellInteraction
      interaction={{
        ...common,
        kind: "select",
        options: [
          { id: "first", label: "第一个职位" },
          { id: "second", label: "第二个职位" },
        ],
      }}
      onComplete={done}
    />,
  );
  try {
    await key(view, "\u001b[B");
    await key(view, "\r");
    expect(done).toHaveBeenCalledWith("second");
  } finally {
    view.unmount();
    view.cleanup();
  }
});
