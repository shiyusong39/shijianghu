import { describe, expect, it } from "vitest";
import {
  DRILL_NEED,
  applyDrillResult,
  createDrill,
  currentQuestion,
  drillAnswer,
  drillNext,
  finishDrill,
  wrongEntries,
} from "./drill";
import { buildQuestionBank } from "./questions";
import { createRng } from "./rng";
import { applyAnswer, applyDrillAnswer } from "./srs";
import { applyBattleResult, createEmptySave } from "./progress";
import type { BattleResult, TurnRecord } from "./battle";
import { makeLibrary } from "../test/fixture";

const lib = makeLibrary();
const rng = createRng(11);

/** 造一条作答记录 */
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
function battleResult(history: TurnRecord[]): BattleResult {
  const ok = history.filter((t) => t.outcome === "correct").length;
  return {
    stageId: "st-1",
    won: true,
    stars: 3,
    accuracy: history.length ? ok / history.length : 0,
    answered: history.length,
    perfect: 0,
    wrong: history.length - ok,
    bestCombo: 0,
    history,
  };
}

describe("错题集的推导", () => {
  it("闯关里答错过的行进入错题集，答对的不进", () => {
    const save = applyBattleResult(
      createEmptySave(0),
      battleResult([turn("ci-yi:0:1", true), turn("ci-yi:0:2", false)]),
      1,
    );
    const entries = wrongEntries(save, lib, rng);
    expect(entries.map((e) => e.key)).toEqual(["ci-yi:0:2"]);
    expect(entries[0]?.answer).toBe("上片第三句");
    expect(entries[0]?.prompt).toBe("上片第二句");
    expect(entries[0]?.heading).toBe("《渔家傲》 · 甲");
  });

  it("练习里连对满 3 次后移出；熟练度保留", () => {
    let save = applyBattleResult(createEmptySave(0), battleResult([turn("ci-yi:0:1", false)]), 1);
    expect(wrongEntries(save, lib, rng)).toHaveLength(1);
    for (let i = 0; i < DRILL_NEED; i++)
      save = applyDrillResult(
        save,
        { total: 1, cleared: 1, correct: 1, wrong: 0, log: [{ key: "ci-yi:0:1", correct: true }] },
        i + 2,
      );
    expect(wrongEntries(save, lib, rng)).toHaveLength(0);
    expect(save.lines["ci-yi:0:1"]?.drillStreak).toBe(3);
    expect(save.lines["ci-yi:0:1"]?.p).toBeGreaterThan(0.5);
  });

  it("移出后再答错会重新进入，并从头计数", () => {
    const save = createEmptySave(0);
    save.lines["ci-yi:0:1"] = applyDrillAnswer(undefined, true, 0);
    for (let i = 0; i < 2; i++)
      save.lines["ci-yi:0:1"] = applyDrillAnswer(save.lines["ci-yi:0:1"], true, 0);
    // 只有 3 次答对、从未答错：不在错题集里
    expect(wrongEntries(save, lib, rng)).toHaveLength(0);
    save.lines["ci-yi:0:1"] = applyDrillAnswer(save.lines["ci-yi:0:1"], false, 0);
    expect(wrongEntries(save, lib, rng)).toHaveLength(1);
    expect(save.lines["ci-yi:0:1"]?.drillStreak).toBe(0);
  });

  it("普通闯关答对不改变练习进度", () => {
    let save = applyBattleResult(createEmptySave(0), battleResult([turn("ci-yi:0:1", false)]), 1);
    save = applyBattleResult(
      save,
      battleResult([turn("ci-yi:0:1", true), turn("ci-yi:0:1", true)]),
      2,
    );
    expect(save.lines["ci-yi:0:1"]?.drillStreak).toBe(0);
    expect(wrongEntries(save, lib, rng)).toHaveLength(1);
  });

  it("作者键用作者题复习", () => {
    const save = applyBattleResult(
      createEmptySave(0),
      battleResult([turn("shi-er:author", false)]),
      1,
    );
    const entry = wrongEntries(save, lib, rng)[0]!;
    expect(entry.mode).toBe("author");
    expect(entry.answer).toBe("乙");
  });

  it("旧存档没有 drillStreak 字段也能读出", async () => {
    const { parseSave } = await import("./progress");
    const parsed = parseSave({
      version: 1,
      lines: { k: { p: 0.2, seen: 1, correct: 0, lastSeenAt: 1 } },
      stages: {},
      updatedAt: 1,
    });
    expect(parsed?.lines["k"]?.drillStreak).toBe(0);
  });
});

describe("错题集练习流程", () => {
  const keys = ["ci-yi:0:1", "ci-yi:0:2", "ci-yi:0:3"];
  const questions = keys.map((k) => {
    const q = buildQuestionBank(
      { ...lib.stages.get("st-1")!.stage, modes: ["next-line"] },
      lib,
      rng,
    ).find((x) => x.key === k);
    if (!q) throw new Error(`夹具缺少 ${k}`);
    return q;
  });
  const right = (q: { answerIndex: number }) => q.answerIndex;
  const wrong = (q: { answerIndex: number; options: string[] }) =>
    (q.answerIndex + 1) % q.options.length;

  it("答对一句要三次才移出，中间隔着其他题", () => {
    let s = createDrill(questions);
    const first = s.current!;
    s = drillNext(drillAnswer(s, right(currentQuestion(s)!)));
    expect(s.items[first]!.remaining).toBe(DRILL_NEED - 1);
    expect(s.cleared).toHaveLength(0);
    // 推进后：下一题是别的句子，再下一题它就回来
    expect(s.current).not.toBe(first);
    expect(s.queue.indexOf(first)).toBe(1);
  });

  it("全部移出后结束，记录每一次作答", () => {
    let s = createDrill(questions);
    let guard = 0;
    while (s.phase !== "done" && guard++ < 200) {
      if (s.phase === "question") s = drillAnswer(s, right(currentQuestion(s)!));
      else s = drillNext(s);
    }
    expect(s.phase).toBe("done");
    expect(s.cleared.sort()).toEqual([...keys].sort());
    const result = finishDrill(s)!;
    expect(result.total).toBe(3);
    expect(result.cleared).toBe(3);
    expect(result.correct).toBe(3 * DRILL_NEED);
    expect(result.wrong).toBe(0);
    // 写回存档后，三句都应移出错题集（先让它们“进过错题集”）
    let save = createEmptySave(0);
    for (const k of keys) save.lines[k] = applyAnswer(undefined, false, 0);
    save = applyDrillResult(save, result, 9);
    expect(wrongEntries(save, lib, rng)).toHaveLength(0);
  });

  it("中途答错，这句从 0 重计，并且下一题立刻重出", () => {
    let s = createDrill(questions);
    s = drillAnswer(s, right(currentQuestion(s)!));
    s = drillNext(s);
    const second = s.current!;
    s = drillAnswer(s, wrong(currentQuestion(s)!)); // 答错
    expect(s.items[second]!.remaining).toBe(DRILL_NEED);
    expect(s.queue[0]).toBe(second);
    expect(s.cleared).toHaveLength(0);
  });

  it("空错题集直接是结束状态", () => {
    const s = createDrill([]);
    expect(s.phase).toBe("done");
    expect(finishDrill(s)).toEqual({ total: 0, cleared: 0, correct: 0, wrong: 0, log: [] });
  });

  it("非法阶段上的调用是空操作", () => {
    const s = createDrill(questions);
    expect(drillNext(s)).toBe(s);
    const after = drillAnswer(s, right(currentQuestion(s)!));
    expect(drillAnswer(after, 0)).toBe(after);
    expect(finishDrill(s)).toBeNull();
  });
});
