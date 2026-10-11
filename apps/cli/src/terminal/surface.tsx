import { Box, Text } from "ink";
import { createContext, use } from "react";
import { usePointer } from "./input.tsx";
import { contains, fit, linkPositions, type Link, type Rect } from "./layout.ts";

export type Theme = "auto" | "dark" | "light" | "none";
export function palette(theme: Theme) {
  const light =
    theme === "light" || (theme === "auto" && process.env.COLORFGBG?.split(";").at(-1) === "15");
  const color = theme !== "none" && !process.env.NO_COLOR;
  const trueColor =
    Boolean(process.env.WT_SESSION) ||
    process.env.COLORTERM === "truecolor" ||
    process.env.COLORTERM === "24bit";
  return {
    blue: color ? (trueColor ? (light ? "#146A9C" : "#4DABF7") : "blue") : undefined,
    cyan: color ? (trueColor ? (light ? "#007B7A" : "#00BEBD") : "cyan") : undefined,
    error: color ? "#999999" : undefined,
    muted: color ? "#999999" : undefined,
    hoverText: color ? "#FFFFFF" : undefined,
    hover: color ? "#373737" : undefined,
  };
}
export const SurfaceTheme = createContext<ReturnType<typeof palette> | null>(null);
export const useColors = () => use(SurfaceTheme) ?? palette("auto");
export type Line = {
  text: string;
  action?: string;
  selected?: boolean;
  checked?: boolean;
  emphasis?: boolean;
};
export function Lines({
  lines,
  rect,
  top = 0,
}: {
  lines: readonly Line[];
  rect: Rect;
  top?: number;
}) {
  const colors = useColors();
  const pointer = usePointer();
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column" overflow="hidden">
      {Array.from({ length: rect.height }, (_, row) => {
        const line = lines[top + row];
        const hover = Boolean(
          line?.action &&
          pointer &&
          contains({ ...rect, y: rect.y + row, height: 1 }, pointer.x, pointer.y),
        );
        return (
          <Text
            key={row}
            bold={Boolean(line?.selected || hover || line?.emphasis)}
            inverse={Boolean((hover || line?.selected) && !colors.hover)}
            {...(colors.muted
              ? {
                  color:
                    hover || line?.selected || line?.emphasis ? colors.hoverText! : colors.muted,
                }
              : {})}
            {...((hover || line?.selected) && colors.hover
              ? { backgroundColor: colors.hover }
              : {})}
            wrap="truncate"
          >
            {fit(
              line
                ? `${line.selected ? "› " : line.checked ? "✓ " : line.action ? "  " : ""}${line.text}`
                : " ",
              rect.width,
            ) || " "}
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
}: {
  links: readonly Link[];
  rect: Rect;
  selected?: string;
}) {
  const colors = useColors();
  const pointer = usePointer();
  return (
    <Box width={rect.width} height={1}>
      {linkPositions(links, rect).map((link, i) => {
        const hover = Boolean(pointer && contains(link.rect, pointer.x, pointer.y));
        const tint = selected === link.id || hover ? colors.hoverText : colors.muted;
        return (
          <Box key={link.id} width={link.rect.width} marginLeft={i ? 2 : 0}>
            <Text
              bold={selected === link.id || hover}
              inverse={(selected === link.id || hover) && !colors.hover}
              {...(tint ? { color: tint } : {})}
              {...((hover || selected === link.id) && colors.hover
                ? { backgroundColor: colors.hover }
                : {})}
            >
              {fit(link.label, link.rect.width)}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}
