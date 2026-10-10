export type Rect = { x: number; y: number; width: number; height: number };
export const contains = (rect: Rect, x: number, y: number): boolean =>
  x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
export const contentRect = (rect: Rect): Rect => ({
  x: rect.x + 1,
  y: rect.y + 2,
  width: rect.width - 2,
  height: Math.max(1, rect.height - 3),
});
export function workspaceLayout(columns: number, rows: number) {
  const wide = columns >= 80;
  const inputHeight = rows < 18 ? 5 : 8;
  const bodyHeight = Math.max(4, rows - inputHeight - 3);
  const listWidth = wide ? Math.floor(columns * 0.34) : columns;
  const list: Rect = { x: 0, y: 1, width: listWidth, height: bodyHeight };
  const detail: Rect = {
    x: wide ? listWidth : 0,
    y: 1,
    width: wide ? columns - listWidth : columns,
    height: bodyHeight,
  };
  const input: Rect = { x: 0, y: 1 + bodyHeight, width: columns, height: inputHeight };
  const editor = { ...contentRect(input), height: inputHeight - 4 };
  return {
    wide,
    list,
    detail,
    input,
    editor,
    listContent: contentRect(list),
    detailContent: contentRect(detail),
    listTab: { x: 0, y: 0, width: 8, height: 1 },
    detailTab: { x: 8, y: 0, width: 8, height: 1 },
  };
}
