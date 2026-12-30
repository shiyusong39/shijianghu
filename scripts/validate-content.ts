/**
 * 内容校验：所有 JSON 必须通过 Schema 与交叉引用检查。
 *
 *   npm run validate:content            # 常规校验
 *   npm run validate:content -- --strict # 额外要求所有文本与篇目出处均已核对
 */
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildLibrary, defaultQuestionCount } from "../src/core/content";
import { ContentError } from "../src/core/content";
import { readDataDir } from "./lib/load-content";

const strict = process.argv.includes("--strict");
const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

try {
  const lib = buildLibrary(readDataDir(dataDir));

  console.log(
    `卷 ${lib.volumes.length} · 章 ${lib.chapters.size} · 关 ${lib.stages.size} · 作品 ${lib.poems.size} · 作者 ${lib.authors.size}`,
  );
  for (const volume of lib.volumes) {
    const chapters = [...lib.chapters.values()]
      .filter((c) => c.volume === volume.id)
      .sort((a, b) => a.order - b.order);
    console.log(`\n${volume.name}`);
    for (const chapter of chapters) {
      console.log(`  ${chapter.name}（${chapter.stages.length} 关）`);
      for (const stage of chapter.stages) {
        const n = stage.questionCount ?? defaultQuestionCount(stage, lib.poems);
        const hp = stage.enemy?.hp ?? Math.ceil(n * 0.7);
        console.log(
          `    ${stage.id.padEnd(14)} ${stage.name} · ${stage.poems.length} 篇 · ${n} 题 / 敌 ${hp} 血 · ${stage.level}`,
        );
      }
    }
  }

  const unverifiedTexts = [...lib.poems.values()].filter(
    (p) => p.textVerification.status === "unverified",
  );
  const unverifiedSources = [...lib.poems.values()].filter((p) => {
    if (p.source.kind !== "curriculum") return false;
    const list = lib.lists.get(p.source.list);
    return list?.verification.status === "unverified";
  });
  const unverifiedLists = [...lib.lists.values()].filter(
    (l) => l.verification.status === "unverified",
  );

  console.log(
    `\n原文待核对的作品：${unverifiedTexts.length}（${unverifiedTexts.map((p) => p.id).join(", ") || "无"}）`,
  );
  console.log(`出处待核对的作品：${unverifiedSources.length}`);
  console.log(
    `待核对的课标目录：${unverifiedLists.length}（${unverifiedLists.map((l) => l.id).join(", ") || "无"}）`,
  );

  if (
    strict &&
    (unverifiedTexts.length > 0 || unverifiedSources.length > 0 || unverifiedLists.length > 0)
  ) {
    console.error("\n严格模式：存在未核对内容，校验不通过。");
    process.exit(1);
  }
  console.log("\n内容校验通过。");
} catch (error) {
  if (error instanceof ContentError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
