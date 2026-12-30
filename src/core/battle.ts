/**
 * 战斗：纯函数状态机。不读时钟、不碰界面——时间由调用方以 elapsedMs 传入，
 * 因此可以在测试里完整回放一局。
 *
 * 流程：question --answer/timeUp--> feedback --advance--> question | won | lost
 */
import { weightOf } from "./srs";
import type { LineStat } from "./srs";
import type { Question } from "./questions";
import type { Rng } from "./rng";
import type { Enemy } from "./schema";

export type Outcome = "perfect" | "correct" | "wrong" | "timeout";

export interface TurnRecord {
  question: Question;
  outcome: Outcome;
  chosen: string | null;
  /** 本回合对敌人造成的伤害 */
  damage: number;
  /** 本回合结束后的连对数 */
  combo: number;
  /** 本回合触发的连对称号；未触发为 null */
  tierHit: string | null;
}

/** 连对称号：连续答对达到 at 题时触发挥剑特效，并额外造成 COMBO_BONUS 点伤害 */
export const COMBO_TIERS = [
  { at: 3, name: "出口成章" },
  { at: 5, name: "妙笔生花" },
  { at: 8, name: "一气呵成" },
  { at: 12, name: "诗成泣鬼神" },
] as const;

export function comboTier(combo: number): string | null {
  return COMBO_TIERS.find((t) => t.at === combo)?.name ?? null;
}

export interface BattleConfig {
  stageId: string;
  questionCount: number;
  timeLimitMs: number;
  perfectWindowMs: number;
  playerHearts: number;
  enemy: Enemy;
}

export interface BattleState {
  stageId: string;
  round: number;
  queue: Question[];
  current: Question | null;
  maxHearts: number;
  hearts: number;
  enemy: Enemy & { maxHp: number };
  timeLimitMs: number;
  perfectWindowMs: number;
  stats: { correct: number; perfect: number; wrong: number; timeout: number };
  /** 当前连续答对数；答错或超时清零 */
  combo: number;
  bestCombo: number;
  history: TurnRecord[];
  last: TurnRecord | null;
  phase: "question" | "feedback" | "won" | "lost";
  endReason: "enemy-defeated" | "no-hearts" | "exhausted" | null;
  /** 每道题最多被“复仇”重新入队的次数 */
  requeues: Record<string, number>;
}

export const MAX_REQUEUES = 1;
/** 答错后，该题隔多少道题再次出现 */
export const REQUEUE_DELAY = 2;
const PERFECT_DAMAGE = 2;
const NORMAL_DAMAGE = 1;
const COMBO_BONUS = 1;

/** 题目的“阅读顺序”键：作品先后 → 阕 → 答案行 → 题型；作者题排在该作品末尾。 */
function readingOrder(q: Question, poemOrder: ReadonlyMap<string, number>): number[] {
  const poem = poemOrder.get(q.poemId) ?? Number.MAX_SAFE_INTEGER;
  if (q.key.endsWith(":author")) return [poem, Number.MAX_SAFE_INTEGER, 0, 2];
  const parts = q.key.split(":");
  const stanza = Number(parts[1] ?? 0);
  const line = Number(parts[2] ?? 0);
  return [poem, stanza, line, q.mode === "next-line" ? 0 : 1];
}

function compareReadingOrder(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * 抽题并排序，得到一局的开局计划。
 *
 * 抽哪些题：按熟练度加权随机（Efraimidis–Spirakis，无放回）——生疏的行更容易被抽到，
 * 但已掌握的行也可能抽到，复习同样要发生。
 * 按什么顺序：一律按作品的阅读顺序排列，一首诗从头背到尾再进下一首，
 * 玩家感受到的是“在背这一首”，而不是被打散的随机句。
 */
export function planBattle(
  bank: readonly Question[],
  stats: ReadonlyMap<string, LineStat>,
  questionCount: number,
  rng: Rng,
): Question[] {
  if (bank.length === 0) throw new Error("题库为空，无法开局");
  const keyed = bank.map((q) => ({
    q,
    // 权重为 0 时 key 为 0，排在最后
    k: Math.pow(rng.next(), 1 / weightOf(stats.get(q.key))),
  }));
  keyed.sort((a, b) => b.k - a.k);
  const chosen = keyed.slice(0, Math.min(questionCount, bank.length)).map((x) => x.q);
  const poemOrder = new Map<string, number>();
  // 作品先后以题库顺序为准（题库按关卡的作品列表生成）
  bank.forEach((q) => {
    if (!poemOrder.has(q.poemId)) poemOrder.set(q.poemId, poemOrder.size);
  });
  return chosen
    .map((q) => ({ q, order: readingOrder(q, poemOrder) }))
    .sort((a, b) => compareReadingOrder(a.order, b.order))
    .map((x) => x.q);
}

export function startBattle(plan: readonly Question[], config: BattleConfig): BattleState {
  if (plan.length === 0) throw new Error("开局计划为空");
  const [first, ...rest] = plan;
  if (!first) throw new Error("开局计划为空");
  return {
    stageId: config.stageId,
    round: 1,
    queue: rest,
    current: first,
    maxHearts: config.playerHearts,
    hearts: config.playerHearts,
    enemy: { ...config.enemy, maxHp: config.enemy.hp },
    timeLimitMs: config.timeLimitMs,
    perfectWindowMs: config.perfectWindowMs,
    stats: { correct: 0, perfect: 0, wrong: 0, timeout: 0 },
    combo: 0,
    bestCombo: 0,
    history: [],
    last: null,
    phase: "question",
    endReason: null,
    requeues: {},
  };
}

function settle(
  state: BattleState,
  outcome: Outcome,
  chosen: string | null,
  baseDamage: number,
): BattleState {
  const good = outcome === "perfect" || outcome === "correct";
  const combo = good ? state.combo + 1 : 0;
  const tierHit = good ? comboTier(combo) : null;
  const damage = baseDamage + (tierHit ? COMBO_BONUS : 0);
  const enemyHp = Math.max(0, state.enemy.hp - damage);
  const hearts =
    outcome === "wrong" || outcome === "timeout"
      ? Math.max(0, state.hearts - state.enemy.attack)
      : state.hearts;
  const record: TurnRecord = {
    question: state.current as Question,
    outcome,
    chosen,
    damage,
    combo,
    tierHit,
  };
  return {
    ...state,
    hearts,
    enemy: { ...state.enemy, hp: enemyHp },
    last: record,
    history: [...state.history, record],
    combo,
    bestCombo: Math.max(state.bestCombo, combo),
    stats: {
      ...state.stats,
      [outcome]: state.stats[outcome] + 1,
    },
    phase: "feedback",
  };
}

function isCorrect(state: BattleState, optionIndex: number): boolean {
  return (
    state.current?.options[optionIndex] !== undefined && optionIndex === state.current.answerIndex
  );
}

/** 玩家作答。仅在 phase = question 时有效，非法选项视为答错。 */
export function answerQuestion(
  state: BattleState,
  optionIndex: number,
  elapsedMs: number,
): BattleState {
  if (state.phase !== "question" || !state.current) return state;
  const correct = isCorrect(state, optionIndex);
  const perfect = correct && elapsedMs <= state.perfectWindowMs;
  const outcome: Outcome = perfect ? "perfect" : correct ? "correct" : "wrong";
  return settle(
    state,
    outcome,
    state.current.options[optionIndex] ?? null,
    correct ? (perfect ? PERFECT_DAMAGE : NORMAL_DAMAGE) : 0,
  );
}

/** 限时已到。 */
export function timeUp(state: BattleState): BattleState {
  if (state.phase !== "question" || !state.current) return state;
  return settle(state, "timeout", null, 0);
}

/** 进入下一题或结束。仅在 phase = feedback 时有效。 */
export function advance(state: BattleState): BattleState {
  if (state.phase !== "feedback") return state;

  if (state.enemy.hp <= 0)
    return { ...state, phase: "won", endReason: "enemy-defeated", current: null };
  if (state.hearts <= 0) return { ...state, phase: "lost", endReason: "no-hearts", current: null };

  // 答错的题“复仇”：隔几题后再来一次
  const last = state.last;
  const used = last ? (state.requeues[last.question.key] ?? 0) : 0;
  const shouldRequeue =
    last !== null &&
    (last.outcome === "wrong" || last.outcome === "timeout") &&
    used < MAX_REQUEUES &&
    state.queue.length > 0;

  let next = state;
  if (last && shouldRequeue) {
    const again: Question = { ...last.question, uid: `${last.question.uid}r${used + 1}` };
    const at = Math.min(REQUEUE_DELAY, state.queue.length);
    next = {
      ...state,
      queue: [...state.queue.slice(0, at), again, ...state.queue.slice(at)],
      requeues: { ...state.requeues, [last.question.key]: used + 1 },
    };
  }

  const [upcoming, ...rest] = next.queue;
  if (!upcoming) return { ...next, phase: "lost", endReason: "exhausted", current: null };
  return { ...next, queue: rest, current: upcoming, round: next.round + 1, phase: "question" };
}

export interface BattleResult {
  stageId: string;
  won: boolean;
  stars: 0 | 1 | 2 | 3;
  /** 正确率（含完美），按作答题数计 */
  accuracy: number;
  answered: number;
  perfect: number;
  wrong: number;
  bestCombo: number;
  history: TurnRecord[];
}

export function finishBattle(state: BattleState): BattleResult | null {
  if (state.phase !== "won" && state.phase !== "lost") return null;
  const answered = state.history.length;
  const wrong = state.stats.wrong + state.stats.timeout;
  const accuracy = answered === 0 ? 0 : (state.stats.correct + state.stats.perfect) / answered;
  let stars: 0 | 1 | 2 | 3 = 0;
  if (state.phase === "won") {
    stars = state.hearts === state.maxHearts ? 3 : state.hearts * 2 > state.maxHearts ? 2 : 1;
  }
  return {
    stageId: state.stageId,
    won: state.phase === "won",
    stars,
    accuracy,
    answered,
    perfect: state.stats.perfect,
    wrong,
    bestCombo: state.bestCombo,
    history: state.history,
  };
}
