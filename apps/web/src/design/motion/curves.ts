import type { Transition } from "motion/react";
import { DURATIONS } from "./durations.ts";

const bezierPoints = {
  /** 默认进场与位移：起手果断，落点干脆无回弹 */
  punchy: [0.2, 0, 0, 1] as const,
  /** 缓入缓停：高度展开与尺寸跟随 */
  settle: [0.3, 0, 0.55, 1] as const,
  /** 来回对称：校验拒绝轻抖动与呼吸提示 */
  swing: [0.42, 0, 0.58, 1] as const,
} as const;

export const CSS_CURVES = {
  punchy: `cubic-bezier(${bezierPoints.punchy.join(", ")})`,
  settle: `cubic-bezier(${bezierPoints.settle.join(", ")})`,
  swing: `cubic-bezier(${bezierPoints.swing.join(", ")})`,
} as const;

export const SPRINGS = {
  /** 分段器滑动底板与可中途打断的控件位移 */
  stiff: { type: "spring", stiffness: 560, damping: 32, mass: 0.55 } satisfies Transition,
} as const;

export const TRANSITIONS = {
  quick: { duration: DURATIONS.quick, ease: bezierPoints.punchy } satisfies Transition,
  short: { duration: DURATIONS.short, ease: bezierPoints.punchy } satisfies Transition,
  disclosure: { duration: DURATIONS.base, ease: bezierPoints.settle } satisfies Transition,
  surface: { duration: DURATIONS.base, ease: bezierPoints.punchy } satisfies Transition,
  refuse: { duration: DURATIONS.long, ease: bezierPoints.swing } satisfies Transition,
  segment: SPRINGS.stiff,
} as const;
