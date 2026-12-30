/**
 * 记忆模型：每一“行”一个熟练度 p ∈ [0, 1]。
 *
 * - 答对：p 向 1 靠近，越接近 1 提升越慢
 * - 答错：p 大幅回落，该行会很快再次出现（即“错句复仇”）
 *
 * 刻意保持简单：v0.x 不做按天衰减，理由见 docs/ARCHITECTURE.md。
 */
import { z } from "zod";

export const CORRECT_GAIN = 0.35;
export const WRONG_RETAIN = 0.4;
/** 新行与生疏行的额外权重，保证没见过的内容优先出现 */
export const NOVELTY_BONUS = 0.1;
export const MIN_WEIGHT = 0.05;

export const lineStatSchema = z
  .object({
    p: z.number().min(0).max(1),
    seen: z.int().min(0),
    correct: z.int().min(0),
    lastSeenAt: z.number().int().nonnegative(),
    /** 在错题集练习里累计连续答对的次数；普通闯关不改变它。旧存档缺省为 0。 */
    drillStreak: z.int().min(0).default(0),
  })
  .strict();

export type LineStat = z.infer<typeof lineStatSchema>;

export function emptyStat(now = 0): LineStat {
  return { p: 0, seen: 0, correct: 0, lastSeenAt: now, drillStreak: 0 };
}

/** 普通闯关的一次作答：更新熟练度，不动错题集进度。 */
export function applyAnswer(stat: LineStat | undefined, correct: boolean, now: number): LineStat {
  const base = stat ?? emptyStat(now);
  const p = correct ? base.p + (1 - base.p) * CORRECT_GAIN : base.p * WRONG_RETAIN;
  return {
    p: Math.min(1, Math.max(0, p)),
    seen: base.seen + 1,
    correct: base.correct + (correct ? 1 : 0),
    lastSeenAt: now,
    drillStreak: base.drillStreak,
  };
}

/**
 * 错题集练习的一次作答：同样更新熟练度，并维护“连续答对”计数。
 * 答错则清零，重新从 0 计。
 */
export function applyDrillAnswer(
  stat: LineStat | undefined,
  correct: boolean,
  now: number,
): LineStat {
  const base = stat ?? emptyStat(now);
  return {
    ...applyAnswer(base, correct, now),
    drillStreak: correct ? base.drillStreak + 1 : 0,
  };
}

/** 选题权重：越生疏越容易抽到。 */
export function weightOf(stat: LineStat | undefined): number {
  if (!stat || stat.seen === 0) return 1 + NOVELTY_BONUS;
  return Math.max(MIN_WEIGHT, 1 - stat.p);
}

/** 熟练度阈值：达到即视为“已掌握”，用于统计与界面展示 */
export const MASTERY = 0.85;

export function isMastered(stat: LineStat | undefined): boolean {
  return (stat?.p ?? 0) >= MASTERY;
}
