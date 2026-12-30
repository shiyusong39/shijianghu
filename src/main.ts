import { loadRawContent } from "./data";
import { buildLibrary, ContentError, formatIssues } from "./core/content";
import { App } from "./ui/app";
import { createSaveStore } from "./ui/storage";
import "./ui/styles.css";

const root = document.querySelector<HTMLElement>("#app");

if (root) {
  try {
    new App(root, buildLibrary(loadRawContent()), createSaveStore()).start();
  } catch (error) {
    const detail =
      error instanceof ContentError
        ? formatIssues(error.issues)
        : error instanceof Error
          ? error.message
          : String(error);
    root.textContent = `内容加载失败：\n${detail}`;
    root.setAttribute("role", "alert");
    console.error(error);
  }
}
