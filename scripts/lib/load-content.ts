/**
 * Node 端内容加载：供校验脚本与测试使用。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { RawContent } from "../../src/core/content";
import { groupRawFiles } from "../../src/core/content";

export function readDataDir(dataDir: string): RawContent {
  const files: Record<string, unknown> = {};
  for (const dir of readdirSync(dataDir)) {
    const full = join(dataDir, dir);
    if (!statSync(full).isDirectory()) continue;
    for (const file of readdirSync(full)) {
      if (!file.endsWith(".json")) continue;
      files[`${dir}/${file}`] = JSON.parse(readFileSync(join(full, file), "utf8"));
    }
  }
  return groupRawFiles(files);
}
