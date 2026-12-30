/**
 * 浏览器端内容加载：用 Vite 的 glob 把 data/ 下的 JSON 全部静态打入包里。
 * Node 端（校验脚本、测试）走 scripts/lib/load-content.ts，两条路径最终都进入 buildLibrary。
 */
import type { RawContent } from "../core/content";
import { groupRawFiles } from "../core/content";

const modules = import.meta.glob("../../data/**/*.json", {
  eager: true,
  import: "default",
});

export function loadRawContent(): RawContent {
  const files: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(modules)) {
    files[path.replace(/^.*?\/data\//, "")] = value;
  }
  return groupRawFiles(files);
}
