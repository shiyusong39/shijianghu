/**
 * 错题集界面：列表 + 练习。不含规则判断，全部调用 core/drill 的纯函数。
 * 练习不限时，重点是记住，不是比快。
 */
import {
  createDrill,
  currentQuestion,
  drillAnswer,
  drillNext,
  finishDrill,
  type DrillResult,
  type DrillState,
  type WrongEntry,
} from "../core/drill";
import { DRILL_NEED } from "../core/drill";
import type { Question } from "../core/questions";
import { h, render } from "./dom";

const OPTION_KEYS = "ABCD";
const FEEDBACK_GOOD_MS = 900;

/** 列表页 */
export function wrongBookView(
  entries: readonly WrongEntry[],
  onBack: () => void,
  onStart: () => void,
): HTMLElement {
  const rows = entries.map((e) =>
    h(
      "li",
      { class: "wrong-row" },
      h("div", { class: "wrong-prompt", text: e.prompt }),
      h("div", { class: "wrong-answer", text: e.answer }),
      h(
        "div",
        { class: "wrong-src" },
        h("span", { text: e.heading }),
        h("span", {
          class: "streak",
          text: `${"●".repeat(e.streak)}${"○".repeat(DRILL_NEED - e.streak)}`,
        }),
      ),
    ),
  );
  return h(
    "main",
    { class: "page" },
    h(
      "header",
      { class: "page-head" },
      h("button", { class: "link back", text: "‹ 返回", onClick: onBack }),
      h("h1", { class: "title", text: "错题集" }),
      h("p", {
        class: "summary",
        text: `闯关里答错过的句子都在这里。练习时连续答对 ${DRILL_NEED} 次，它就会移出；中途答错则从头再计。`,
      }),
    ),
    entries.length === 0
      ? h("p", { class: "hint", text: "错题集是空的。" })
      : h("ol", { class: "wrong-list-flat" }, ...rows),
    h(
      "div",
      { class: "result-actions" },
      h("button", {
        class: "btn",
        attrs: { disabled: entries.length === 0 },
        text: "开始练习",
        onClick: onStart,
      }),
    ),
  );
}

/** 练习页：一次练习一个实例；有作答时结束时把结果交给 onFinish。 */
export class DrillView {
  private readonly state: DrillState;
  private readonly initialCount: number;

  constructor(
    questions: readonly Question[],
    private readonly onQuit: () => void,
    private readonly onFinish: (result: DrillResult) => void,
  ) {
    this.state = createDrill(questions);
    this.initialCount = Object.keys(this.state.items).length;
  }

  mount(): HTMLElement {
    const wrap = h("main", { class: "page battle drill" });
    if (this.state.phase === "done") this.finish(wrap, this.state);
    else this.paint(wrap, this.state);
    return wrap;
  }

  private paint(wrap: HTMLElement, state: DrillState): void {
    const question = currentQuestion(state);
    if (!question) return;
    const left = this.initialCount - state.cleared.length;
    const remaining = state.items[question.key]?.remaining ?? DRILL_NEED;
    const options = question.options.map((option, index) =>
      h(
        "button",
        {
          class: "option",
          dataset: { index: String(index) },
          onClick: () => this.resolve(wrap, drillAnswer(state, index), index),
        },
        h("span", { class: "option-key", text: OPTION_KEYS[index] ?? "" }),
        h("span", { class: "option-text", text: option }),
      ),
    );
    const done = DRILL_NEED - remaining;
    render(
      wrap,
      h(
        "header",
        { class: "battle-head" },
        h("button", { class: "link back", text: "‹ 退出", onClick: this.onQuit }),
        h("div", { class: "round", text: `还剩 ${left} 句` }),
        h(
          "div",
          {
            class: "hearts",
            attrs: { "aria-label": `这句已连对 ${done} 次，共需 ${DRILL_NEED} 次` },
          },
          ...Array.from({ length: DRILL_NEED }, (_, i) =>
            h("span", { class: i < done ? "heart on" : "heart", text: "♥" }),
          ),
        ),
      ),
      h(
        "section",
        { class: "prompt-card" },
        h("div", { class: "prompt-heading", text: question.heading }),
        h("div", { class: "prompt-text", text: question.prompt }),
        h("div", { class: "prompt-hint", text: question.hint }),
      ),
      h("div", { class: "options" }, ...options),
    );
  }

  private resolve(wrap: HTMLElement, state: DrillState, chosenIndex: number): void {
    const last = state.last;
    const question = last ? state.items[last.key]?.question : undefined;
    if (!last || !question) return;
    const answer = question.options[question.answerIndex] ?? "";
    for (const el of wrap.querySelectorAll<HTMLButtonElement>(".option")) {
      el.disabled = true;
      const index = Number(el.dataset.index);
      if (index === question.answerIndex) el.classList.add("correct");
      else if (index === chosenIndex) el.classList.add("wrong");
    }
    const options = wrap.querySelector(".options");
    if (!options) return;
    const justCleared = last.correct && state.items[last.key]?.remaining === 0;
    options.appendChild(
      h(
        "div",
        { class: `feedback ${last.correct ? "good" : "bad"}`, attrs: { "aria-live": "polite" } },
        h("span", { class: "feedback-line", text: this.couplet(question, answer) }),
        h("span", {
          class: "feedback-note",
          text: last.correct
            ? justCleared
              ? "移出错题集"
              : `还要再答对 ${state.items[last.key]?.remaining ?? 0} 次`
            : "从头再计，下一题重出",
        }),
      ),
    );
    const proceed = (): void => {
      const next = drillNext(state);
      if (next.phase === "done") this.finish(wrap, next);
      else this.paint(wrap, next);
    };
    if (last.correct) window.setTimeout(proceed, FEEDBACK_GOOD_MS);
    else options.appendChild(h("button", { class: "btn", text: "下一题", onClick: proceed }));
  }

  private couplet(question: Question, answer: string): string {
    if (question.mode === "author") return `${question.prompt} —— ${answer}`;
    return question.mode === "prev-line"
      ? `${answer}，${question.prompt}`
      : `${question.prompt}，${answer}`;
  }

  private finish(wrap: HTMLElement, state: DrillState): void {
    const result = finishDrill(state);
    if (!result) return;
    if (result.log.length > 0) this.onFinish(result);
    render(
      wrap,
      h(
        "section",
        { class: `result ${result.cleared > 0 ? "won" : "lost"}` },
        h("div", { class: "result-kicker", text: "练习结束" }),
        h("h1", { class: "result-title", text: `移出 ${result.cleared} 句` }),
        h(
          "dl",
          { class: "result-stats" },
          h("div", {}, h("dt", { text: "本次练习" }), h("dd", { text: String(result.total) })),
          h("div", {}, h("dt", { text: "答对" }), h("dd", { text: String(result.correct) })),
          h("div", {}, h("dt", { text: "答错" }), h("dd", { text: String(result.wrong) })),
          h(
            "div",
            {},
            h("dt", { text: "还留着" }),
            h("dd", { text: String(result.total - result.cleared) }),
          ),
        ),
        h("p", {
          class: "hint",
          text:
            result.cleared < result.total
              ? `还有 ${result.total - result.cleared} 句留在错题集里，再来一轮。`
              : "这一轮的错题全部移出。",
        }),
        h(
          "div",
          { class: "result-actions" },
          h("button", { class: "btn", text: "返回错题集", onClick: this.onQuit }),
        ),
      ),
    );
  }
}
