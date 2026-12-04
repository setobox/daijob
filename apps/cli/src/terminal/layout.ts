import stringWidth from "string-width";
import { graphemes } from "@daijob/core";
import { plainText } from "./editor.ts";

export type Rect = { x: number; y: number; width: number; height: number };
export const contains = (rect: Rect, x: number, y: number): boolean =>
  x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
export const clamp = (value: number, max: number) => Math.max(0, Math.min(Math.max(0, max), value));
export const contentRect = (rect: Rect): Rect => ({
  x: rect.x + 1,
  y: rect.y + 2,
  width: rect.width - 2,
  height: Math.max(1, rect.height - 3),
});

export function fit(text: string, width: number): string {
  const clean = plainText(text).replaceAll("\n", " ");
  if (stringWidth(clean) <= width) return clean;
  let result = "";
  for (const char of graphemes(clean)) {
    if (stringWidth(result + char) > width - 1) break;
    result += char;
  }
  return width > 0 ? result + "…" : "";
}

/** Zero-based terminal cells, shared by painting and hit testing. */
export function workspaceLayout(columns: number, rows: number, inputRows = 1) {
  const margin = columns >= 60 ? 2 : 1;
  const width = Math.max(2, columns - margin * 2);
  const brandRows = rows >= 24 ? 1 : 0;
  const brandGap = brandRows;
  const navigation: Rect = { x: margin, y: brandRows + brandGap, width, height: 1 };
  const navigationGap = 1;
  const contentY = navigation.y + navigation.height + navigationGap;
  const editorHeight = clamp(inputRows, Math.min(5, Math.max(1, rows - 17))) || 1;
  const content: Rect = {
    x: margin,
    y: contentY,
    width,
    height: Math.max(1, rows - contentY - 3 - editorHeight),
  };
  const input: Rect = { x: margin, y: content.y + content.height, width, height: editorHeight + 2 };
  const editor = { x: margin + 2, y: input.y + 1, width: width - 2, height: editorHeight };
  return {
    margin,
    brandRows,
    brandGap,
    navigationGap,
    navigation,
    content,
    input,
    editor,
    footer: { ...navigation, y: rows - 1 },
  };
}

export type Link = { id: string; label: string };
export function linkPositions(links: readonly Link[], rect: Rect) {
  let x = rect.x;
  return links
    .map((link) => {
      const width = Math.min(stringWidth(link.label), Math.max(0, rect.x + rect.width - x));
      const positioned = { ...link, rect: { x, y: rect.y, width, height: 1 } };
      x += width + 2;
      return positioned;
    })
    .filter((link) => link.rect.width > 0);
}
