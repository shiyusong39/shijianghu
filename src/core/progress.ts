/**
 * 进度存档：纯数据 + 纯函数。实际的读写（localStorage）在 ui/storage.ts。
 */
import { z } from "zod";
import type { Library } from "./content";
import type { BattleResult } from "./battle";
import { applyAnswer, lineStatSchema } from "./srs";

export const SAVE_VERSION = 1;

export const stageRecordSchema = z
  .object({
    cleared: z.boolean(),
    stars: z.int().min(0).max(3),
    bestAccuracy: z.number().min(0).max(1),
    attempts: z.int().min(0),
  })
  .strict();

export const saveSchema = z
  .object({
    version: z.literal(SAVE_VERSION),
    lines: z.record(z.string(), lineStatSchema),
    stages: z.record(z.string(), stageRecordSchema),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();

export type StageRecord = z.infer<typeof stageRecordSchema>;
export type SaveData = z.infer<typeof saveSchema>;

export function createEmptySave(now = 0): SaveData {
  return { version: SAVE_VERSION, lines: {}, stages: {}, updatedAt: now };
}

/** 解析存档；结构不合法或版本不兼容时返回 null（调用方回退到新存档）。 */
export function parseSave(raw: unknown): SaveData | null {
  const parsed = saveSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function applyBattleResult(save: SaveData, result: BattleResult, now: number): SaveData {
  const lines = { ...save.lines };
  for (const turn of result.history) {
    lines[turn.question.key] = applyAnswer(
      lines[turn.question.key],
      turn.outcome === "perfect" || turn.outcome === "correct",
      now,
    );
  }
  const prev = save.stages[result.stageId];
  return {
    version: SAVE_VERSION,
    lines,
    stages: {
      ...save.stages,
      [result.stageId]: {
        cleared: (prev?.cleared ?? false) || result.won,
        stars: Math.max(prev?.stars ?? 0, result.stars),
        bestAccuracy: Math.max(prev?.bestAccuracy ?? 0, result.accuracy),
        attempts: (prev?.attempts ?? 0) + 1,
      },
    },
    updatedAt: now,
  };
}

export function stageRecord(save: SaveData, stageId: string): StageRecord | null {
  return save.stages[stageId] ?? null;
}

/** 章内的关按顺序解锁；章的第一关取决于章的依赖关卡是否通关。 */
export function isStageUnlocked(save: SaveData, lib: Library, stageId: string): boolean {
  const entry = lib.stages.get(stageId);
  if (!entry) return false;
  const { stage, chapter } = entry;
  const index = chapter.stages.indexOf(stage);
  if (index < 0) return false;
  if (index === 0) return chapter.requires.every((id) => save.stages[id]?.cleared ?? false);
  const previous = chapter.stages[index - 1];
  return previous ? (save.stages[previous.id]?.cleared ?? false) : false;
}

export function isChapterUnlocked(save: SaveData, lib: Library, chapterId: string): boolean {
  const chapter = lib.chapters.get(chapterId);
  if (!chapter) return false;
  return chapter.requires.every((id) => save.stages[id]?.cleared ?? false);
}

export interface MasterySummary {
  seen: number;
  mastered: number;
}

/** 已学/已掌握行数（仅统计存档里出现过的键）。 */
export function masterySummary(save: SaveData, mastery = 0.85): MasterySummary {
  let seen = 0;
  let mastered = 0;
  for (const stat of Object.values(save.lines)) {
    if (stat.seen === 0) continue;
    seen += 1;
    if (stat.p >= mastery) mastered += 1;
  }
  return { seen, mastered };
}
