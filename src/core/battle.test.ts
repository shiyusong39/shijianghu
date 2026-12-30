import { describe, expect, it } from "vitest";
import type { Question } from "./questions";
import { buildQuestionBank } from "./questions";
import { createRng } from "./rng";
import {
  COMBO_TIERS,
  advance,
  answerQuestion,
  comboTier,
  finishBattle,
  planBattle,
  startBattle,
  timeUp,
  type BattleConfig,
  type BattleState,
} from "./battle";
import { applyAnswer, emptyStat, isMastered, weightOf } from "./srs";
import { makeLibrary } from "../test/fixture";
import { buildLibrary } from "./content";
import { readDataDir } from "../../scripts/lib/load-content";

const lib = makeLibrary();

describe("真实内容的出题顺序", () => {
  const real = buildLibrary(readDataDir("data"));
  for (const id of ["frontier-1", "frontier-boss", "dufu-boss", "dufu-4"]) {
    it(`${id}：任意种子下，计划都是阅读顺序的子序列`, () => {
      const stage = real.stages.get(id)!.stage;
      for (let seed = 1; seed <= 15; seed++) {
        const rng = createRng(seed);
        const bank = buildQuestionBank(stage, real, rng);
        const plan = planBattle(bank, new Map(), 7, rng);
        // 参照顺序：整份题库（全部抽中）就是阅读顺序
        const reference = planBattle(bank, new Map(), bank.length, createRng(1));
        const ranks = plan.map((q) =>
          reference.findIndex((r) => r.key === q.key && r.mode === q.mode),
        );
        expect(ranks.every((r) => r >= 0)).toBe(true);
        expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
        // 同一作品的题不被别的作品打断：出现过的作品不再回头
        const poems = plan.map((q) => q.poemId);
        const distinct: string[] = [];
        for (const p of poems) if (distinct.at(-1) !== p) distinct.push(p);
        expect(new Set(distinct).size).toBe(distinct.length);
      }
    });
  }
});
const rng = createRng(7);
const bank = buildQuestionBank(lib.stages.get("st-1")!.stage, lib, rng);

const config: BattleConfig = {
  stageId: "st-1",
  questionCount: 5,
  timeLimitMs: 8000,
  perfectWindowMs: 3000,
  playerHearts: 3,
  enemy: { name: "测试敌", hp: 3, attack: 1 },
};

/** 按“总是答对/总是答错”驱动一局 */
function play(state: BattleState, answer: (q: Question) => number, elapsed = 1000): BattleState {
  let s = state;
  let guard = 0;
  while (s.phase === "question" || s.phase === "feedback") {
    if (guard++ > 100) throw new Error("战斗未在合理步数内结束");
    if (s.phase === "question") s = answerQuestion(s, s.current ? answer(s.current) : -1, elapsed);
    else s = advance(s);
  }
  return s;
}
const right = (q: Question): number => q.answerIndex;
const wrong = (q: Question): number => (q.answerIndex + 1) % q.options.length;

describe("planBattle", () => {
  it("同一种子得到同一份计划", () => {
    const a = planBattle(bank, new Map(), 5, createRng(1));
    const b = planBattle(bank, new Map(), 5, createRng(1));
    expect(a.map((q) => q.uid)).toEqual(b.map((q) => q.uid));
  });

  it("不放回，且不超过题库大小", () => {
    const plan = planBattle(bank, new Map(), 100, createRng(1));
    expect(plan).toHaveLength(bank.length);
    expect(new Set(plan.map((q) => q.uid)).size).toBe(plan.length);
  });

  const readingOrder = [
    "ci-yi:0:1",
    "ci-yi:0:2",
    "ci-yi:0:3",
    "ci-yi:1:1",
    "ci-yi:1:2",
    "ci-yi:1:3",
    "ci-yi:author", // 作者题排在该作品末尾
    "shi-er:0:1",
    "shi-er:0:2",
    "shi-er:0:3",
    "shi-er:author",
  ];

  it("整份题库开局时按作品阅读顺序排列，与种子无关", () => {
    for (let seed = 1; seed <= 10; seed++) {
      expect(planBattle(bank, new Map(), bank.length, createRng(seed)).map((q) => q.key)).toEqual(
        readingOrder,
      );
    }
  });

  it("只抽一部分时，抽中的题仍是阅读顺序的子序列，同一作品不被打散", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const keys = planBattle(bank, new Map(), 5, createRng(seed)).map((q) => q.key);
      const ranks = keys.map((k) => readingOrder.indexOf(k));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }
  });

  it("顺序排列后仍按熟练度抽题：已掌握的行很少被抽中", () => {
    const stats = new Map(bank.map((q) => [q.key, emptyStat()] as const));
    for (const [key] of [...stats].slice(0, Math.floor(bank.length / 2)))
      stats.set(key, { ...applyAnswer(stats.get(key), true, 0), p: 1 });
    let masteredPicked = 0;
    let total = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const plan = planBattle(bank, stats, 3, createRng(seed));
      masteredPicked += plan.filter((q) => weightOf(stats.get(q.key)) < 1).length;
      total += plan.length;
    }
    // 已掌握与未掌握各占一半，若完全随机应各抽到约 30；这里要求已掌握的远少于未掌握的
    expect(masteredPicked * 5).toBeLessThan(total - masteredPicked);
  });

  it("顺接与倒接混合时，围绕同一句的题相邻", () => {
    const both = buildQuestionBank(
      { ...lib.stages.get("st-1")!.stage, modes: ["prev-line", "next-line"] },
      lib,
      rng,
    );
    const plan = planBattle(both, new Map(), both.length, createRng(1));
    for (let i = 1; i < plan.length; i++) {
      const prev = plan[i - 1]!;
      const cur = plan[i]!;
      if (prev.key !== cur.key) continue;
      expect(prev.mode).toBe("next-line");
      expect(cur.mode).toBe("prev-line");
    }
  });

  it("题库为空时报错", () => {
    expect(() => planBattle([], new Map(), 3, rng)).toThrow(/题库为空/);
  });
});

describe("战斗流程", () => {
  it("全对且都很快：完美一击扣两血，三血敌人两题倒，满星", () => {
    const final = play(startBattle(planBattle(bank, new Map(), 5, rng), config), right, 100);
    expect(final.phase).toBe("won");
    expect(final.history).toHaveLength(2);
    expect(final.stats.perfect).toBe(2);
    const result = finishBattle(final)!;
    expect(result.stars).toBe(3);
    expect(result.accuracy).toBe(1);
  });

  it("普通答对一题扣一血", () => {
    const final = play(startBattle(planBattle(bank, new Map(), 5, rng), config), right, 7000);
    expect(final.phase).toBe("won");
    expect(final.history).toHaveLength(3);
    expect(final.stats.correct).toBe(3);
    expect(finishBattle(final)!.stars).toBe(3);
  });

  it("连错三次心血耗尽而败", () => {
    const final = play(startBattle(planBattle(bank, new Map(), 5, rng), config), wrong);
    expect(final.phase).toBe("lost");
    expect(final.endReason).toBe("no-hearts");
    const result = finishBattle(final)!;
    expect(result.stars).toBe(0);
    expect(result.won).toBe(false);
    expect(result.wrong).toBe(3);
  });

  it("连对达到称号节点时：额外扣 1 血，记录称号与连对数", () => {
    const big = { ...config, enemy: { name: "木桩", hp: 40, attack: 1 } };
    let s = startBattle(planBattle(bank, new Map(), bank.length, createRng(2)), big);
    const tiers: string[] = [];
    const damages: number[] = [];
    for (let i = 0; i < 6; i++) {
      s = advance(answerQuestion(s, right(s.current!), 7000));
      tiers.push(s.last?.tierHit ?? "");
      damages.push(s.last?.damage ?? 0);
    }
    expect(tiers).toEqual(["", "", "出口成章", "", "妙笔生花", ""]);
    expect(damages).toEqual([1, 1, 2, 1, 2, 1]);
    expect(s.combo).toBe(6);
    expect(s.bestCombo).toBe(6);
    expect(s.enemy.hp).toBe(40 - 8);
  });

  it("答错或超时后连对清零，之后重新计数", () => {
    const big = { ...config, enemy: { name: "木桩", hp: 40, attack: 1 } };
    let s = startBattle(planBattle(bank, new Map(), bank.length, createRng(2)), big);
    for (let i = 0; i < 2; i++) s = advance(answerQuestion(s, right(s.current!), 7000));
    s = advance(answerQuestion(s, wrong(s.current!), 7000));
    expect(s.combo).toBe(0);
    expect(s.last?.damage).toBe(0);
    s = advance(timeUp(s));
    expect(s.combo).toBe(0);
    for (let i = 0; i < 3; i++) s = advance(answerQuestion(s, right(s.current!), 7000));
    expect(s.last?.tierHit).toBe("出口成章");
    expect(s.bestCombo).toBe(3);
  });

  it("连对加成计入结算：最高连对随结果返回", () => {
    const big = { ...config, enemy: { name: "木桩", hp: 7, attack: 1 } };
    // 伤害依次为 1、1、2、1、2，第 5 题恰好打满 7 血，此时连对为 5
    const final = play(
      startBattle(planBattle(bank, new Map(), bank.length, createRng(2)), big),
      right,
      7000,
    );
    expect(final.phase).toBe("won");
    expect(finishBattle(final)?.bestCombo).toBe(5);
  });

  it("称号节点表是递增且从 3 开始", () => {
    expect(COMBO_TIERS.map((t) => t.at)).toEqual(
      [...COMBO_TIERS.map((t) => t.at)].sort((a, b) => a - b),
    );
    expect(COMBO_TIERS[0]!.at).toBe(3);
    expect(comboTier(4)).toBeNull();
  });

  it("答错的题会复仇：中间隔着两道题后再来一次", () => {
    const plan = planBattle(bank, new Map(), 8, createRng(3));
    let s = startBattle(plan, config);
    const first = s.current!;
    s = advance(answerQuestion(s, wrong(first), 1000));
    // 推进后：当前题是新题，队列里隔一题后就是被重新入队的那道
    expect(s.current?.key).not.toBe(first.key);
    expect(s.queue[0]?.key).not.toBe(first.key);
    expect(s.queue[1]?.key).toBe(first.key);
    expect(s.queue[1]?.uid).toBe(`${first.uid}r1`);
    expect(s.requeues[first.key]).toBe(1);
  });

  it("复仇的题最多再来一次", () => {
    let s = startBattle(planBattle(bank, new Map(), 8, createRng(3)), config);
    let guard = 0;
    const counts = new Map<string, number>();
    while ((s.phase === "question" || s.phase === "feedback") && guard++ < 100) {
      if (s.phase === "question") {
        counts.set(s.current!.key, (counts.get(s.current!.key) ?? 0) + 1);
        // 只对第一道题反复答错，其余答对，保证心血够用
        s = answerQuestion(
          s,
          s.current!.uid.startsWith("q0") ? wrong(s.current!) : right(s.current!),
          1000,
        );
      } else s = advance(s);
    }
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  });

  it("题目用尽而敌人未倒，判负", () => {
    // 敌人 3 血、只出 2 题：即使全对普通命中也只能扣 2 血
    const small = { ...config, questionCount: 2 };
    const final = play(startBattle(planBattle(bank, new Map(), 2, rng), small), right, 7000);
    expect(final.phase).toBe("lost");
    expect(final.endReason).toBe("exhausted");
  });

  it("扣到一半心血仍取胜得两星，更多损失得一星", () => {
    // 先答错两次，再一路答对
    let s = startBattle(planBattle(bank, new Map(), 8, createRng(5)), config);
    s = advance(answerQuestion(s, wrong(s.current!), 1000));
    s = advance(answerQuestion(s, wrong(s.current!), 1000));
    const final = play(s, right, 7000);
    expect(final.phase).toBe("won");
    expect(final.hearts).toBe(1);
    expect(finishBattle(final)!.stars).toBe(1);
  });

  it("超时按答错处理", () => {
    const s = startBattle(planBattle(bank, new Map(), 3, rng), config);
    const t = advance(timeUp(s));
    expect(t.hearts).toBe(config.playerHearts - 1);
    expect(t.history[0]?.outcome).toBe("timeout");
  });

  it("非法阶段与非法选项不会破坏状态", () => {
    const s = startBattle(planBattle(bank, new Map(), 3, rng), config);
    expect(advance(s)).toBe(s); // question 阶段不能 advance
    expect(answerQuestion(advance(answerQuestion(s, right(s.current!), 1000)), 0, 100).phase).toBe(
      "feedback",
    );
    const bad = answerQuestion(s, 99, 100);
    expect(bad.last?.outcome).toBe("wrong");
  });

  it("未结束时不产生结果", () => {
    expect(finishBattle(startBattle(planBattle(bank, new Map(), 3, rng), config))).toBeNull();
  });
});

describe("记忆模型", () => {
  it("答对逐步逼近 1，答错大幅回落", () => {
    let s = emptyStat();
    const trace: number[] = [];
    for (let i = 0; i < 5; i++) {
      s = applyAnswer(s, true, i);
      trace.push(s.p);
    }
    const expected = [0.35, 0.5775, 0.725375, 0.82149375, 0.8839709375];
    trace.forEach((p, i) => expect(p).toBeCloseTo(expected[i]!, 10));
    expect(isMastered(s)).toBe(true);
    const afterWrong = applyAnswer(s, false, 9);
    expect(afterWrong.p).toBeCloseTo(0.353588375, 10);
    expect(isMastered(afterWrong)).toBe(false);
    expect(afterWrong.seen).toBe(6);
    expect(afterWrong.correct).toBe(5);
  });

  it("没见过的新行权重最高，越熟练权重越低但不为零", () => {
    const fresh = { ...emptyStat(), seen: 1, p: 0 };
    expect(weightOf(undefined)).toBe(weightOf(emptyStat()));
    expect(weightOf(emptyStat())).toBeGreaterThan(weightOf(fresh));
    expect(weightOf(fresh)).toBeGreaterThan(weightOf({ ...fresh, p: 0.5 }));
    expect(weightOf({ ...fresh, p: 1 })).toBe(0.05);
  });
});
