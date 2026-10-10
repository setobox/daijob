import { Readable, Writable } from "node:stream";
import stringWidth from "string-width";
import { splitGraphemes } from "../src/tui/input-editor.js";

/** Minimal VT screen for the control sequences emitted by Ink; unlike debug
 * snapshots, this applies cursor moves after actual interactive/fullscreen output. */
export class TerminalScreen extends Writable {
  readonly isTTY = true;
  x = 0;
  y = 0;
  visible = true;
  blinking = false;
  cursorShape = 0;
  scrolls = 0;
  readonly writes: string[] = [];
  #cells: string[][];
  #pending = "";
  constructor(
    public columns = 80,
    public rows = 24,
  ) {
    super();
    this.#cells = Array.from({ length: rows }, () => Array<string>(columns).fill(" "));
  }
  get lines(): string[] {
    return this.#cells.map((line) => line.join("").trimEnd());
  }
  getWindowSize(): [number, number] {
    return [this.columns, this.rows];
  }
  resize(columns: number, rows: number) {
    this.#cells = Array.from({ length: rows }, (_, index) =>
      Array.from({ length: columns }, (_cell, column) => this.#cells[index]?.[column] ?? " "),
    );
    this.columns = columns;
    this.rows = rows;
    this.x = Math.min(this.x, columns - 1);
    this.y = Math.min(this.y, rows - 1);
    this.emit("resize");
  }
  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    const text = chunk.toString();
    this.writes.push(text);
    this.#pending += text;
    try {
      this.#consume();
      callback();
    } catch (error) {
      callback(error instanceof Error ? error : new Error("Unsupported terminal output"));
    }
  }
  #newline() {
    this.x = 0;
    this.y += 1;
    if (this.y === this.rows) {
      this.#cells.shift();
      this.#cells.push(Array<string>(this.columns).fill(" "));
      this.y -= 1;
      this.scrolls += 1;
    }
  }
  #consume() {
    while (this.#pending) {
      if (this.#pending.startsWith("\u001b[")) {
        const match = /^\[([\d;?]*)([ -/]*)([@-~])/u.exec(this.#pending.slice(1));
        if (!match) return;
        this.#pending = this.#pending.slice(match[0].length + 1);
        const raw = match[1]!;
        const args = raw.replace("?", "").split(";").map(Number);
        const count = args[0] || 1;
        switch (match[3]) {
          case "A":
            this.y = Math.max(0, this.y - count);
            break;
          case "B":
            this.y = Math.min(this.rows - 1, this.y + count);
            break;
          case "C":
            this.x = Math.min(this.columns - 1, this.x + count);
            break;
          case "D":
            this.x = Math.max(0, this.x - count);
            break;
          case "E":
            this.y = Math.min(this.rows - 1, this.y + count);
            this.x = 0;
            break;
          case "F":
            this.y = Math.max(0, this.y - count);
            this.x = 0;
            break;
          case "G":
            this.x = Math.max(0, Math.min(this.columns - 1, count - 1));
            break;
          case "H":
          case "f":
            this.y = Math.min(this.rows - 1, count - 1);
            this.x = Math.min(this.columns - 1, (args[1] || 1) - 1);
            break;
          case "J":
            if (args[0] === 2)
              this.#cells = Array.from({ length: this.rows }, () =>
                Array<string>(this.columns).fill(" "),
              );
            break;
          case "K": {
            const start = args[0] === 2 || args[0] === 1 ? 0 : this.x;
            const end = args[0] === 1 ? this.x + 1 : this.columns;
            this.#cells[this.y]!.fill(" ", start, end);
            break;
          }
          case "h":
          case "l":
            if (raw === "?25") this.visible = match[3] === "h";
            if (raw === "?12") this.blinking = match[3] === "h";
            if (raw === "?1049" && match[3] === "h") {
              this.x = 0;
              this.y = 0;
            }
            break;
          case "q":
            this.cursorShape = args[0] ?? 0;
            this.blinking = [1, 3, 5].includes(this.cursorShape);
            break;
          case "m":
            break;
          default:
            throw new Error(`Unsupported CSI command ${match[3]}`);
        }
      } else {
        const escape = this.#pending.indexOf("\u001b");
        if (escape === 0) throw new Error("Unsupported terminal escape sequence");
        const text = escape < 0 ? this.#pending : this.#pending.slice(0, escape);
        this.#pending = this.#pending.slice(text.length);
        for (const grapheme of splitGraphemes(text)) {
          if (grapheme === "\n" || grapheme === "\r\n") {
            this.#newline();
            continue;
          }
          if (grapheme === "\r") {
            this.x = 0;
            continue;
          }
          const width = stringWidth(grapheme);
          if (!width) continue;
          if (this.x + width > this.columns) this.#newline();
          this.#cells[this.y]![this.x] = grapheme;
          for (let offset = 1; offset < width; offset += 1)
            this.#cells[this.y]![this.x + offset] = "";
          this.x += width;
        }
      }
    }
  }
}

export class TerminalInput extends Readable {
  readonly isTTY = true;
  setRawMode() {
    return this;
  }
  override _read() {
    /* Input is pushed explicitly by tests. */
  }
  ref() {
    return this;
  }
  unref() {
    return this;
  }
}
