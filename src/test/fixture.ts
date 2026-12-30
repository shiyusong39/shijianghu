/**
 * 测试夹具：一份极小的内容库，全部经过真实的 Schema 与交叉引用检查。
 * 每个对象放在独立“文件”里，便于测试按名修改。
 */
import type { Library, RawContent } from "../core/content";
import { buildLibrary } from "../core/content";

const verified = {
  status: "verified",
  checkedAt: "2026-01-01",
  checkedAgainst: "测试底本",
};

const list = {
  id: "t-list",
  title: "测试目录",
  publisher: "测试",
  year: 2022,
  count: 10,
  verification: { status: "verified", checkedAt: "2026-01-01", note: "测试" },
};

const ciYi = {
  id: "ci-yi",
  title: "渔家傲",
  tune: "渔家傲",
  author: "jia",
  dynasty: "宋",
  genre: "ci",
  stanzas: [
    ["上片第一句", "上片第二句", "上片第三句", "上片第四句"],
    ["下片第一句", "下片第二句", "下片第三句", "下片第四句"],
  ],
  source: { kind: "curriculum", list: "t-list", ordinal: 1 },
  textVerification: verified,
};

const shiEr = {
  id: "shi-er",
  title: "静思",
  author: "yi",
  dynasty: "唐",
  genre: "shi",
  stanzas: [["床前明月光", "疑是地上霜", "举头望明月", "低头思故乡"]],
  source: { kind: "curriculum", list: "t-list", ordinal: 2 },
  textVerification: verified,
};

// 第二行与 shi-er 的第二行完全相同，作者不同：author 模式必须避开这一句
const shiSan = {
  id: "shi-san",
  title: "夜读",
  author: "jia",
  dynasty: "宋",
  genre: "shi",
  stanzas: [["夜读不知暑", "疑是地上霜", "窗竹弄秋翠", "空山落叶时"]],
  source: { kind: "extra", reason: "测试" },
  textVerification: verified,
};

/** 每次返回深拷贝，避免某个测试的修改污染其他测试 */
export const fixtureRaw = (): RawContent =>
  structuredClone<RawContent>({
    lists: { "lists.json": list },
    authors: {
      "jia.json": { id: "jia", name: "甲", dynasty: "唐", bio: "测试作者甲" },
      "yi.json": { id: "yi", name: "乙", dynasty: "宋", bio: "测试作者乙" },
    },
    poems: { "ci-yi.json": ciYi, "shi-er.json": shiEr, "shi-san.json": shiSan },
    chapters: {
      "ch-mixed.json": {
        id: "ch-mixed",
        kind: "theme",
        volume: "v-1",
        order: 1,
        name: "混合章",
        subtitle: "测试",
        summary: "测试",
        poets: ["jia", "yi"],
        requires: [],
        stages: [
          {
            id: "st-1",
            name: "诗与词",
            intro: "测试",
            level: "junior",
            poems: ["ci-yi", "shi-er"],
            modes: ["next-line", "author"],
          },
          { id: "st-2", name: "重复句", intro: "测试", level: "junior", poems: ["shi-san"] },
        ],
      },
      "ch-poet.json": {
        id: "ch-poet",
        kind: "poet",
        volume: "v-1",
        order: 2,
        name: "诗人章",
        subtitle: "测试",
        summary: "测试",
        poets: ["jia"],
        requires: ["st-2"],
        stages: [
          {
            id: "st-3",
            name: "倒接",
            intro: "测试",
            level: "junior",
            poems: ["ci-yi"],
            modes: ["prev-line"],
            enemy: { name: "测试敌", hp: 2, attack: 1 },
          },
        ],
      },
    },
    volumes: { "index.json": { id: "v-1", name: "卷一", order: 1, description: "测试" } },
  });

export function makeLibrary(mutate: (raw: RawContent) => void = () => {}): Library {
  const raw = fixtureRaw();
  mutate(raw);
  return buildLibrary(raw);
}

/** 测试里常用的类型化取数 */
export function one<T>(value: unknown): T {
  return value as T;
}
