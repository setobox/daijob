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
import { useInput, usePaste, type Key } from "ink";
import type { MouseEvent, MouseSource } from "./mouse.ts";

type InputEvent =
  | { kind: "key"; text: string; key: Key }
  | { kind: "paste"; text: string }
  | { kind: "mouse"; event: MouseEvent };
type Handler = (event: InputEvent) => void;
const InputContext = createContext<Map<symbol, Handler> | null>(null);

/** One event per commit: a terminal read can contain Tab, text and submit together.
 * Dispatch only after the previous event's focus/form changes have committed. */
export function TerminalInput({ children, mouse }: { children: ReactNode; mouse?: MouseSource }) {
  const handlers = useRef(new Map<symbol, Handler>());
  const [pending, setPending] = useState<InputEvent[]>([]);
  useInput((text, key) => {
    if (key.eventType !== "release")
      setPending((events) => [...events, { kind: "key", text, key }]);
  });
  usePaste((text) => setPending((events) => [...events, { kind: "paste", text }]));
  useLayoutEffect(
    () =>
      mouse?.subscribe((event) => setPending((events) => [...events, { kind: "mouse", event }])),
    [mouse],
  );
  useEffect(() => {
    const event = pending[0];
    if (!event) return;
    const handler = [...handlers.current.values()].at(-1);
    handler?.(event);
    setPending((events) => events.slice(1));
  }, [pending]);
  return <InputContext value={handlers.current}>{children}</InputContext>;
}

export function useTerminalInput(
  onKey: (text: string, key: Key) => void,
  onPaste: (text: string) => void,
  active = true,
  onMouse?: (event: MouseEvent) => void,
) {
  const handlers = use(InputContext);
  if (!handlers) throw new Error("输入组件必须在 TerminalInput 内使用");
  const handle = useEffectEvent((event: InputEvent) => {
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
