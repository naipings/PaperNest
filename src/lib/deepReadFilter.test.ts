import { describe, expect, it } from "vitest";
import { filterDeepReads, parseDeepReadFacet } from "./deepReadFilter";
import type { DeepRead, Paper } from "../types";

const task = (patch: Partial<DeepRead>): DeepRead => ({
  id: "t", paperId: null, sourceKind: "external", title: "Memory", sourceName: "a.pdf",
  workspacePath: "w", status: "completed", stage: null, error: null, validation: [], model: null, read: false,
  createdAt: "t", updatedAt: "t", ...patch,
});
const paper = (patch: Partial<Paper>): Paper => ({
  id: "p", titleEn: "P", authors: [], tagIds: [], status: "unread", favorite: false, createdAt: "t", updatedAt: "t", ...patch,
});

describe("filterDeepReads", () => {
  const tasks = [
    task({ id: "a", title: "SubtleMemory", paperId: "p1", sourceKind: "library", status: "completed", read: false }),
    task({ id: "b", title: "Causal Edit", paperId: "p2", sourceKind: "library", status: "completed", read: true }),
    task({ id: "c", title: "Running note", status: "running" }),
    task({ id: "d", title: "Failed draft", status: "failed" }),
  ];
  const papers = [paper({ id: "p1", categoryId: "cat-nlp" }), paper({ id: "p2" })];

  it("keeps a title search and one task or category condition together", () => {
    expect(filterDeepReads(tasks, papers, "mem", { kind: "all" }).map(item => item.id)).toEqual(["a"]);
    expect(filterDeepReads(tasks, papers, "", parseDeepReadFacet("task:unread")).map(item => item.id)).toEqual(["a"]);
    expect(filterDeepReads(tasks, papers, "", parseDeepReadFacet("task:read")).map(item => item.id)).toEqual(["b"]);
    expect(filterDeepReads(tasks, papers, "", parseDeepReadFacet("task:active")).map(item => item.id)).toEqual(["c"]);
    expect(filterDeepReads(tasks, papers, "", parseDeepReadFacet("task:failed")).map(item => item.id)).toEqual(["d"]);
    expect(filterDeepReads(tasks, papers, "edit", parseDeepReadFacet("category:none")).map(item => item.id)).toEqual(["b"]);
    expect(filterDeepReads(tasks, papers, "", parseDeepReadFacet("category:cat-nlp")).map(item => item.id)).toEqual(["a"]);
  });
});
