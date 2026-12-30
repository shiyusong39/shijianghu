/**
 * 出题：把一首作品拆成可作答的题目，并生成干扰项。
 * 纯函数，不依赖界面与存储。
 */
import type { Library } from "./content";
import { describePosition, poemFullTitle } from "./content";
import type { Author, Poem, QuestionMode, Stage } from "./schema";
import type { Rng } from "./rng";

export interface Question {
  /** 战斗内唯一 */
  uid: string;
  mode: QuestionMode;
  poemId: string;
  /** 记忆模型中的键：同一行在不同题型下共用 */
  key: string;
  /** 题干标题，如“《春望》· 杜甫”；author 模式下不含作者 */
  heading: string;
  /** 题干正文（诗句） */
  prompt: string;
  /** 位置说明，如“上阕 · 第 2 句”“接下句”；author 模式下为问题 */
  hint: string;
  options: string[];
  answerIndex: number;
  /** 干扰项与答案字数不一致（长度会泄露答案），仅作难度标记 */
  lenient: boolean;
}

export interface LineRef {
  poem: Poem;
  stanzaIndex: number;
  lineIndex: number;
  text: string;
}

/** 作品全部行，展平后带位置信息。 */
export function linesOf(poem: Poem): LineRef[] {
  const out: LineRef[] = [];
  for (const [s, stanza] of poem.stanzas.entries()) {
    for (const [l, text] of stanza.entries()) {
      out.push({ poem, stanzaIndex: s, lineIndex: l, text });
    }
  }
  return out;
}

/** 行的熟练度键。 */
export function lineKey(poemId: string, stanzaIndex: number, lineIndex: number): string {
  return `${poemId}:${stanzaIndex}:${lineIndex}`;
}

export function stagePoems(stage: Stage, lib: Library): Poem[] {
  return stage.poems.map((id) => lib.poems.get(id)).filter((p): p is Poem => p !== undefined);
}

function allPool(stage: Stage, lib: Library): LineRef[] {
  return stagePoems(stage, lib).flatMap(linesOf);
}

function charLen(s: string): number {
  return Array.from(s).length;
}

interface Distractors {
  items: string[];
  /** 是否动用了与答案字数不同的候选 */
  lenient: boolean;
}

function pickLineDistractors(
  answer: string,
  exclude: Set<string>,
  candidates: LineRef[],
  rng: Rng,
  count: number,
): Distractors {
  const chosen: string[] = [];
  const push = (c: LineRef): boolean => {
    if (chosen.length >= count) return false;
    if (c.text === answer || exclude.has(c.text) || chosen.includes(c.text)) return true;
    chosen.push(c.text);
    return chosen.length < count;
  };
  const sameLength = rng.shuffle(candidates.filter((c) => charLen(c.text) === charLen(answer)));
  const other = rng.shuffle(candidates.filter((c) => charLen(c.text) !== charLen(answer)));
  let lenient = false;
  for (const c of sameLength) if (!push(c)) break;
  if (chosen.length < count) {
    const before = chosen.length;
    for (const c of other) if (!push(c)) break;
    lenient = chosen.length > before;
  }
  return { items: chosen, lenient };
}

function pickAuthorDistractors(
  answerAuthor: string,
  chapterAuthors: Author[],
  lib: Library,
  rng: Rng,
  count: number,
): string[] {
  const name = lib.authors.get(answerAuthor)?.name ?? answerAuthor;
  const ok = (a: Author): boolean => a.id !== answerAuthor && a.name !== name;
  const fromChapter = rng.shuffle(chapterAuthors.filter(ok)).slice(0, count);
  if (fromChapter.length >= count) return fromChapter.map((a) => a.name);
  const rest = rng
    .shuffle([...lib.authors.values()].filter(ok))
    .filter((a) => !fromChapter.includes(a))
    .slice(0, count - fromChapter.length);
  return [...fromChapter, ...rest].map((a) => a.name);
}

interface RawQuestion {
  mode: QuestionMode;
  poem: Poem;
  key: string;
  prompt: string;
  hint: string;
  /** author 模式存作者 id，其余存答案句 */
  answer: string;
  excludeForDistractor: Set<string>;
}

/** 作者题的题干：优先第二行（首行往往已被标题剧透），且不能是多位作者共有的句子。 */
function authorPromptLine(poem: Poem, ambiguous: Set<string>): LineRef | undefined {
  const lines = linesOf(poem);
  const second = lines[1];
  if (second && !ambiguous.has(second.text)) return second;
  return lines.find((line) => !ambiguous.has(line.text));
}

function buildRaw(stage: Stage, lib: Library, ambiguous: Set<string>): RawQuestion[] {
  const out: RawQuestion[] = [];
  for (const poem of stagePoems(stage, lib)) {
    const stanzaCount = poem.stanzas.length;
    for (const mode of stage.modes) {
      if (mode === "author") {
        const pick = authorPromptLine(poem, ambiguous);
        if (!pick) continue;
        out.push({
          mode,
          poem,
          key: `${poem.id}:author`,
          prompt: pick.text,
          hint: "这句是谁写的？",
          answer: poem.author,
          excludeForDistractor: new Set(),
        });
        continue;
      }
      for (const [s, stanza] of poem.stanzas.entries()) {
        for (let i = 0; i < stanza.length; i++) {
          const cur = stanza[i];
          if (cur === undefined) continue;
          const target = mode === "next-line" ? stanza[i + 1] : stanza[i - 1];
          if (target === undefined) continue;
          const forward = mode === "next-line";
          out.push({
            mode,
            poem,
            key: lineKey(poem.id, s, forward ? i + 1 : i - 1),
            prompt: cur,
            hint: `${forward ? "接下句" : "接上句"} · ${describePosition(s, i, stanzaCount)}`,
            answer: target,
            excludeForDistractor: new Set([cur]),
          });
        }
      }
    }
  }
  return out;
}

/** 对应多位作者的行文本；author 模式必须跳过它们，否则答案有歧义。 */
export function ambiguousAuthorLines(lib: Library): Set<string> {
  const owners = new Map<string, Set<string>>();
  for (const poem of lib.poems.values()) {
    for (const line of linesOf(poem)) {
      let set = owners.get(line.text);
      if (!set) owners.set(line.text, (set = new Set()));
      set.add(poem.author);
    }
  }
  const out = new Set<string>();
  for (const [text, set] of owners) if (set.size > 1) out.add(text);
  return out;
}

/**
 * 为关卡生成完整题库（未排序、未抽样）。
 * 干扰项只从本关作品池中取，保证错误选项也是玩家本关该学的内容。
 */
export function buildQuestionBank(
  stage: Stage,
  lib: Library,
  rng: Rng,
  optionCount = 4,
): Question[] {
  const pool = allPool(stage, lib);
  const chapter = lib.stages.get(stage.id)?.chapter;
  const chapterAuthors = [...lib.authors.values()].filter((a) => chapter?.poets.includes(a.id));
  const ambiguous = ambiguousAuthorLines(lib);
  const questions: Question[] = [];
  let seq = 0;

  for (const raw of buildRaw(stage, lib, ambiguous)) {
    let options: string[];
    let lenient = false;
    let answerText: string;

    if (raw.mode === "author") {
      answerText = lib.authors.get(raw.answer)?.name ?? raw.answer;
      const ds = pickAuthorDistractors(raw.answer, chapterAuthors, lib, rng, optionCount - 1);
      if (ds.length === 0) continue;
      options = rng.shuffle([answerText, ...ds]);
    } else {
      answerText = raw.answer;
      const d = pickLineDistractors(
        raw.answer,
        raw.excludeForDistractor,
        pool,
        rng,
        optionCount - 1,
      );
      if (d.items.length === 0) continue;
      lenient = d.lenient;
      options = rng.shuffle([answerText, ...d.items]);
    }
    const answerIndex = options.indexOf(answerText);
    if (answerIndex < 0) continue;

    const author = lib.authors.get(raw.poem.author);
    questions.push({
      uid: `q${seq++}`,
      mode: raw.mode,
      poemId: raw.poem.id,
      key: raw.key,
      heading:
        raw.mode === "author"
          ? "辨认作者"
          : `《${poemFullTitle(raw.poem)}》${author ? ` · ${author.name}` : ""}`,
      prompt: raw.prompt,
      hint: raw.hint,
      options,
      answerIndex,
      lenient,
    });
  }
  return questions;
}
