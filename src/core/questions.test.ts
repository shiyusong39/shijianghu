import { describe, expect, it } from "vitest";
import { ambiguousAuthorLines, buildQuestionBank, linesOf } from "./questions";
import { createRng } from "./rng";
import { makeLibrary } from "../test/fixture";

const lib = makeLibrary();
const rng = createRng(42);

describe("buildQuestionBank · 接句题", () => {
  const stage = lib.stages.get("st-1")!.stage;
  const bank = buildQuestionBank(stage, lib, rng);
  const next = bank.filter((q) => q.mode === "next-line");

  it("每一行（除各阕末行）都对应一道接下句题", () => {
    // 词两阕各 4 行：每阕 3 道；诗 4 行：3 道
    expect(next.filter((q) => q.poemId === "ci-yi")).toHaveLength(6);
    expect(next.filter((q) => q.poemId === "shi-er")).toHaveLength(3);
  });

  it("词不会跨阕提问", () => {
    const ci = next.filter((q) => q.poemId === "ci-yi");
    expect(ci.some((q) => q.prompt === "上片第四句")).toBe(false);
    expect(ci.some((q) => q.prompt === "下片第四句")).toBe(false);
    const upperLast = ci.find((q) => q.prompt === "上片第三句");
    const lowerFirst = ci.find((q) => q.prompt === "下片第一句");
    expect(upperLast?.options[upperLast.answerIndex]).toBe("上片第四句");
    expect(lowerFirst?.options[lowerFirst.answerIndex]).toBe("下片第二句");
  });

  it("位置说明标明阕", () => {
    const q = next.find((x) => x.prompt === "下片第二句")!;
    expect(q.hint).toContain("下阕");
    expect(q.hint).toContain("第 2 句");
  });

  it("每个选项都唯一，且干扰项不等于答案或题干", () => {
    for (const q of bank) {
      expect(new Set(q.options).size).toBe(q.options.length);
      expect(q.options[q.answerIndex]).not.toBe(q.prompt);
      for (const o of q.options) if (o !== q.options[q.answerIndex]) expect(o).not.toBe(q.prompt);
    }
  });

  it("干扰项优先与答案等长", () => {
    const five = next.filter((q) => q.options[q.answerIndex]?.length === 5);
    expect(five.length).toBeGreaterThan(0);
    for (const q of five) expect(q.lenient).toBe(false);
  });

  it("题干标题包含作品名与作者", () => {
    const q = next.find((x) => x.poemId === "ci-yi")!;
    expect(q.heading).toBe("《渔家傲》 · 甲");
  });

  it("熟练度键按答案行计，同题干不同模式共用", () => {
    const q = next.find((x) => x.prompt === "上片第三句")!;
    expect(q.key).toBe("ci-yi:0:3");
  });
});

describe("buildQuestionBank · 接上句题", () => {
  const stage = lib.stages.get("st-3")!.stage;
  const bank = buildQuestionBank(stage, lib, rng);

  it("答案是其上一行，并与接下句题共用同一熟练度键", () => {
    const q = bank.find((x) => x.prompt === "下片第二句")!;
    expect(q.options[q.answerIndex]).toBe("下片第一句");
    expect(q.key).toBe("ci-yi:1:0");
    expect(q.hint).toContain("接上句");
  });

  it("各阕首行不会被提问", () => {
    expect(bank.some((q) => q.prompt === "上片第一句" || q.prompt === "下片第一句")).toBe(false);
  });
});

describe("buildQuestionBank · 作者题", () => {
  const stage = lib.stages.get("st-1")!.stage;
  const bank = buildQuestionBank(stage, lib, rng);
  const author = bank.filter((q) => q.mode === "author");

  it("每首作品一道，题干不含作者信息", () => {
    expect(author).toHaveLength(2);
    for (const q of author) {
      expect(q.heading).toBe("辨认作者");
      expect(q.options[q.answerIndex]).toBe(
        lib.poems.get(q.poemId)!.author === "jia" ? "甲" : "乙",
      );
    }
  });

  it("优先取第二行作题干，避免被标题剧透", () => {
    expect(author.find((q) => q.poemId === "ci-yi")?.prompt).toBe("上片第二句");
  });
});

describe("作者歧义", () => {
  it("多位作者共有的句子不会成为作者题题干，改用该作品的其他句子", () => {
    const ambiguous = ambiguousAuthorLines(lib);
    expect(ambiguous.has("疑是地上霜")).toBe(true);
    expect(ambiguous.has("床前明月光")).toBe(false);

    const stage = {
      ...lib.stages.get("st-1")!.stage,
      modes: ["author" as const],
      poems: ["ci-yi", "shi-er", "shi-san"],
    };
    const author = buildQuestionBank(stage, lib, rng);
    expect(author).toHaveLength(3);
    for (const q of author) expect(ambiguous.has(q.prompt)).toBe(false);
    expect(author.find((q) => q.poemId === "shi-san")?.prompt).toBe("夜读不知暑");
  });
});

describe("linesOf", () => {
  it("展平后带阕与行的位置", () => {
    const lines = linesOf(lib.poems.get("ci-yi")!);
    expect(lines).toHaveLength(8);
    expect(lines[4]).toMatchObject({ stanzaIndex: 1, lineIndex: 0, text: "下片第一句" });
  });
});
