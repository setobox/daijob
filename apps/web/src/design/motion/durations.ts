/**
 * 交互动效时长，单位为秒。
 */
export const DURATIONS = {
  /** 悬停色变、微反馈、离场：干脆利落 */
  quick: 0.14,
  /** 状态行、徽标、淡入切换 */
  short: 0.2,
  /** 高度展开（Disclosure）、面板滑入、分段滑块 */
  base: 0.26,
  /** 整块视图切换、拒绝轻抖动 */
  long: 0.36,
  /** 首次强调提示或完成脉冲 */
  slow: 0.55,
} as const;

export type DurationId = keyof typeof DURATIONS;

export const STAGGERS = {
  /** 列表行与卡片按阅读顺序错峰出现 */
  row: 0.04,
} as const;
