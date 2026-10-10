import { render } from "ink-testing-library";
import { expect, test, vi } from "vite-plus/test";
import { InputField } from "../src/tui/input-field.js";
import { createInputEditor, moveInputCursor } from "../src/tui/input-editor.js";

const cursor = vi.hoisted(() => ({ positions: [] as Array<{ x: number; y: number } | undefined> }));
vi.mock("ink", async (importOriginal) => {
  const ink = await importOriginal<typeof import("ink")>();
  return {
    ...ink,
    useCursor() {
      const native = ink.useCursor();
      return {
        setCursorPosition(position: { x: number; y: number } | undefined) {
          cursor.positions.push(position);
          native.setCursorPosition(position);
        },
      };
    },
  };
});

test("uses only the native cursor, updates Chinese/Emoji positions without a one-key lag, hides on blur", async () => {
  const editor = createInputEditor("你好🙂");
  const view = render(<InputField editor={editor} active disabled={false} width={80} />);
  try {
    await vi.waitFor(() => expect(cursor.positions.at(-1)).toEqual({ x: 10, y: 1 }));
    view.rerender(
      <InputField editor={moveInputCursor(editor, -1)} active disabled={false} width={80} />,
    );
    await vi.waitFor(() => expect(cursor.positions.at(-1)).toEqual({ x: 8, y: 1 }));
    expect(view.lastFrame()).toContain("你好🙂");
    expect(view.frames.join("\n")).not.toContain("\u001b[7m");
    view.rerender(<InputField editor={editor} active={false} disabled={false} width={80} />);
    await vi.waitFor(() => expect(cursor.positions.at(-1)).toBeUndefined());
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test("secret input cursor follows masked cells instead of the original credential width", async () => {
  const editor = createInputEditor("密钥🙂");
  const view = render(<InputField editor={editor} active secret disabled={false} width={80} />);
  try {
    await vi.waitFor(() => expect(cursor.positions.at(-1)).toEqual({ x: 7, y: 1 }));
    expect(view.lastFrame()).toContain("•••");
    expect(view.frames.join("\n")).not.toContain("密钥🙂");
  } finally {
    view.unmount();
    view.cleanup();
  }
});
