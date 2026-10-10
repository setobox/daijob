import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createMouseInput, mouseParser, type TerminalPacket } from "./mouse.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe("SGR mouse input", () => {
  it("preserves Windows Terminal Ctrl+Backspace while leaving paste and ordinary Backspace alone", async () => {
    vi.useFakeTimers();
    vi.stubEnv("WT_SESSION", "test");
    const source = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
    const adapter = createMouseInput(source);
    const chunks: string[] = [];
    adapter.stdin.setEncoding("utf8");
    adapter.stdin.on("data", (text: string) => chunks.push(text));
    adapter.start();
    source.write("\b\u007f\u001b[200~\b\u001b[201~");
    await vi.runAllTimersAsync();
    expect(chunks.join("")).toBe("\u001b[127;5u\u007f\u001b[200~\b\u001b[201~");
    adapter.close();
    source.destroy();
  });
  it("separates keys, clicks and wheel events in order", () => {
    expect(mouseParser().push("a\u001b[<0;3;4M\u001b[<64;3;4M\u001b[<65;3;4Mb")).toEqual([
      { kind: "text", text: "a" },
      { kind: "mouse", event: { kind: "click", x: 2, y: 3 } },
      { kind: "mouse", event: { kind: "wheel", x: 2, y: 3, direction: -1 } },
      { kind: "mouse", event: { kind: "wheel", x: 2, y: 3, direction: 1 } },
      { kind: "text", text: "b" },
    ]);
  });
  it("handles every split point without leaking partial protocols", () => {
    const input = "\u001b[<0;100;24M";
    for (let split = 1; split < input.length; split++) {
      const parser = mouseParser();
      expect(parser.push(input.slice(0, split))).toEqual([]);
      expect(parser.push(input.slice(split))).toEqual([
        { kind: "mouse", event: { kind: "click", x: 99, y: 23 } },
      ]);
    }
  });
  it("never interprets protocols inside bracketed paste, even one character at a time", () => {
    const text = "\u001b[200~中文\n\u001b[<0;2;3M\n/quit\u001b[201~";
    const parser = mouseParser();
    const packets: TerminalPacket[] = [];
    for (const char of text) packets.push(...parser.push(char));
    expect(packets).toEqual([{ kind: "text", text }]);
  });
  it("distinguishes drag, release, hover and right-click while rejecting invalid coordinates", () => {
    expect(mouseParser().push("\u001b[<bad;3;4M\u001b[<128;3;4M")).toEqual([]);
    expect(
      mouseParser().push(
        "\u001b[<0;3;4m\u001b[<32;3;4M\u001b[<35;3;4M\u001b[<2;3;4M\u001b[<0;0;4M\u001b[<66;3;4M",
      ),
    ).toEqual(
      ["up", "drag", "move", "right-click"].map((kind) => ({
        kind: "mouse",
        event: { kind, x: 2, y: 3 },
      })),
    );
    const parser = mouseParser();
    parser.push("\u001b[<0;");
    expect(parser.flush()).toEqual([]);
  });
  it("forwards keyboard escape sequences and flushes standalone Escape", () => {
    const parser = mouseParser();
    expect(parser.push("\u001b[A\u001b[Z")).toEqual([
      { kind: "text", text: "\u001b[A" },
      { kind: "text", text: "\u001b[Z" },
    ]);
    parser.push("\u001b");
    expect(parser.flush()).toEqual([{ kind: "text", text: "\u001b" }]);
  });
  it("separates mouse reports after SS3 and Alt keys in the same read", () => {
    expect(mouseParser().push("\u001bOA\u001bx\u001b[<0;3;4M")).toEqual([
      { kind: "text", text: "\u001bOA" },
      { kind: "text", text: "\u001bx" },
      { kind: "mouse", event: { kind: "click", x: 2, y: 3 } },
    ]);
  });
  it("holds incomplete paste delimiters through the Escape timeout", () => {
    const input = "\u001b[200~\u001b[<0;3;4M\u001b[201~";
    for (let split = 2; split < 6; split++) {
      const parser = mouseParser();
      expect(parser.push(input.slice(0, split))).toEqual([]);
      expect(parser.flush()).toEqual([]);
      expect(parser.push(input.slice(split))).toEqual([{ kind: "text", text: input }]);
    }
  });
  it("adapts UTF-8 streams, preserves event order, delegates raw mode and cleans up", async () => {
    vi.useFakeTimers();
    const raw = vi.fn();
    const source = Object.assign(new PassThrough(), { isTTY: true, setRawMode: raw });
    const adapter = createMouseInput(source);
    const events: string[] = [];
    adapter.stdin.setEncoding("utf8");
    adapter.stdin.on("data", (text: string) => events.push(text));
    adapter.mouse.subscribe((event) => events.push(event.kind));
    adapter.start();
    adapter.stdin.setRawMode(true);
    const bytes = Buffer.from("中文\u001b[<0;3;4Mabc");
    source.write(bytes.subarray(0, 1));
    source.write(bytes.subarray(1));
    await vi.runAllTimersAsync();
    expect(events).toEqual(["中文", "click", "abc"]);
    expect(raw).toHaveBeenCalledWith(true);
    adapter.close();
    expect(source.listenerCount("data")).toBe(0);
    source.write("ignored");
    await vi.runAllTimersAsync();
    expect(events).toHaveLength(3);
    source.destroy();
  });
});
