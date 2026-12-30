import { describe, expect, it } from "vitest";
import {
  ContentError,
  buildLibrary,
  defaultEnemy,
  defaultQuestionCount,
  groupRawFiles,
} from "./content";
import type { Volume } from "./schema";
import { makeLibrary, one } from "../test/fixture";
import { readDataDir } from "../../scripts/lib/load-content";

describe("buildLibrary", () => {
  it("接受合法内容并建立索引", () => {
    const lib = makeLibrary();
    expect(lib.poems.size).toBe(3);
    expect(lib.stages.size).toBe(3);
    expect(lib.stages.get("st-3")?.chapter.id).toBe("ch-poet");
    expect(lib.volumes.map((v: Volume) => v.id)).toEqual(["v-1"]);
  });

  it("作品引用不存在的作者时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ author: string }>(raw.poems["ci-yi.json"]).author = "nobody";
      }),
    ).toThrow(/作者不存在/);
  });

  it("词缺少词牌名时报错，错误信息指向字段", () => {
    try {
      makeLibrary((raw) => {
        delete one<{ tune?: string }>(raw.poems["ci-yi.json"]).tune;
      });
      throw new Error("应当抛出 ContentError");
    } catch (error) {
      expect(error).toBeInstanceOf(ContentError);
      const issue = (error as ContentError).issues.find((i) => i.path === "tune");
      expect(issue?.file).toBe("poems/ci-yi.json");
    }
  });

  it("诗不应填写词牌名", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ tune?: string }>(raw.poems["shi-er.json"]).tune = "浣溪沙";
      }),
    ).toThrow(/不应填写词牌名/);
  });

  it("同一课标目录内序号重复时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ source: { ordinal: number } }>(raw.poems["shi-er.json"]).source.ordinal = 1;
      }),
    ).toThrow(/序号相同/);
  });

  it("序号超出目录篇目数时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ source: { ordinal: number } }>(raw.poems["ci-yi.json"]).source.ordinal = 11;
      }),
    ).toThrow(/超出目录/);
  });

  it("引用不存在的课标目录时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ source: { list: string } }>(raw.poems["ci-yi.json"]).source.list = "nope";
      }),
    ).toThrow(/课标目录不存在/);
  });

  it("关卡引用了不在章节诗人列表中的作品时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        const chapter = one<{ stages: { poems: string[] }[] }>(raw.chapters["ch-poet.json"]);
        chapter.stages[0]!.poems = ["shi-er"];
      }),
    ).toThrow(/不在章节诗人列表/);
  });

  it("引用不存在的作品时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        const chapter = one<{ stages: { poems: string[] }[] }>(raw.chapters["ch-mixed.json"]);
        chapter.stages[0]!.poems = ["ghost"];
      }),
    ).toThrow(/作品不存在/);
  });

  it("敌人血量高于合理比例时报错", () => {
    // st-1 共 12 行 → 8 题，血量上限 ceil(8 × 0.75) = 6
    expect(() =>
      makeLibrary((raw) => {
        const chapter = one<{ stages: [{ enemy?: unknown }, { enemy?: unknown }] }>(
          raw.chapters["ch-mixed.json"],
        );
        chapter.stages[0]!.enemy = { name: "过强", hp: 7, attack: 1 };
      }),
    ).toThrow(/过高/);
  });

  it("章的解锁依赖指向本章关卡时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ requires: string[] }>(raw.chapters["ch-mixed.json"]).requires = ["st-2"];
      }),
    ).toThrow(/不能指向本章/);
  });

  it("全局关卡 id 必须唯一", () => {
    expect(() =>
      makeLibrary((raw) => {
        const chapter = one<{ stages: [{ id: string }, { id: string }] }>(
          raw.chapters["ch-mixed.json"],
        );
        chapter.stages[1]!.id = "st-3";
      }),
    ).toThrow(/关卡 id 重复/);
  });

  it("正文行包含标点时报错", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ stanzas: string[][] }>(raw.poems["shi-er.json"]).stanzas[0]![0] = "床前明月光，";
      }),
    ).toThrow(/不应包含标点/);
  });

  it("未知字段不会静默通过", () => {
    expect(() =>
      makeLibrary((raw) => {
        one<{ extra: boolean }>(raw.authors["jia.json"]).extra = true;
      }),
    ).toThrow(ContentError);
  });
});

describe("groupRawFiles", () => {
  it("按目录归类的数组会被展开，curriculum 归入 lists，未知目录被忽略", () => {
    const raw = groupRawFiles({
      "curriculum/lists.json": [{}, {}],
      "authors/a.json": { id: "x" },
      "README.md": {},
    });
    expect(Object.keys(raw.lists)).toEqual(["lists.json[0]", "lists.json[1]"]);
    expect(Object.keys(raw.authors)).toEqual(["a.json"]);
    expect(Object.keys(raw.poems)).toEqual([]);
  });
});

describe("缺省数值", () => {
  it("题目数取行数的七成，至少 4 题；敌人血量取题目数的七成", () => {
    const lib = makeLibrary();
    const stage = lib.stages.get("st-1")!.stage;
    expect(defaultQuestionCount(stage, lib.poems)).toBe(8); // 12 行 × 0.7 ≈ 8
    expect(defaultEnemy(stage, lib.poems).hp).toBe(6); // ceil(8 × 0.7)
    expect(defaultQuestionCount(lib.stages.get("st-3")!.stage, lib.poems)).toBe(6); // 8 行 × 0.7
  });
});

describe("真实内容数据", () => {
  it("通过全部校验，且每一关都至少有一首作品", () => {
    const lib = buildLibrary(readDataDir("data"));
    expect(lib.chapters.size).toBeGreaterThan(0);
    for (const stage of lib.stages.values()) expect(stage.stage.poems.length).toBeGreaterThan(0);
  });
});
