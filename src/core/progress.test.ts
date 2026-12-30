import { describe, expect, it } from "vitest";
import type { BattleResult } from "./battle";
import type { TurnRecord } from "./battle";
import {
  SAVE_VERSION,
  applyBattleResult,
  createEmptySave,
  isStageUnlocked,
  masterySummary,
  parseSave,
  stageRecord,
} from "./progress";
import { makeLibrary } from "../test/fixture";

const lib = makeLibrary();

function turn(key: string, ok: boolean): TurnRecord {
  return {
    question: {
      uid: "q",
      mode: "next-line",
      poemId: "ci-yi",
      key,
      heading: "",
      prompt: "",
      hint: "",
      options: ["a", "b"],
      answerIndex: 0,
      lenient: false,
    },
    outcome: ok ? "correct" : "wrong",
    chosen: ok ? "a" : "b",
    damage: ok ? 1 : 0,
    combo: ok ? 1 : 0,
    tierHit: null,
  };
}

function result(
  stageId: string,
  won: boolean,
  stars: 0 | 1 | 2 | 3,
  history: TurnRecord[],
): BattleResult {
  const okCount = history.filter((t) => t.outcome === "correct").length;
  return {
    stageId,
    won,
    stars,
    accuracy: history.length ? okCount / history.length : 0,
    answered: history.length,
    perfect: 0,
    wrong: history.length - okCount,
    bestCombo: 0,
    history,
  };
}

describe("存档", () => {
  it("新存档为空且版本正确", () => {
    const save = createEmptySave(100);
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.lines).toEqual({});
    expect(save.stages).toEqual({});
    expect(save.updatedAt).toBe(100);
  });

  it("解析合法存档，拒绝损坏或不兼容的存档", () => {
    const save = createEmptySave(1);
    expect(parseSave(save)).toEqual(save);
    expect(parseSave({ ...save, version: 999 })).toBeNull();
    expect(parseSave({ ...save, lines: { a: { p: 2 } } })).toBeNull();
    expect(parseSave(null)).toBeNull();
    expect(parseSave("oops")).toBeNull();
  });
});

describe("applyBattleResult", () => {
  it("按作答记录更新每一行的熟练度", () => {
    const save = applyBattleResult(
      createEmptySave(0),
      result("st-1", true, 3, [turn("k1", true), turn("k1", true), turn("k2", false)]),
      50,
    );
    expect(save.lines["k1"]!.seen).toBe(2);
    expect(save.lines["k1"]!.correct).toBe(2);
    expect(save.lines["k1"]!.p).toBeCloseTo(0.5775, 10);
    expect(save.lines["k2"]!.p).toBe(0);
    expect(save.lines["k2"]!.lastSeenAt).toBe(50);
    expect(save.updatedAt).toBe(50);
  });

  it("关卡记录只升不降，尝试次数累加", () => {
    const first = applyBattleResult(
      createEmptySave(0),
      result("st-1", true, 3, [turn("k1", true)]),
      1,
    );
    const second = applyBattleResult(first, result("st-1", false, 0, [turn("k1", false)]), 2);
    const record = stageRecord(second, "st-1")!;
    expect(record.cleared).toBe(true);
    expect(record.stars).toBe(3);
    expect(record.bestAccuracy).toBe(1);
    expect(record.attempts).toBe(2);
  });
});

describe("解锁", () => {
  it("首关默认开启，后续关卡需通关前一关", () => {
    const save = createEmptySave(0);
    expect(isStageUnlocked(save, lib, "st-1")).toBe(true);
    expect(isStageUnlocked(save, lib, "st-2")).toBe(false);
    const cleared = applyBattleResult(save, result("st-1", true, 3, []), 1);
    expect(isStageUnlocked(cleared, lib, "st-2")).toBe(true);
  });

  it("章的依赖关卡全部通关后才开放", () => {
    const save = applyBattleResult(createEmptySave(0), result("st-2", false, 0, []), 1);
    expect(isStageUnlocked(save, lib, "st-3")).toBe(false);
    const done = applyBattleResult(save, result("st-2", true, 1, []), 2);
    expect(isStageUnlocked(done, lib, "st-3")).toBe(true);
  });

  it("未知关卡始终锁定", () => {
    expect(isStageUnlocked(createEmptySave(0), lib, "nope")).toBe(false);
  });
});

describe("masterySummary", () => {
  it("只统计学过的行", () => {
    let save = createEmptySave(0);
    for (let i = 0; i < 6; i++)
      save = applyBattleResult(save, result("st-1", true, 3, [turn("a", true)]), i);
    save = applyBattleResult(save, result("st-1", true, 3, [turn("b", false)]), 9);
    expect(masterySummary(save)).toEqual({ seen: 2, mastered: 1 });
  });
});
