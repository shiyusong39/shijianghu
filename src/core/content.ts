/**
 * 内容库构建：校验 JSON、做交叉引用检查，并建立运行期索引。
 * 这里的所有函数都是纯函数，不读文件系统；文件加载见 src/data/ 与 scripts/。
 */
import type { z } from "zod";
import type { Author, Chapter, CurriculumList, Poem, Stage, Volume } from "./schema";
import {
  authorSchema,
  chapterSchema,
  curriculumListSchema,
  poemSchema,
  volumeSchema,
} from "./schema";

export interface ContentIssue {
  file: string;
  path: string;
  message: string;
}

export class ContentError extends Error {
  readonly issues: ContentIssue[];

  constructor(issues: ContentIssue[]) {
    super(`内容数据校验失败，共 ${issues.length} 处问题：\n${formatIssues(issues)}`);
    this.name = "ContentError";
    this.issues = issues;
  }
}

export function formatIssues(issues: ContentIssue[]): string {
  return issues.map((i) => `  - [${i.file}] ${i.path}: ${i.message}`).join("\n");
}

export interface Library {
  lists: Map<string, CurriculumList>;
  authors: Map<string, Author>;
  poems: Map<string, Poem>;
  chapters: Map<string, Chapter>;
  stages: Map<string, { stage: Stage; chapter: Chapter }>;
  volumes: Volume[];
}

export interface RawContent {
  /** 键为文件名，仅用于错误信息 */
  lists: Record<string, unknown>;
  authors: Record<string, unknown>;
  poems: Record<string, unknown>;
  chapters: Record<string, unknown>;
  volumes: Record<string, unknown>;
}

/**
 * 把“相对路径 → JSON 内容”的扁平记录按目录归入五类。
 * 单个文件的值可以是对象，也可以是对象数组。
 */
export function groupRawFiles(files: Record<string, unknown>): RawContent {
  const raw: RawContent = { lists: {}, authors: {}, poems: {}, chapters: {}, volumes: {} };
  for (const [path, value] of Object.entries(files)) {
    const [dir, name] = path.split("/");
    const key = dir === "curriculum" ? "lists" : dir;
    if (
      (key !== "lists" &&
        key !== "authors" &&
        key !== "poems" &&
        key !== "chapters" &&
        key !== "volumes") ||
      !name
    ) {
      continue;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        raw[key][`${name}[${i}]`] = item;
      });
    } else {
      raw[key][name] = value;
    }
  }
  return raw;
}

type Parsed<T> = { file: string; data: T }[];

function parseAll<T>(
  category: string,
  files: Record<string, unknown>,
  schema: z.ZodType<T>,
  issues: ContentIssue[],
): Parsed<T> {
  const out: Parsed<T> = [];
  for (const [file, raw] of Object.entries(files)) {
    const result = schema.safeParse(raw);
    if (result.success) {
      out.push({ file: `${category}/${file}`, data: result.data });
    } else {
      for (const issue of result.error.issues) {
        issues.push({
          file: `${category}/${file}`,
          path: issue.path.map(String).join("."),
          message: issue.message,
        });
      }
    }
  }
  return out;
}

function indexById<T extends { id: string }>(
  items: Parsed<T>,
  issues: ContentIssue[],
): Map<string, T> {
  const map = new Map<string, T>();
  for (const { file, data } of items) {
    if (map.has(data.id)) {
      issues.push({ file, path: "id", message: `id 重复：${data.id}` });
      continue;
    }
    map.set(data.id, data);
  }
  return map;
}

const PUNCTUATION = /[，。？！；：、""''（）《》〔〕【】「」『』…—·,?!;:"()[\]<>]/u;

/** 作品一行的位置描述，如“第 3 句”或“上阕 · 第 2 句” */
export function describePosition(
  stanzaIndex: number,
  lineIndex: number,
  stanzaCount: number,
): string {
  const n = lineIndex + 1;
  if (stanzaCount <= 1) return `第 ${n} 句`;
  const names = ["上阕", "下阕", "第三阕", "第四阕"];
  const name = names[stanzaIndex] ?? `第 ${stanzaIndex + 1} 阕`;
  return `${name} · 第 ${n} 句`;
}

export function poemFullTitle(poem: Poem): string {
  const head = poem.tune ? `${poem.tune}·${poem.subtitle ?? ""}` : poem.title;
  return head.endsWith("·") ? head.slice(0, -1) : head;
}

export function buildLibrary(raw: RawContent): Library {
  const issues: ContentIssue[] = [];

  const lists = indexById(parseAll("curriculum", raw.lists, curriculumListSchema, issues), issues);
  const authors = indexById(parseAll("authors", raw.authors, authorSchema, issues), issues);
  const poems = indexById(parseAll("poems", raw.poems, poemSchema, issues), issues);
  const chapters = indexById(parseAll("chapters", raw.chapters, chapterSchema, issues), issues);
  const volumeList = parseAll("volumes", raw.volumes, volumeSchema, issues).map((v) => v.data);
  const volumes = volumeList.map((v) => ({ file: "volumes/index.json", data: v }));

  // 非重复的卷 id
  const volumeIds = new Set<string>();
  for (const v of volumes) {
    if (volumeIds.has(v.data.id)) {
      issues.push({ file: v.file, path: "id", message: `卷 id 重复：${v.data.id}` });
    }
    volumeIds.add(v.data.id);
  }

  // 课标目录内的序号必须唯一
  const ordinals = new Map<string, Map<number, string>>();
  for (const poem of poems.values()) {
    if (poem.source.kind === "curriculum") {
      const list = lists.get(poem.source.list);
      if (!list) {
        issues.push({
          file: `poems/${poem.id}.json`,
          path: "source.list",
          message: `课标目录不存在：${poem.source.list}`,
        });
        continue;
      }
      if (poem.source.ordinal > list.count) {
        issues.push({
          file: `poems/${poem.id}.json`,
          path: "source.ordinal",
          message: `序号 ${poem.source.ordinal} 超出目录《${list.title}》的篇目数 ${list.count}`,
        });
      }
      let seen = ordinals.get(list.id);
      if (!seen) ordinals.set(list.id, (seen = new Map()));
      const other = seen.get(poem.source.ordinal);
      if (other) {
        issues.push({
          file: `poems/${poem.id}.json`,
          path: "source.ordinal",
          message: `与 ${other} 在目录 ${list.id} 中序号相同（${poem.source.ordinal}）`,
        });
      } else {
        seen.set(poem.source.ordinal, poem.id);
      }
    }
  }

  // 作品级检查
  for (const poem of poems.values()) {
    const file = `poems/${poem.id}.json`;
    if (!authors.has(poem.author)) {
      issues.push({ file, path: "author", message: `作者不存在：${poem.author}` });
    }
    if ((poem.genre === "ci" || poem.genre === "qu") && !poem.tune) {
      issues.push({ file, path: "tune", message: "词/曲必须填写词牌名 tune" });
    }
    if (poem.genre === "shi" && poem.tune) {
      issues.push({ file, path: "tune", message: "诗不应填写词牌名" });
    }
    if (poem.stanzas.length > 1 && poem.genre === "shi" && poem.stanzas.length > 3) {
      issues.push({ file, path: "stanzas", message: "诗的分节超过 3 节，请确认是否应为词/曲" });
    }
    for (const [s, stanza] of poem.stanzas.entries()) {
      for (const [l, line] of stanza.entries()) {
        if (PUNCTUATION.test(line)) {
          issues.push({ file, path: `stanzas.${s}.${l}`, message: `正文行不应包含标点：${line}` });
        }
      }
    }
  }

  // 全局关卡 id 必须唯一（解锁条件依赖它）
  const stages = new Map<string, { stage: Stage; chapter: Chapter }>();
  for (const chapter of chapters.values()) {
    const file = `chapters/${chapter.id}.json`;
    for (const stage of chapter.stages) {
      if (stages.has(stage.id)) {
        issues.push({ file, path: `stages.${stage.id}`, message: `关卡 id 重复：${stage.id}` });
        continue;
      }
      stages.set(stage.id, { stage, chapter });
    }
  }

  // 章节级检查
  for (const chapter of chapters.values()) {
    const file = `chapters/${chapter.id}.json`;
    if (!volumeIds.has(chapter.volume)) {
      issues.push({ file, path: "volume", message: `卷不存在：${chapter.volume}` });
    }
    for (const poet of chapter.poets) {
      if (!authors.has(poet)) {
        issues.push({ file, path: "poets", message: `作者不存在：${poet}` });
      }
    }
    if (chapter.kind === "poet" && chapter.poets.length !== 1) {
      issues.push({ file, path: "poets", message: "诗人章只能有一位诗人" });
    }
    for (const req of chapter.requires) {
      if (!stages.has(req)) {
        issues.push({ file, path: "requires", message: `解锁依赖的关卡不存在：${req}` });
      } else if (stages.get(req)?.chapter.id === chapter.id) {
        issues.push({ file, path: "requires", message: `解锁依赖不能指向本章关卡：${req}` });
      }
    }
    for (const stage of chapter.stages) {
      for (const poemId of stage.poems) {
        const poem = poems.get(poemId);
        if (!poem) {
          issues.push({ file, path: `stages.${stage.id}.poems`, message: `作品不存在：${poemId}` });
          continue;
        }
        if (!chapter.poets.includes(poem.author)) {
          issues.push({
            file,
            path: `stages.${stage.id}.poems`,
            message: `《${poem.title}》的作者 ${poem.author} 不在章节诗人列表中`,
          });
        }
      }
      const n = stage.questionCount ?? defaultQuestionCount(stage, poems);
      if (stage.enemy && stage.enemy.hp > n) {
        issues.push({
          file,
          path: `stages.${stage.id}.enemy.hp`,
          message: `敌人血量 ${stage.enemy.hp} 大于题目数 ${n}，本关无法通关`,
        });
      }
      // 血量占题目数的比例过高会让关卡近乎要求全对
      if (stage.enemy && stage.enemy.hp > Math.ceil(n * 0.75)) {
        issues.push({
          file,
          path: `stages.${stage.id}.enemy.hp`,
          message: `敌人血量 ${stage.enemy.hp} 相对题目数 ${n} 过高（需命中 ${stage.enemy.hp}/${n}），建议不超过 ${Math.ceil(n * 0.75)}`,
        });
      }
    }
  }

  if (issues.length > 0) throw new ContentError(issues);

  return {
    lists,
    authors,
    poems,
    chapters,
    stages,
    volumes: [...volumes].sort((a, b) => a.data.order - b.data.order).map((v) => v.data),
  };
}

/** 关卡缺省题目数：以作品总行数的 70% 为准，至少 4 题。 */
export function defaultQuestionCount(stage: Stage, poems: Map<string, Poem>): number {
  const lines = stage.poems.reduce(
    (sum, id) => sum + (poems.get(id)?.stanzas.reduce((s, st) => s + st.length, 0) ?? 0),
    0,
  );
  return Math.max(4, Math.round(lines * 0.7));
}

/** 关卡缺省敌人：需要命中数取题目数的 70%。 */
export function defaultEnemy(
  stage: Stage,
  poems: Map<string, Poem>,
): { name: string; hp: number; attack: 1 } {
  const n = stage.questionCount ?? defaultQuestionCount(stage, poems);
  return {
    name: stage.type === "boss" ? "对决" : "小卒",
    hp: Math.max(1, Math.ceil(n * 0.7)),
    attack: 1,
  };
}
