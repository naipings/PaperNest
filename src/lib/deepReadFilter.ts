import type { DeepRead, Paper } from "../types";

/** 一次只选一个条件，再与标题搜索同时生效。主领域来自论文库，任务条件来自精读状态和已读标记。 */
export type DeepReadFacet =
  | { kind: "all" }
  | { kind: "task"; id: "unread" | "read" | "active" | "draft" | "failed" }
  | { kind: "category"; id: string };

export function parseDeepReadFacet(value: string): DeepReadFacet {
  if (value.startsWith("task:")) return { kind: "task", id: value.slice(5) as "unread" | "read" | "active" | "draft" | "failed" };
  if (value.startsWith("category:")) return { kind: "category", id: value.slice(9) };
  return { kind: "all" };
}

export function filterDeepReads(tasks: DeepRead[], papers: Paper[], query: string, facet: DeepReadFacet): DeepRead[] {
  const needle = query.trim().toLowerCase();
  return tasks.filter(task => {
    if (needle && !task.title.toLowerCase().includes(needle)) return false;
    if (facet.kind === "all") return true;
    if (facet.kind === "task") {
      if (facet.id === "unread") return task.status === "completed" && !task.read;
      if (facet.id === "read") return task.status === "completed" && task.read;
      if (facet.id === "active") return task.status === "queued" || task.status === "running";
      if (facet.id === "draft") return task.status === "draft";
      return task.status === "failed" || task.status === "cancelled";
    }
    const categoryId = papers.find(paper => paper.id === task.paperId && !paper.deletedAt)?.categoryId;
    return facet.id === "none" ? !categoryId : categoryId === facet.id;
  });
}
