import { TRANSITIONS } from "./curves.ts";

/**
 * 统一的控件按压触感预设，避免零散手写 scale 与 transition。
 */
export const PRESS_PROFILES = {
  action: {
    whileTap: { scale: 0.985 },
    transition: TRANSITIONS.quick,
  },
  pill: {
    whileTap: { scale: 0.97 },
    transition: TRANSITIONS.quick,
  },
  row: {
    whileTap: { scale: 0.995 },
    transition: TRANSITIONS.quick,
  },
} as const;

export type PressProfile = keyof typeof PRESS_PROFILES;
