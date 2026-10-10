import { useStdout } from "ink";
import { useEffect } from "react";

export const blinkingCursorSequence = "\u001b[?12h\u001b[1 q";
export const defaultCursorSequence = "\u001b[0 q";

/** Let the terminal blink the single native cursor; no timer, redraw loop or
 * synthetic glyph. Restore the user's default shape when leaving the field. */
export function useBlinkingCursor(active: boolean): void {
  const { stdout } = useStdout();
  useEffect(() => {
    if (!active || !stdout.isTTY) return;
    function write(sequence: string) {
      try {
        stdout.write(sequence);
      } catch {
        /* The terminal may already be closed. */
      }
    }
    write(blinkingCursorSequence);
    return () => write(defaultCursorSequence);
  }, [active, stdout]);
}
