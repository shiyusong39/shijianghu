/**
 * 内容数据模型（单一事实来源）。
 *
 * `data/` 目录下所有 JSON 文件在加载时都必须通过这里的 Schema 校验，
 * 类型定义由 Schema 推导，避免类型与数据脱节。
 */
import { z } from "zod";

// ---------- 通用 ----------

const Id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "id 只能使用小写字母、数字和连字符");

const NonEmpty = z.string().min(1);

// ---------- 课标 / 教材篇目来源 ----------
// 每首作品的出处必须可追溯：课标推荐篇目、教材课文，或明确标注为课外拓展。

export const verificationStatusSchema = z.enum([
  // 已逐条对照原始发布文件核对
  "verified",
  // 仅对照二手转载来源，尚待对照原始文件
  "secondary-source",
  // 尚未核对
  "unverified",
]);

export const curriculumListSchema = z
  .object({
    id: Id,
    title: NonEmpty,
    publisher: NonEmpty,
    year: z.int().min(1900).max(2200),
    count: z.int().min(1),
    officialUrl: z.url().optional(),
    secondaryUrl: z.url().optional(),
    verification: z
      .object({
        status: verificationStatusSchema,
        checkedAt: NonEmpty,
        note: NonEmpty,
      })
      .strict(),
  })
  .strict();

export const sourceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("curriculum"),
      list: Id,
      ordinal: z.int().min(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal("textbook"),
      edition: NonEmpty,
      grade: z.int().min(1).max(12),
      volume: z.enum(["上", "下"]),
      unit: NonEmpty.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("extra"),
      reason: NonEmpty,
    })
    .strict(),
]);

// ---------- 作品 ----------

export const genreSchema = z.enum(["shi", "ci", "qu"]);

export const textVerificationSchema = z
  .object({
    status: verificationStatusSchema,
    checkedAt: NonEmpty,
    /** 对照底本，如“部编版语文八年级上册”“古诗文网” */
    checkedAgainst: NonEmpty,
    referenceUrl: z.url().optional(),
  })
  .strict();

export const poemSchema = z
  .object({
    id: Id,
    title: NonEmpty,
    /** 词牌名，仅 genre = ci / qu 时填写 */
    tune: NonEmpty.optional(),
    /** 标题中的副题，如“秋思”“其五” */
    subtitle: NonEmpty.optional(),
    author: Id,
    dynasty: NonEmpty,
    genre: genreSchema,
    /** 体裁判定，如“五言律诗”“七言绝句” */
    form: NonEmpty.optional(),
    /**
     * 正文按阕（节）分组；诗通常只有一阕。
     * 每一行是一个句子单元（以逗号、句号等断开），不含标点。
     * 词的上下阕分别是两个元素。
     */
    stanzas: z.array(z.array(NonEmpty)).min(1),
    source: sourceSchema,
    tags: z.array(NonEmpty).default([]),
    /** 异文，如“荡胸生曾云”一作“层云” */
    variants: z
      .array(z.object({ at: NonEmpty, alt: NonEmpty, note: NonEmpty.optional() }).strict())
      .default([]),
    textVerification: textVerificationSchema,
  })
  .strict();

// ---------- 作者 ----------

export const authorSchema = z
  .object({
    id: Id,
    name: NonEmpty,
    dynasty: NonEmpty,
    /** 称号，如“诗圣”“七绝圣手” */
    honorific: NonEmpty.optional(),
    /** 一句话简介，用于战斗界面 */
    bio: NonEmpty,
  })
  .strict();

// ---------- 玩法 ----------

/**
 * next-line：给出上一句，选下一句（默认）
 * prev-line：给出下一句，选上一句
 * author：给出诗句，选出作者
 */
export const questionModeSchema = z.enum(["next-line", "prev-line", "author"]);

export const enemySchema = z
  .object({
    name: NonEmpty,
    /** 需要命中的次数；答对扣 1，快速答对扣 2 */
    hp: z.int().min(1),
    /** 答错或超时时扣除玩家心血数 */
    attack: z.int().min(1).default(1),
  })
  .strict();

export const stageSchema = z
  .object({
    id: Id,
    name: NonEmpty,
    /** 写作时间与地点，如“736年 · 齐赵” */
    period: NonEmpty.optional(),
    intro: NonEmpty,
    /** 面向学段，用于界面标注与筛选 */
    level: z.enum(["primary", "junior", "senior"]),
    poems: z.array(Id).min(1),
    modes: z.array(questionModeSchema).min(1).default(["next-line"]),
    /** 本关题目数；缺省时由作品行数推导 */
    questionCount: z.int().min(1).optional(),
    timeLimitMs: z.int().min(1000).default(10000),
    /** 快速答出的判定窗口 */
    perfectWindowMs: z.int().min(100).default(5000),
    playerHearts: z.int().min(1).default(5),
    enemy: enemySchema.optional(),
    /** 关卡类型：普通关或对决关（Boss） */
    type: z.enum(["normal", "boss"]).default("normal"),
  })
  .strict();

export const chapterSchema = z
  .object({
    id: Id,
    /**
     * poet：以一位诗人为章（大家档）
     * theme：主题章，收录多位同题材的诗人（中坚/孤篇档）
     */
    kind: z.enum(["poet", "theme"]),
    volume: Id,
    order: z.int().min(1),
    name: NonEmpty,
    subtitle: NonEmpty,
    summary: NonEmpty,
    poets: z.array(Id).min(1),
    stages: z.array(stageSchema).min(1),
    /** 解锁条件：需要通关的关卡 id 列表 */
    requires: z.array(Id).default([]),
  })
  .strict();

export const volumeSchema = z
  .object({
    id: Id,
    name: NonEmpty,
    order: z.int().min(1),
    description: NonEmpty,
  })
  .strict();

// ---------- 推导类型 ----------

export type CurriculumList = z.infer<typeof curriculumListSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Poem = z.infer<typeof poemSchema>;
export type Author = z.infer<typeof authorSchema>;
export type QuestionMode = z.infer<typeof questionModeSchema>;
export type Enemy = z.infer<typeof enemySchema>;
export type Stage = z.infer<typeof stageSchema>;
export type Chapter = z.infer<typeof chapterSchema>;
export type Volume = z.infer<typeof volumeSchema>;
export type Genre = z.infer<typeof genreSchema>;
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;
