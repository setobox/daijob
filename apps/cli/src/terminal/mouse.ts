import { PassThrough } from "node:stream";
import { StringDecoder } from "node:string_decoder";

export type MouseEvent =
  | { kind: "click"; x: number; y: number }
  | { kind: "move"; x: number; y: number }
  | { kind: "drag"; x: number; y: number }
  | { kind: "up"; x: number; y: number }
  | { kind: "right-click"; x: number; y: number }
  | { kind: "wheel"; x: number; y: number; direction: -1 | 1 };
export type MouseSource = { subscribe: (handler: (event: MouseEvent) => void) => () => void };
export type TerminalPacket = { kind: "text"; text: string } | { kind: "mouse"; event: MouseEvent };
const escape = "\u001b";
const pasteStart = `${escape}[200~`;
const pasteEnd = `${escape}[201~`;

/** Incremental demultiplexer. Bracketed paste is forwarded intact and never interpreted. */
export function mouseParser() {
  let pending = "";
  return {
    push(text: string): TerminalPacket[] {
      pending += text;
      const packets: TerminalPacket[] = [];
      while (pending) {
        if (!pending.startsWith(escape)) {
          const end = pending.indexOf(escape);
          const count = end < 0 ? pending.length : end;
          packets.push({ kind: "text", text: pending.slice(0, count) });
          pending = pending.slice(count);
          continue;
        }
        if (pending.startsWith(pasteStart)) {
          const end = pending.indexOf(pasteEnd, pasteStart.length);
          if (end < 0) break;
          packets.push({ kind: "text", text: pending.slice(0, end + pasteEnd.length) });
          pending = pending.slice(end + pasteEnd.length);
          continue;
        }
        if (pasteStart.startsWith(pending)) break;
        const csi = pending.startsWith(`${escape}[<`)
          ? pending.slice(0, pending.search(/[Mm]/) + 1) || undefined
          : // eslint-disable-next-line no-control-regex
            pending.match(/^\u001b\[[0-?]*[ -/]*[@-~]/)?.[0];
        if (csi) {
          if (csi.startsWith(`${escape}[<`)) {
            // eslint-disable-next-line no-control-regex
            const match = csi.match(/^\u001b\[<(\d+);(\d+);(\d+)([Mm])$/);
            if (match) {
              const button = Number(match[1]);
              const x = Number(match[2]) - 1;
              const y = Number(match[3]) - 1;
              if ([button, x, y].every(Number.isSafeInteger) && x >= 0 && y >= 0 && button <= 95) {
                const base = button & 67;
                const motion = Boolean(button & 32);
                if (base === 0)
                  packets.push({
                    kind: "mouse",
                    event: { kind: match[4] === "m" ? "up" : motion ? "drag" : "click", x, y },
                  });
                if (base === 3 && motion)
                  packets.push({ kind: "mouse", event: { kind: "move", x, y } });
                if (base === 2 && !motion && match[4] === "M")
                  packets.push({ kind: "mouse", event: { kind: "right-click", x, y } });
                if ((base === 64 || base === 65) && match[4] === "M")
                  packets.push({
                    kind: "mouse",
                    event: { kind: "wheel", x, y, direction: base === 64 ? -1 : 1 },
                  });
              }
            }
          } else packets.push({ kind: "text", text: csi });
          pending = pending.slice(csi.length);
          continue;
        }
        if (pending.startsWith(`${escape}[`)) {
          if (pending.length <= 64) break;
          pending = "";
          break;
        }
        const nextEscape = pending.indexOf(escape, 1);
        const end = nextEscape < 0 ? pending.length : nextEscape;
        packets.push({ kind: "text", text: pending.slice(0, end) });
        pending = pending.slice(end);
      }
      return packets;
    },
    flush(): TerminalPacket[] {
      // Only a lone Escape has an ambiguous key/sequence meaning. Hold all CSI
      // prefixes so a delayed paste delimiter cannot expose its body as mouse input.
      if (pending !== escape) return [];
      const text = pending;
      pending = "";
      return [{ kind: "text", text }];
    },
  };
}

type RawInput = NodeJS.ReadableStream & {
  isTTY?: boolean;
  setRawMode?: (enabled: boolean) => void;
  ref?: () => void;
  unref?: () => void;
};
export function createMouseInput(source: RawInput) {
  const parser = mouseParser();
  const decoder = new StringDecoder("utf8");
  const handlers = new Set<(event: MouseEvent) => void>();
  const stdin = Object.assign(new PassThrough(), {
    isTTY: source.isTTY ?? false,
    setRawMode: (enabled: boolean) => source.setRawMode?.(enabled),
    ref: () => source.ref?.(),
    unref: () => source.unref?.(),
  });
  let queue: TerminalPacket[] = [];
  let scheduled: NodeJS.Immediate | undefined;
  let escapeTimer: NodeJS.Timeout | undefined;
  let closed = false;
  function pump() {
    if (closed || scheduled || !queue.length) return;
    scheduled = setImmediate(() => {
      scheduled = undefined;
      const packet = queue.shift();
      if (packet?.kind === "text")
        stdin.write(
          process.env.WT_SESSION && !packet.text.startsWith(escape)
            ? packet.text.replaceAll("\b", "\u001b[127;5u")
            : packet.text,
        );
      else if (packet?.kind === "mouse") for (const handler of handlers) handler(packet.event);
      // Ink consumes readable data before the next packet is dispatched.
      pump();
    });
  }
  function receive(chunk: unknown) {
    clearTimeout(escapeTimer);
    const text =
      typeof chunk === "string" ? chunk : Buffer.isBuffer(chunk) ? decoder.write(chunk) : "";
    queue.push(...parser.push(text));
    pump();
    escapeTimer = setTimeout(() => {
      queue.push(...parser.flush());
      pump();
    }, 35);
  }
  return {
    stdin,
    mouse: {
      subscribe(handler: (event: MouseEvent) => void) {
        handlers.add(handler);
        return () => {
          handlers.delete(handler);
        };
      },
    } satisfies MouseSource,
    start() {
      source.on("data", receive);
    },
    close() {
      closed = true;
      source.removeListener("data", receive);
      source.pause();
      clearImmediate(scheduled);
      clearTimeout(escapeTimer);
      queue = [];
      handlers.clear();
      stdin.destroy();
    },
  };
}
export const mouseEnable = "\u001b[?1003h\u001b[?1006h";
export const mouseDisable = "\u001b[?1003l\u001b[?1000l\u001b[?1006l";
