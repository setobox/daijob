/** Ink 7.1.1's native cursor offset assumes a trailing newline. Keep one terminal
 * row for it so alternate-screen output never takes the newline-less full-height path. */
export function terminalContentRows(terminalRows: number): number {
  return Math.max(1, terminalRows - 1);
}
