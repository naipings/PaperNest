import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DeepReadMarkdown } from "./DeepReadMarkdown";
import { backend } from "../../services/backend";

describe("deep-read report figures", () => {
  afterEach(() => vi.restoreAllMocks());

  it("loads workspace figures through the managed library path", async () => {
    const read = vi.spyOn(backend, "readPdf").mockResolvedValue(new Uint8Array([137, 80, 78, 71]));
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:figure"), revokeObjectURL: vi.fn() });

    render(<DeepReadMarkdown taskId="t1" text={"![图 2：方法流程](figures/paper-Figure2-1.png)"} />);

    expect(await screen.findByRole("img", { name: "图 2：方法流程" })).toHaveAttribute("src", "blob:figure");
    expect(read).toHaveBeenCalledWith("deepread/t1/figures/paper-Figure2-1.png");
  });

  it("shows the read error for a missing figure", async () => {
    vi.spyOn(backend, "readPdf").mockRejectedValue(new Error("文件不存在"));

    render(<DeepReadMarkdown taskId="t1" text={"![图 9](figures/x.png)"} />);

    expect(await screen.findByText("插图读取失败：figures/x.png（文件不存在）")).toBeInTheDocument();
  });

  it("makes evidence segments and figures clickable in compare mode", async () => {
    vi.spyOn(backend, "readPdf").mockResolvedValue(new Uint8Array([137, 80, 78, 71]));
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:figure"), revokeObjectURL: vi.fn() });
    const onEvidence = vi.fn();
    const onFigure = vi.fn();

    render(<DeepReadMarkdown
      taskId="t1"
      text={"结论 (Evidence: Page 1, P0005; Page 3, Fig. 2)\n\n![图 2](figures/paper-Figure2-1.png)"}
      onEvidence={onEvidence}
      onFigure={onFigure}
    />);

    fireEvent.click(screen.getByRole("link", { name: "Page 3, Fig. 2" }));
    expect(onEvidence).toHaveBeenCalledWith("Page 3, Fig. 2");
    fireEvent.click(await screen.findByRole("img", { name: "图 2" }));
    await waitFor(() => expect(onFigure).toHaveBeenCalledWith("figures/paper-Figure2-1.png"));
  });

  it("opens a figure on double click and does not jump when compare mode is active", async () => {
    vi.spyOn(backend, "readPdf").mockResolvedValue(new Uint8Array([137, 80, 78, 71]));
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:figure"), revokeObjectURL: vi.fn() });
    const onFigure = vi.fn();
    render(<DeepReadMarkdown taskId="t1" text={"![图 2](figures/paper-Figure2-1.png)"} onFigure={onFigure} />);
    fireEvent.doubleClick(await screen.findByRole("img", { name: "图 2" }));
    expect(await screen.findByRole("dialog", { name: "放大插图" })).toBeInTheDocument();
    expect(onFigure).not.toHaveBeenCalled();
  });

  it("reports a failed PDF redraw while keeping the preview", async () => {
    vi.spyOn(backend, "readPdf").mockResolvedValueOnce(new Uint8Array([137, 80, 78, 71])).mockRejectedValueOnce(new Error("原文件不存在"));
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() });
    const box = { x1: 0, y1: 0, x2: 100, y2: 100 };
    const figure = { name: "2", figType: "Figure", page: 1, caption: "", image: "figures/x.png", regionBoundary: box, captionBoundary: box };
    render(<DeepReadMarkdown taskId="t1" text="![图 2](figures/x.png)" figures={[figure]} pdfPath="source.pdf" />);
    fireEvent.doubleClick(await screen.findByRole("img", { name: "图 2" }));
    expect(await screen.findByText("高清图生成失败，显示预览图（原文件不存在）")).toBeInTheDocument();
    expect(screen.getByRole("dialog").querySelector("img")).toHaveAttribute("src", "blob:preview");
  });

  it("keeps evidence as plain text outside compare mode", () => {
    render(<DeepReadMarkdown text={"结论 (Evidence: Page 1, P0005)"} />);

    expect(screen.queryByRole("link")).toBeNull();
  });
});
