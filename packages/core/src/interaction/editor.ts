const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });
export const graphemes = (text: string): string[] =>
  Array.from(segmenter.segment(text), (part) => part.segment);
export type Editor = { text: string; cursor: number; anchor?: number };
export const editor = (text = ""): Editor => ({ text, cursor: graphemes(text).length });
