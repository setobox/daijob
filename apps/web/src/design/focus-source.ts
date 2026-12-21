import { useEffect } from "react";

export type FocusSource = "keyboard" | "pointer" | "program";

function stamp(source: FocusSource) {
  document.documentElement.dataset.focusSource = source;
}

/**
 * 追踪当前焦点来源：仅键盘导航绘制焦点环，鼠标点击与程序聚焦不闪现杂框。
 */
export function useFocusSource() {
  useEffect(() => {
    stamp("program");

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (
        event.key === "Tab" ||
        event.key.startsWith("Arrow") ||
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "Escape"
      ) {
        stamp("keyboard");
      }
    };
    const onPointerDown = () => stamp("pointer");

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, []);
}
