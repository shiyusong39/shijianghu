/**
 * 错题集：闯关里答错的行会进来；在错题集练习里连续答对 NEED 次，就移出去。
 *
 * 移出不是删数据——这一行的熟练度照常保留，以后再答错会重新进入错题集。
 * 与 battle.ts 一样，这里的全部是纯函数。
 */
import type { Library } from "./content";
import type { SaveData } from "./progress";
import { applyDrillAnswer } from "./srs";
import { buildQuestionBank } from "./questions";
import type { Question } from "./questions";
import type { Rng } from "./rng";
import type { QuestionMode } from "./schema";

/** 在错题集练习里连续答对多少次，一句错题才移出 */
export const DRILL_NEED = 3;
/** 答对但还没移出时，隔几题再出 */
const DRILL_GAP = 2;

export interface WrongEntry {
  /** 熟练度键 */
  key: string;
  poemId: string;
  /** 题干（上句或待辨认的句子） */
  prompt: string;
  /** 正确答案（下句或作者） */
  answer: string;
  /** 如“《春望》 · 杜甫” */
  heading: string;
  mode: QuestionMode;
  /** 已连续答对次数 */
  streak: number;
}

/** 这一题用的是哪种题型来复习：按行给接句题，作者键给作者题。 */
function modeForKey(key: string): QuestionMode[] {
  return key.endsWith(":author") ? ["author"] : ["next-line", "prev-line"];
}

/** 为某个熟练度键找到它第一次出现的关卡，生成对应的题目。 */
export function questionForKey(key: string, lib: Library, rng: Rng): Question | null {
  const poemId = key.split(":")[0];
  if (!poemId) return null;
  for (const { stage } of lib.stages.values()) {
    if (!stage.poems.includes(poemId)) continue;
    const bank = buildQuestionBank({ ...stage, modes: modeForKey(key) }, lib, rng);
    const q = bank.find((x) => x.key === key);
    if (q) return q;
  }
  return null;
}

/**
 * 从存档推导出错题集：答错过（作答次数多于答对次数）、且练习里还没连对满 NEED 次的行。
 */
export function wrongEntries(save: SaveData, lib: Library, rng: Rng): WrongEntry[] {
  const out: WrongEntry[] = [];
  for (const [key, stat] of Object.entries(save.lines)) {
    if (stat.seen <= stat.correct || stat.drillStreak >= DRILL_NEED) continue;
    const q = questionForKey(key, lib, rng);
    if (!q) continue;
    out.push({
      key,
      poemId: q.poemId,
      prompt: q.prompt,
      answer: q.options[q.answerIndex] ?? "",
      heading: q.heading,
      mode: q.mode,
      streak: stat.drillStreak,
    });
  }
  return out;
}

export interface DrillItem {
  question: Question;
  /** 本次练习里还需要答对几次才移出 */
  remaining: number;
}

export interface DrillTurn {
  key: string;
  correct: boolean;
}

export interface DrillState {
  items: Record<string, DrillItem>;
  queue: string[];
  current: string | null;
  phase: "question" | "feedback" | "done";
  last: DrillTurn | null;
  /** 本次练习里已移出的 */
  cleared: string[];
  /** 全部作答记录，结束时一次性写回存档 */
  log: DrillTurn[];
}

export function createDrill(questions: readonly Question[]): DrillState {
  const items: Record<string, DrillItem> = {};
  const queue: string[] = [];
  for (const q of questions) {
    if (items[q.key]) continue; // 同一行只练一次条目
    items[q.key] = { question: q, remaining: DRILL_NEED };
    queue.push(q.key);
  }
  return {
    items,
    queue: queue.slice(1),
    current: queue[0] ?? null,
    phase: queue.length > 0 ? "question" : "done",
    last: null,
    cleared: [],
    log: [],
  };
}

export function currentQuestion(state: DrillState): Question | null {
  return state.current ? (state.items[state.current]?.question ?? null) : null;
}

/** 把 key 重新排进队列：gap 为它前面隔几题。 */
function requeue(queue: string[], key: string, gap: number): string[] {
  const at = Math.min(gap, queue.length);
  return [...queue.slice(0, at), key, ...queue.slice(at)];
}

/** 作答。仅在 phase = question 时有效，非法选项视为答错。 */
export function drillAnswer(state: DrillState, optionIndex: number): DrillState {
  const question = currentQuestion(state);
  const key = state.current;
  const item = key ? state.items[key] : undefined;
  if (state.phase !== "question" || !question || !key || !item) return state;
  const correct = optionIndex === question.answerIndex;
  const remaining = correct ? item.remaining - 1 : DRILL_NEED;
  const cleared = remaining === 0;
  const turn: DrillTurn = { key, correct };
  return {
    ...state,
    items: { ...state.items, [key]: { ...item, remaining } },
    queue: cleared ? state.queue : requeue(state.queue, key, correct ? DRILL_GAP : 0),
    cleared: cleared ? [...state.cleared, key] : state.cleared,
    log: [...state.log, turn],
    last: turn,
    phase: "feedback",
  };
}

/** 进入下一题或结束。仅在 phase = feedback 时有效。 */
export function drillNext(state: DrillState): DrillState {
  if (state.phase !== "feedback") return state;
  const [next, ...rest] = state.queue;
  if (next === undefined) return { ...state, queue: [], current: null, phase: "done" };
  return { ...state, queue: rest, current: next, phase: "question" };
}

export interface DrillResult {
  total: number;
  cleared: number;
  correct: number;
  wrong: number;
  log: DrillTurn[];
}

export function finishDrill(state: DrillState): DrillResult | null {
  if (state.phase !== "done") return null;
  return {
    total: Object.keys(state.items).length,
    cleared: state.cleared.length,
    correct: state.log.filter((t) => t.correct).length,
    wrong: state.log.filter((t) => !t.correct).length,
    log: state.log,
  };
}

/** 把一次练习的作答记录写回存档。 */
export function applyDrillResult(save: SaveData, result: DrillResult, now: number): SaveData {
  const lines = { ...save.lines };
  for (const turn of result.log) {
    lines[turn.key] = applyDrillAnswer(lines[turn.key], turn.correct, now);
  }
  return { ...save, lines, updatedAt: now };
}
