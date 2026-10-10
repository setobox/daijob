import { Box, Text } from "ink";
import { fit, linkPositions, type Link, type Rect } from "./layout.ts";

export type Theme = "auto" | "dark" | "light" | "none";
export function palette(theme: Theme) {
  const light =
    theme === "light" || (theme === "auto" && process.env.COLORFGBG?.split(";").at(-1) === "15");
  const color = theme !== "none" && !process.env.NO_COLOR;
  const trueColor = process.env.COLORTERM === "truecolor" || process.env.COLORTERM === "24bit";
  return {
    blue: color ? (trueColor ? (light ? "#146A9C" : "#4DABF7") : "blue") : undefined,
    cyan: color ? (trueColor ? (light ? "#007B7A" : "#00BEBD") : "cyan") : undefined,
  };
}
export type Line = { text: string; action?: string; selected?: boolean };
export function Lines({
  lines,
  rect,
  top = 0,
}: {
  lines: readonly Line[];
  rect: Rect;
  top?: number;
}) {
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column" overflow="hidden">
      {Array.from({ length: rect.height }, (_, row) => {
        const line = lines[top + row];
        return (
          <Text key={row} bold={Boolean(line?.selected)} wrap="truncate">
            {fit(
              line ? `${line.selected ? "› " : line.action ? "  " : ""}${line.text}` : " ",
              rect.width,
            )}
          </Text>
        );
      })}
    </Box>
  );
}
export function Links({
  links,
  rect,
  selected,
  color,
}: {
  links: readonly Link[];
  rect: Rect;
  selected?: string;
  color?: string | undefined;
}) {
  return (
    <Box width={rect.width} height={1}>
      {linkPositions(links, rect).map((link, i) => (
        <Box key={link.id} width={link.rect.width} marginLeft={i ? 2 : 0}>
          <Text
            bold={selected === link.id}
            inverse={selected === link.id}
            {...(color ? { color } : {})}
          >
            {fit(link.label, link.rect.width)}
          </Text>
        </Box>
      ))}
    </Box>
  );
}
