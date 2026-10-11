import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useApp, useInput, usePaste, type Key } from "ink";
import type { MouseEvent, MouseSource } from "./mouse.ts";
import type { Clipboard } from "./clipboard.ts";

type InputEvent =
  | { kind: "key"; text: string; key: Key }
  | { kind: "paste"; text: string }
  | { kind: "mouse"; event: MouseEvent };
type Handler = (event: InputEvent) => void;
const InputContext = createContext<Map<symbol, Handler> | null>(null);
const ExitContext = createContext<{
  request: () => void;
  handler: { current: (() => void) | null };
} | null>(null);
export function useExitHandler(handler: () => void, active = true) {
  const context = use(ExitContext);
  const request = useEffectEvent(handler);
  useLayoutEffect(() => {
    if (!context || !active) return;
    context.handler.current = request;
    return () => {
      context.handler.current = null;
    };
  }, [context, active]);
}
const PointerContext = createContext<{ x: number; y: number } | null>(null);
const ClipboardContext = createContext<{ copy: (text: string) => void; feedback: string } | null>(
  null,
);
export const usePointer = () => use(PointerContext);
export const useClipboardFeedback = () => use(ClipboardContext)?.feedback ?? "";
export const useCopyText = () => use(ClipboardContext)?.copy;

/** One event per commit: a terminal read can contain Tab, text and submit together.
 * Dispatch only after the previous event's focus/form changes have committed. */
export function TerminalInput({
  children,
  mouse,
  clipboard,
}: {
  children: ReactNode;
  mouse?: MouseSource;
  clipboard?: Clipboard;
}) {
  const { exit } = useApp();
  const exitHandler = useRef<(() => void) | null>(null);
  const [exitContext] = useState(() => ({
    handler: exitHandler,
    request: () => {
      if (exitHandler.current) exitHandler.current();
      else exit();
    },
  }));
  const handlers = useRef(new Map<symbol, Handler>());
  const [pending, setPending] = useState<InputEvent[]>([]);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [feedback, setFeedback] = useState("");
  const activity = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function pasteClipboard() {
    const revision = ++activity.current;
    if (!clipboard) {
      setFeedback("请用终端粘贴快捷键或 Shift+右键");
      return;
    }
    void clipboard.read().then(
      (text) => {
        if (!mounted.current) return;
        if (revision !== activity.current) {
          setFeedback("焦点或输入已变化，请重新粘贴");
          return;
        }
        setPending((events) => [...events, { kind: "paste", text }]);
        setFeedback("");
      },
      () => {
        if (mounted.current) setFeedback("读取剪贴板失败，请用终端粘贴快捷键");
      },
    );
  }
  function copy(text: string) {
    if (!clipboard) {
      setFeedback("整页复制：Shift+拖选，再用终端复制");
      return;
    }
    void clipboard.write(text).then(
      () => {
        if (mounted.current) setFeedback("已复制选中文本");
      },
      () => {
        if (mounted.current) setFeedback("复制失败，请用 Shift+拖选后终端复制");
      },
    );
  }
  useInput((text, key) => {
    if (key.eventType === "release") return;
    if (key.ctrl && text === "v") {
      pasteClipboard();
      return;
    }
    if (key.ctrl && text === "c" && !handlers.current.size) {
      exitContext.request();
      return;
    }
    activity.current++;
    setFeedback("");
    setPending((events) => [...events, { kind: "key", text, key }]);
  });
  usePaste((text) => {
    activity.current++;
    setFeedback("");
    setPending((events) => [...events, { kind: "paste", text }]);
  });
  const receiveMouse = useEffectEvent((event: MouseEvent) => {
    setPointer({ x: event.x, y: event.y });
    if (event.kind === "move") return;
    if (event.kind === "right-click") {
      pasteClipboard();
      return;
    }
    activity.current++;
    setPending((events) => [...events, { kind: "mouse", event }]);
  });
  useLayoutEffect(() => mouse?.subscribe((event) => receiveMouse(event)), [mouse]);
  useEffect(() => {
    const event = pending[0];
    if (!event) return;
    const handler = [...handlers.current.values()].at(-1);
    handler?.(event);
    setPending((events) => events.slice(1));
  }, [pending]);
  return (
    <ExitContext value={exitContext}>
      <InputContext value={handlers.current}>
        <PointerContext value={pointer}>
          <ClipboardContext value={{ copy, feedback }}>{children}</ClipboardContext>
        </PointerContext>
      </InputContext>
    </ExitContext>
  );
}

export function useTerminalInput(
  onKey: (text: string, key: Key) => void,
  onPaste: (text: string) => void,
  active = true,
  onMouse?: (event: MouseEvent) => void,
  selection?: () => string,
) {
  const { exit } = useApp();
  const exitContext = use(ExitContext);
  const clipboard = use(ClipboardContext);
  const handlers = use(InputContext);
  if (!handlers) throw new Error("输入组件必须在 TerminalInput 内使用");
  const handle = useEffectEvent((event: InputEvent) => {
    if (event.kind === "key" && event.key.ctrl && event.text === "c") {
      const text = selection?.();
      if (text) clipboard?.copy(text);
      else if (exitContext) exitContext.request();
      else exit();
      return;
    }
    if (event.kind === "key") onKey(event.text, event.key);
    else if (event.kind === "paste") onPaste(event.text);
    else onMouse?.(event.event);
  });
  useLayoutEffect(() => {
    if (!active) return;
    const id = Symbol("input");
    handlers.set(id, (event) => handle(event));
    return () => {
      handlers.delete(id);
    };
  }, [handlers, active]);
}
