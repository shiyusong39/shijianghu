/**
 * 应用外壳：四个界面（首页、章节、战斗、结算）和一个极简的路由状态。
 * UI 层不做任何游戏规则判断，所有状态变更都调用 core 层的纯函数。
 */
import type { Library } from "../core/content";
import { defaultEnemy, defaultQuestionCount, poemFullTitle } from "../core/content";
import type { BattleConfig, BattleResult, BattleState, TurnRecord } from "../core/battle";
import {
  COMBO_TIERS,
  advance,
  answerQuestion,
  finishBattle,
  planBattle,
  startBattle,
  timeUp,
} from "../core/battle";
import { buildQuestionBank, type Question } from "../core/questions";
import { applyDrillResult, questionForKey, wrongEntries, type WrongEntry } from "../core/drill";
import { createRng, randomSeed } from "../core/rng";
import type { SaveData } from "../core/progress";
import { applyBattleResult, isStageUnlocked, masterySummary, stageRecord } from "../core/progress";
import type { Chapter, Stage } from "../core/schema";
import { h, percent, render, stars } from "./dom";
import type { SaveStore } from "./storage";
import { DrillView, wrongBookView } from "./drill-view";

type Screen =
  | { name: "home" }
  | { name: "chapter"; chapterId: string }
  | { name: "battle"; chapterId: string; stage: Stage }
  | { name: "wrongbook" }
  | { name: "drill" };

const LEVEL_LABEL = { primary: "小学", junior: "初中", senior: "高中" } as const;
const OPTION_KEYS = "ABCD";
const CORRECT_FEEDBACK_MS = 1500;

export class App {
  private readonly root: HTMLElement;
  private readonly lib: Library;
  private readonly store: SaveStore;
  private save: SaveData;
  private screen: Screen = { name: "home" };
  private timer = 0;

  constructor(root: HTMLElement, lib: Library, store: SaveStore) {
    this.root = root;
    this.lib = lib;
    this.store = store;
    this.save = store.load();
  }

  start(): void {
    this.screen = { name: "home" };
    this.render();
  }

  private go(screen: Screen): void {
    this.screen = screen;
    this.render();
  }

  private persist(save: SaveData): void {
    this.save = save;
    this.store.save(save);
  }

  private render(): void {
    window.cancelAnimationFrame(this.timer);
    const view =
      this.screen.name === "home"
        ? this.homeView()
        : this.screen.name === "chapter"
          ? this.chapterView(this.screen.chapterId)
          : this.screen.name === "battle"
            ? this.battleView(this.screen.stage, this.screen.chapterId)
            : this.screen.name === "wrongbook"
              ? this.wrongBookView()
              : this.drillView();
    render(this.root, view);
  }

  private wrongEntries(): WrongEntry[] {
    return wrongEntries(this.save, this.lib, createRng(randomSeed()));
  }

  // ---------- 错题集 ----------

  private wrongBookView(): HTMLElement {
    return wrongBookView(
      this.wrongEntries(),
      () => this.go({ name: "home" }),
      () => this.go({ name: "drill" }),
    );
  }

  private drillView(): HTMLElement {
    const rng = createRng(randomSeed());
    const questions = this.wrongEntries()
      .map((e) => questionForKey(e.key, this.lib, rng))
      .filter((q): q is Question => q !== null);
    return new DrillView(
      questions,
      () => this.go({ name: "wrongbook" }),
      (result) => this.persist(applyDrillResult(this.save, result, Date.now())),
    ).mount();
  }

  // ---------- 首页 ----------

  private homeView(): HTMLElement {
    const { seen, mastered } = masterySummary(this.save);
    const volumes = this.lib.volumes.map((volume) => {
      const chapters = [...this.lib.chapters.values()]
        .filter((c) => c.volume === volume.id)
        .sort((a, b) => a.order - b.order);
      return h(
        "section",
        { class: "volume" },
        h("h2", { class: "volume-name", text: volume.name }),
        h("p", { class: "volume-desc", text: volume.description }),
        ...chapters.map((chapter) => this.chapterCard(chapter)),
      );
    });
    return h(
      "main",
      { class: "page" },
      h(
        "header",
        { class: "hero" },
        h("h1", { class: "title", text: "诗江湖" }),
        h("p", { class: "tagline", text: "诗人即关卡，诗句即招式。通关一关，背熟一卷。" }),
        h("p", { class: "mastery", text: `已学 ${seen} 句 · 已掌握 ${mastered} 句` }),
      ),
      this.wrongBookCard(),
      ...volumes,
      this.footer(),
    );
  }

  private footer(): HTMLElement {
    return h(
      "footer",
      { class: "footer" },
      h("p", { text: "内容依据教育部语文课程标准推荐篇目，非官方产品。" }),
      h(
        "button",
        {
          class: "link",
          onClick: () => {
            if (window.confirm("确定清空全部学习进度吗？此操作不可撤销。")) {
              this.store.clear();
              this.save = this.store.load();
              this.render();
            }
          },
        },
        "清空进度",
      ),
    );
  }

  /** 首页上的错题集入口：有错题才突出显示。 */
  private wrongBookCard(): HTMLElement {
    const count = this.wrongEntries().length;
    return h(
      "button",
      {
        class: `card wrong-card${count > 0 ? " has-items" : ""}`,
        onClick: () => this.go({ name: "wrongbook" }),
      },
      h(
        "div",
        { class: "card-head" },
        h("span", { class: "card-title", text: "错题集" }),
        h("span", { class: "badge", text: `${count} 句` }),
      ),
      h("div", {
        class: "card-sub",
        text: count > 0 ? "连续答对 3 次即可移出" : "暂时没有错题，继续保持",
      }),
    );
  }

  private chapterCard(chapter: Chapter): HTMLElement {
    const unlocked = this.isChapterOpen(chapter);
    const cleared = chapter.stages.filter((s) => this.save.stages[s.id]?.cleared).length;
    return h(
      "button",
      {
        class: `card chapter-card${unlocked ? "" : " locked"}`,
        attrs: { disabled: !unlocked },
        onClick: () => this.go({ name: "chapter", chapterId: chapter.id }),
      },
      h(
        "div",
        { class: "card-head" },
        h("span", { class: "card-title", text: chapter.name }),
        h("span", { class: "badge", text: unlocked ? "" : "未解锁" }),
      ),
      h("div", { class: "card-sub", text: chapter.subtitle }),
      h("div", { class: "card-meta", text: `${chapter.stages.length} 关 · 已通关 ${cleared}` }),
    );
  }

  private isChapterOpen(chapter: Chapter): boolean {
    return chapter.requires.every((id) => this.save.stages[id]?.cleared ?? false);
  }

  // ---------- 章节 ----------

  private chapterView(chapterId: string): HTMLElement {
    const chapter = this.lib.chapters.get(chapterId);
    if (!chapter) return this.homeView();
    const volume = this.lib.volumes.find((v) => v.id === chapter.volume);
    return h(
      "main",
      { class: "page" },
      h(
        "header",
        { class: "page-head" },
        h("button", {
          class: "link back",
          text: "‹ 返回",
          onClick: () => this.go({ name: "home" }),
        }),
        h("p", { class: "crumb", text: volume?.name ?? "" }),
        h("h1", { class: "title", text: chapter.name }),
        h("p", { class: "card-sub", text: chapter.subtitle }),
        h("p", { class: "summary", text: chapter.summary }),
      ),
      h(
        "ol",
        { class: "stages" },
        ...chapter.stages.map((stage, index) => this.stageRow(stage, index, chapter)),
      ),
      this.footer(),
    );
  }

  private stageRow(stage: Stage, index: number, chapter: Chapter): HTMLElement {
    const unlocked = isStageUnlocked(this.save, this.lib, stage.id);
    const record = stageRecord(this.save, stage.id);
    const n = stage.questionCount ?? defaultQuestionCount(stage, this.lib.poems);
    const titles = this.stageTitles(stage);
    return h(
      "li",
      { class: `stage${unlocked ? "" : " locked"}${stage.type === "boss" ? " boss" : ""}` },
      h("div", { class: "stage-index", text: String(index + 1).padStart(2, "0") }),
      h(
        "div",
        { class: "stage-body" },
        h(
          "div",
          { class: "stage-head" },
          h("span", { class: "stage-name", text: unlocked ? stage.name : "未解锁" }),
          h("span", { class: "badge", text: LEVEL_LABEL[stage.level] }),
          record ? stars(record.stars) : null,
        ),
        h("p", { class: "stage-intro", text: unlocked ? stage.intro : "通关上一关后开启。" }),
        unlocked ? h("p", { class: "stage-meta", text: titles }) : null,
      ),
      h(
        "div",
        { class: "stage-action" },
        h("span", { class: "stage-count", text: unlocked ? `${n} 题` : "" }),
        h(
          "button",
          {
            class: "btn",
            attrs: { disabled: !unlocked },
            onClick: () => this.go({ name: "battle", chapterId: chapter.id, stage }),
          },
          record?.cleared ? "再战" : "开战",
        ),
      ),
    );
  }

  private stageTitles(stage: Stage): string {
    return stage.poems
      .map((id) => this.lib.poems.get(id))
      .filter((p) => p !== undefined)
      .map((p) => `《${poemFullTitle(p)}》`)
      .join(" ");
  }

  // ---------- 战斗 ----------

  private stageConfig(stage: Stage): BattleConfig {
    return {
      stageId: stage.id,
      questionCount: stage.questionCount ?? defaultQuestionCount(stage, this.lib.poems),
      timeLimitMs: stage.timeLimitMs,
      perfectWindowMs: stage.perfectWindowMs,
      playerHearts: stage.playerHearts,
      enemy: stage.enemy ?? defaultEnemy(stage, this.lib.poems),
    };
  }

  private newBattle(stage: Stage): { state: BattleState; config: BattleConfig } {
    const rng = createRng(randomSeed());
    const bank = buildQuestionBank(stage, this.lib, rng);
    const config = this.stageConfig(stage);
    const plan = planBattle(
      bank,
      new Map(Object.entries(this.save.lines)),
      config.questionCount,
      rng,
    );
    return { state: startBattle(plan, config), config };
  }

  private battleView(stage: Stage, chapterId: string): HTMLElement {
    const wrap = h("main", { class: "page battle" });
    const { state, config } = this.newBattle(stage);
    this.paintQuestion(wrap, stage, chapterId, state, config);
    return wrap;
  }

  private paintQuestion(
    wrap: HTMLElement,
    stage: Stage,
    chapterId: string,
    state: BattleState,
    config: BattleConfig,
  ): void {
    window.cancelAnimationFrame(this.timer);
    const question = state.current;
    if (!question || state.phase !== "question") return;

    const hearts = Array.from({ length: state.maxHearts }, (_, i) =>
      h("span", { class: i < state.hearts ? "heart on" : "heart", text: "♥" }),
    );
    const bar = h("div", { class: "timer-bar" });
    const options = question.options.map((option, index) =>
      h(
        "button",
        {
          class: "option",
          dataset: { index: String(index) },
          onClick: () =>
            this.resolve(
              wrap,
              stage,
              chapterId,
              answerQuestion(state, index, performance.now() - startedAt),
              config,
            ),
        },
        h("span", { class: "option-key", text: OPTION_KEYS[index] ?? "" }),
        h("span", { class: "option-text", text: option }),
      ),
    );

    const startedAt = performance.now();
    render(
      wrap,
      h(
        "header",
        { class: "battle-head" },
        h("button", {
          class: "link back",
          text: "‹ 撤退",
          onClick: () => this.go({ name: "chapter", chapterId }),
        }),
        h("div", { class: "round", text: `第 ${state.round} 题` }),
        h(
          "div",
          { class: "hearts", attrs: { "aria-label": `剩余 ${state.hearts} 点生命` } },
          ...hearts,
        ),
      ),
      h(
        "div",
        { class: "enemy" },
        h("div", { class: "enemy-name", text: state.enemy.name }),
        h(
          "div",
          {
            class: "hp",
            attrs: { "aria-label": `敌方剩余 ${state.enemy.hp}/${state.enemy.maxHp}` },
          },
          ...this.pips(state.enemy.hp, state.enemy.maxHp, "pip"),
        ),
      ),
      h("div", { class: "combo", attrs: { "aria-live": "polite" } }),
      h(
        "section",
        { class: "prompt-card" },
        h("div", { class: "prompt-heading", text: question.heading }),
        h("div", { class: "prompt-text", text: question.prompt }),
        h("div", { class: "prompt-hint", text: question.hint }),
      ),
      h(
        "div",
        { class: "timer" },
        bar,
        h("div", {
          class: "timer-marker",
          attrs: { style: `left:${(config.perfectWindowMs / config.timeLimitMs) * 100}%` },
        }),
      ),
      h("div", { class: "options" }, ...options),
    );
    // 下一帧再启动过渡，保证倒计时条动画生效
    requestAnimationFrame(() => {
      bar.style.transitionDuration = `${config.timeLimitMs}ms`;
      bar.style.transform = "scaleX(0)";
    });
    const tick = (): void => {
      if (performance.now() - startedAt >= config.timeLimitMs) {
        this.resolve(wrap, stage, chapterId, timeUp(state), config);
        return;
      }
      this.timer = requestAnimationFrame(tick);
    };
    this.timer = requestAnimationFrame(tick);
  }

  /**
   * 一排生命点：i < on 为现存，on ≤ i < lostFrom 为刚刚失去的（带碎裂动画）。
   * 玩家心血用 "♥"，敌人血量用空心的条。
   */
  private pips(on: number, max: number, cls: string, glyph = "", lostFrom = on): HTMLElement[] {
    return Array.from({ length: max }, (_, i) => {
      const state = i < on ? "on" : i < lostFrom ? "lost" : "";
      return h("span", { class: state ? `${cls} ${state}` : cls, text: glyph });
    });
  }

  /** 在某个元素旁飘出一行数字（伤害提示）。 */
  private floatText(anchor: HTMLElement, text: string, cls: string): void {
    const host = h("span", { class: `float ${cls}`, text, attrs: { "aria-hidden": "true" } });
    anchor.classList.add("float-host");
    anchor.appendChild(host);
    window.setTimeout(() => host.remove(), 1100);
  }

  /** 连对计数：至少连对 2 题才显示，免得每题都多一个数字干扰。 */
  private comboChip(combo: number): HTMLElement[] {
    if (combo < 2) return [];
    const next = COMBO_TIERS.find((t) => t.at > combo);
    const parts: HTMLElement[] = [h("span", { class: "combo-count", text: `连对 ${combo}` })];
    if (next)
      parts.push(
        h("span", { class: "combo-next", text: `再 ${next.at - combo} 题「${next.name}」` }),
      );
    return parts;
  }

  /** 挥剑特效：古装剑客剪影冲入、斩出一剑，打出连对称号。 */
  private slashEffect(tier: string, combo: number): HTMLElement {
    const heavy = combo >= 8;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 240 200");
    svg.setAttribute("class", "swordsman");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = `
      <g class="swordsman-body">
        <path d="M64 44 L128 44 L96 14 Z" fill="var(--ink)"/>
        <circle cx="96" cy="48" r="13" fill="var(--ink)"/>
        <path d="M96 60 C74 88 66 138 58 190 L124 190 C122 138 116 92 106 60 Z" fill="var(--ink)"/>
        <path d="M78 118 L112 112" stroke="var(--paper)" stroke-width="4" stroke-linecap="round"/>
        <path d="M104 74 L150 60" stroke="var(--ink)" stroke-width="13" stroke-linecap="round"/>
        <path class="swordsman-sword" d="M150 60 L226 8" stroke="var(--ink)" stroke-width="6" stroke-linecap="round"/>
        <path class="swordsman-sword" d="M136 72 L160 52" stroke="var(--cinnabar)" stroke-width="5" stroke-linecap="round"/>
      </g>
      <path class="slash-arc" d="M20 150 Q120 20 230 120" fill="none" stroke="${heavy ? "var(--cinnabar)" : "var(--paper-deep)"}" stroke-width="${heavy ? 10 : 6}" stroke-linecap="round"/>`;
    return h(
      "div",
      { class: `slash${heavy ? " heavy" : ""}`, attrs: { "aria-live": "assertive" } },
      svg,
      h("div", { class: "slash-flash" }),
      h("div", { class: "slash-title", text: tier }),
      h("div", { class: "slash-sub", text: `${combo} 连对 · 额外 −1` }),
    );
  }

  /** 一题结算：标出对错、演出扣血、给出反馈，然后进入下一题或结束。 */
  private resolve(
    wrap: HTMLElement,
    stage: Stage,
    chapterId: string,
    state: BattleState,
    config: BattleConfig,
  ): void {
    window.cancelAnimationFrame(this.timer);
    const last = state.last;
    if (!last) return;

    const answer = last.question.options[last.question.answerIndex] ?? "";
    for (const el of wrap.querySelectorAll<HTMLButtonElement>(".option")) {
      el.disabled = true;
      const index = Number(el.dataset.index);
      if (index === last.question.answerIndex) el.classList.add("correct");
      else if (last.chosen !== null && last.question.options[index] === last.chosen)
        el.classList.add("wrong");
    }
    const good = last.outcome === "perfect" || last.outcome === "correct";
    wrap.querySelector(".timer")?.classList.add("paused");

    // ---- 扣血演出 ----
    const enemyBox = wrap.querySelector<HTMLElement>(".enemy");
    const heartsBox = wrap.querySelector<HTMLElement>(".hearts");
    if (good) {
      if (enemyBox) {
        enemyBox.classList.add("hit");
        const hpBox = enemyBox.querySelector<HTMLElement>(".hp");
        if (hpBox)
          render(
            hpBox,
            ...this.pips(
              state.enemy.hp,
              state.enemy.maxHp,
              "pip",
              "",
              state.enemy.hp + last.damage,
            ),
          );
        this.floatText(
          enemyBox,
          last.outcome === "perfect" ? "妙手 −2" : last.tierHit ? `−${last.damage}` : "−1",
          "damage",
        );
      }
      const comboBox = wrap.querySelector<HTMLElement>(".combo");
      if (comboBox) {
        render(comboBox, ...this.comboChip(last.combo));
        if (last.combo >= 2) comboBox.classList.add("pulse");
      }
      if (last.tierHit) {
        const fx = this.slashEffect(last.tierHit, last.combo);
        wrap.appendChild(fx);
        window.setTimeout(() => fx.remove(), 1600);
      }
    } else {
      wrap.classList.add("shake");
      if (heartsBox) {
        heartsBox.classList.add("hit");
        render(
          heartsBox,
          ...this.pips(
            state.hearts,
            state.maxHearts,
            "heart",
            "♥",
            state.hearts + state.enemy.attack,
          ),
        );
        this.floatText(heartsBox, `−${state.enemy.attack}`, "hurt");
      }
      const flash = h("div", { class: "hurt-flash", attrs: { "aria-hidden": "true" } });
      wrap.appendChild(flash);
      window.setTimeout(() => flash.remove(), 500);
    }

    const proceed = (): void => {
      const next = advance(state);
      if (next.phase === "question" && next.current) {
        this.paintQuestion(wrap, stage, chapterId, next, config);
        return;
      }
      const result = finishBattle(next);
      if (!result) return;
      // 先落盘再展示结算，这样“下一关”的解锁状态才是最新的
      this.persist(applyBattleResult(this.save, result, Date.now()));
      this.showResult(wrap, stage, chapterId, result);
    };

    const options = wrap.querySelector(".options");
    if (!options) return;
    options.appendChild(
      h(
        "div",
        { class: `feedback ${good ? "good" : "bad"}`, attrs: { "aria-live": "polite" } },
        // 完整一联一起给出：上句是题干，下句是答案，趁热把整句记住
        h("span", {
          class: "feedback-line",
          text:
            last.question.mode === "author"
              ? `${last.question.prompt} —— ${answer}`
              : last.question.mode === "prev-line"
                ? `${answer}，${last.question.prompt}`
                : `${last.question.prompt}，${answer}`,
        }),
        h("span", {
          class: "feedback-note",
          text:
            last.outcome === "perfect"
              ? "妙手！"
              : good
                ? "接上了"
                : last.outcome === "timeout"
                  ? "超时，再记一次"
                  : "记住了，下次别错",
        }),
      ),
    );
    if (good) window.setTimeout(proceed, CORRECT_FEEDBACK_MS);
    else options.appendChild(h("button", { class: "btn", text: "下一题", onClick: proceed }));
  }

  // ---------- 结算 ----------

  private showResult(
    wrap: HTMLElement,
    stage: Stage,
    chapterId: string,
    result: BattleResult,
  ): void {
    const chapter = this.lib.chapters.get(chapterId);
    const index = chapter?.stages.indexOf(stage) ?? -1;
    const nextStage = chapter && index >= 0 ? chapter.stages[index + 1] : undefined;
    const nextOpen = nextStage ? isStageUnlocked(this.save, this.lib, nextStage.id) : false;

    render(
      wrap,
      h(
        "main",
        { class: "page" },
        h(
          "section",
          { class: `result ${result.won ? "won" : "lost"}` },
          h("div", { class: "result-kicker", text: result.won ? "通关" : "惜败" }),
          h("h1", { class: "result-title", text: stage.name }),
          h("div", { class: "result-stars" }, stars(result.stars)),
          h(
            "dl",
            { class: "result-stats" },
            this.stat("正确率", percent(result.accuracy)),
            this.stat("答对", String(result.answered - result.wrong)),
            this.stat("妙手", String(result.perfect)),
            this.stat("最高连对", String(result.bestCombo)),
          ),
          result.bestCombo >= 3
            ? h("p", {
                class: "hint combo-record",
                text: `本局最高 ${result.bestCombo} 连对，触发了「${[...COMBO_TIERS].reverse().find((t) => t.at <= result.bestCombo)?.name ?? ""}」。`,
              })
            : null,
          result.wrong === 0
            ? h("p", { class: "hint", text: "一句未错。" })
            : h(
                "section",
                { class: "wrong-list" },
                h("h2", { text: "错句录" }),
                h("p", { class: "hint", text: "这些句子下次会更快出现。" }),
                h("ol", {}, ...this.wrongRows(result)),
              ),
          h(
            "div",
            { class: "result-actions" },
            h("button", {
              class: "btn ghost",
              text: "再战一局",
              onClick: () => this.go({ name: "battle", chapterId, stage }),
            }),
            nextStage
              ? h("button", {
                  class: "btn",
                  attrs: { disabled: !nextOpen },
                  text: "下一关",
                  onClick: () => this.go({ name: "battle", chapterId, stage: nextStage }),
                })
              : null,
            h("button", {
              class: "link",
              text: "返回章节",
              onClick: () => this.go({ name: "chapter", chapterId }),
            }),
          ),
        ),
      ),
    );
  }

  private stat(label: string, value: string): HTMLElement {
    return h("div", {}, h("dt", { text: label }), h("dd", { text: value }));
  }

  /** 每道错题只列一次。 */
  private wrongRows(result: BattleResult): HTMLElement[] {
    const rows: HTMLElement[] = [];
    const seen = new Set<string>();
    for (const turn of result.history) {
      if (turn.outcome === "perfect" || turn.outcome === "correct" || seen.has(turn.question.key))
        continue;
      seen.add(turn.question.key);
      rows.push(this.wrongRow(turn));
    }
    return rows;
  }

  private wrongRow(turn: TurnRecord): HTMLElement {
    return h(
      "li",
      { class: "wrong-row" },
      h("div", { class: "wrong-prompt", text: turn.question.prompt }),
      h("div", {
        class: "wrong-answer",
        text: turn.question.options[turn.question.answerIndex] ?? "",
      }),
      h("div", { class: "wrong-src", text: turn.question.heading }),
    );
  }
}
