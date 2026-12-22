import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DeepRead, DeepReadDetail } from "../types";

const { get, list, remove, setRead, ask, saveReport } = vi.hoisted(() => ({
  get: vi.fn(), list: vi.fn(), remove: vi.fn(), setRead: vi.fn(), ask: vi.fn(), saveReport: vi.fn(),
}));
vi.mock("../services/backend", () => ({ isTauri: () => true, backend: {
  deepreadList: list, deepreadGet: get,
  deepreadAsk: ask,
  deepreadSaveReport: saveReport,
  deepreadDelete: remove,
  deepreadSetRead: setRead,
  researchGetSettings: async () => ({ enabled: true, apiKeySaved: true }),
} }));
vi.mock("../state/LibraryContext", () => ({ useLibrary: () => ({ data: { papers: [{ id: "paper-A" }], folders: [] }, refresh: vi.fn() }) }));
vi.mock("./LlmTopbar", () => ({ fillFromPdf: vi.fn(), importPorts: {} }));
vi.mock("../lib/pdfParagraphs", () => ({ extractPdfParagraphs: vi.fn() }));
vi.mock("../lib/researchAttachments", () => ({ toBase64: vi.fn() }));
vi.mock("./PdfReader", async () => ({ PdfReader: (await import("react")).forwardRef(() => null) }));
import { DeepReadView } from "./DeepReadView";

const task = (id: string): DeepRead => ({
  id, paperId: null, sourceKind: "external", title: `论文 ${id}`, sourceName: `${id}.pdf`,
  workspacePath: id, status: "completed", stage: null, error: null, validation: [], model: null, read: false,
  createdAt: "2026-10-15T01:00:00Z", updatedAt: "2026-10-15T01:00:00Z",
});
const detail = (id: string): DeepReadDetail => ({ task: task(id), report: `报告正文 ${id}`, messages: [], stagesDone: [], figures: [], paragraphs: [] });

describe("精读任务切换", () => {
  it("退出对照阅读后显示已保存的报告，继续编辑保留前一次修改", async () => {
    const linked = { ...task("A"), sourceKind: "library" as const, paperId: "paper-A" };
    let report = "第一段\n\n第二段";
    list.mockResolvedValue([linked]);
    get.mockImplementation(async () => ({ ...detail("A"), task: linked, report }));
    saveReport.mockImplementation(async (_id: string, value: string) => { report = value; });
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("第一段");
    fireEvent.click(screen.getByRole("button", { name: "对照阅读" }));
    await screen.findByText("第一段");
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    fireEvent.click(screen.getByText("第一段"));
    const first = screen.getByLabelText("编辑这段 Markdown");
    fireEvent.change(first, { target: { value: "对照修改" } });
    fireEvent.blur(first);
    await screen.findByText("已保存");
    fireEvent.click(screen.getByRole("button", { name: "退出对照" }));
    await screen.findByText("对照修改");
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    fireEvent.click(screen.getByText("第二段"));
    const second = screen.getByLabelText("编辑这段 Markdown");
    fireEvent.change(second, { target: { value: "普通修改" } });
    fireEvent.blur(second);
    await screen.findByText("已保存");
    expect(report).toBe("对照修改\n\n普通修改");
  });

  it("requires both confirmations before deleting and allows cancellation at either step", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue(detail("A"));
    remove.mockReset().mockResolvedValue(undefined);
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    fireEvent.click(screen.getByRole("button", { name: "删除任务", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "取消", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "删除任务", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "继续删除", exact: true }));
    expect(screen.getByRole("dialog", { name: "确认永久删除" })).toHaveTextContent("工作区");
    fireEvent.click(screen.getByRole("button", { name: "取消", exact: true }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "删除任务", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "继续删除", exact: true }));
    list.mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "永久删除", exact: true }));
    expect(await screen.findByText("精读任务、报告与本地工作区已删除")).toBeInTheDocument();
    expect(remove).toHaveBeenCalledExactlyOnceWith("A");
  });
  it("shows refresh progress and completion", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue(detail("A"));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    let finish!: (value: DeepRead[]) => void;
    list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "刷新", exact: true }));
    expect(screen.getByRole("button", { name: "刷新中…" })).toBeDisabled();
    await act(async () => finish([task("A")]));
    expect(screen.getByRole("status")).toHaveTextContent("精读列表已刷新");
    expect(screen.getByRole("button", { name: "刷新", exact: true })).toBeEnabled();
  });

  it("较慢的旧请求返回后仍显示新选任务", async () => {
    let resolveA!: (value: DeepReadDetail) => void;
    list.mockResolvedValue([task("A"), task("B")]);
    get.mockImplementation((id: string) => id === "A" ? new Promise(resolve => { resolveA = resolve; }) : Promise.resolve(detail("B")));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: /论文 B 已完成/ }));
    expect(await screen.findByText("报告正文 B")).toBeInTheDocument();
    await act(async () => resolveA(detail("A")));
    expect(screen.getByText("报告正文 B")).toBeInTheDocument();
    expect(screen.queryByText("报告正文 A")).not.toBeInTheDocument();
  });

  it("切换已完成任务时复制全文保持显示", async () => {
    let resolveB!: (value: DeepReadDetail) => void;
    list.mockResolvedValue([task("A"), task("B")]);
    get.mockImplementation((id: string) => id === "A" ? Promise.resolve(detail("A")) : new Promise(resolve => { resolveB = resolve; }));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    expect(await screen.findByRole("button", { name: "复制全文" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /论文 B 已完成/ }));
    expect(screen.getByRole("button", { name: "复制全文" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "开始生成" })).not.toBeInTheDocument();
    await act(async () => resolveB(detail("B")));
    expect(await screen.findByText("报告正文 B")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "复制全文" })).toBeInTheDocument();
  });

  it("报告下滚后收起标题，回到顶部后展开", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue(detail("A"));
    const { container } = render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    const report = container.querySelector(".deepread-report");
    expect(report).toBeInstanceOf(HTMLElement);
    report!.scrollTop = 120;
    fireEvent.scroll(report!);
    expect(container.querySelector(".deepread-main")).toHaveClass("is-reading");
    report!.scrollTop = 0;
    fireEvent.scroll(report!);
    expect(container.querySelector(".deepread-main")).not.toHaveClass("is-reading");
  });

  it("已完成报告可从未读标为已读", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue(detail("A"));
    setRead.mockImplementation(async (id: string, read: boolean) => ({ ...task(id), read }));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    fireEvent.click(screen.getAllByRole("button", { name: "标为已读：论文 A" })[0]);
    expect(await screen.findAllByRole("button", { name: "标为未读：论文 A" })).toHaveLength(2);
    expect(setRead).toHaveBeenCalledWith("A", true);
  });

  it("按标题筛掉其他精读，右侧仍保留当前报告", async () => {
    list.mockResolvedValue([task("A"), task("B")]);
    get.mockResolvedValue(detail("A"));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    fireEvent.change(screen.getByRole("textbox", { name: "搜索精读" }), { target: { value: "论文 B" } });
    expect(screen.queryByRole("button", { name: /论文 A 已完成/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /论文 B 已完成/ })).toBeInTheDocument();
    expect(screen.getByText("报告正文 A")).toBeInTheDocument();
  });

  it("回到正在追问的任务时仍显示问题和回答进度", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue({
      ...detail("A"),
      asking: true,
      messages: [{ role: "user", content: "这篇方法的输入是什么？", createdAt: "2026-10-27T01:00:00Z" }],
    });
    render(<DeepReadView onOpenPaper={() => undefined} />);
    expect(await screen.findByText("这篇方法的输入是什么？")).toBeInTheDocument();
    expect(screen.getByText("正在回答…")).toBeInTheDocument();
  });

  it("经普通任务返回时再次打开未完成的追问", async () => {
    list.mockResolvedValue([task("A"), task("B")]);
    get.mockImplementation(async (id: string) => ({ ...detail(id), asking: id === "A" }));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("正在回答…");
    fireEvent.click(screen.getByRole("button", { name: /论文 B 已完成/ }));
    await screen.findByText("报告正文 B");
    fireEvent.click(screen.getByRole("button", { name: /论文 A 已完成/ }));
    expect(await screen.findByText("正在回答…")).toBeInTheDocument();
  });

  it("上一任务回答完成后，当前任务仍能收到最终回答", async () => {
    let finish!: (value: DeepReadDetail) => void;
    list.mockResolvedValue([task("A"), task("B")]);
    ask.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    get.mockImplementation(async (id: string) => ({ ...detail(id), asking: id === "B" }));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    fireEvent.click(screen.getByText("继续追问"));
    fireEvent.change(screen.getByLabelText("精读追问"), { target: { value: "问题 A" } });
    fireEvent.click(screen.getByText("发送"));
    expect(ask).toHaveBeenCalledWith("A", "问题 A");
    fireEvent.click(screen.getByRole("button", { name: /论文 B 已完成/ }));
    await screen.findByText("正在回答…");
    await act(async () => finish(detail("A")));
    get.mockResolvedValue({ ...detail("B"), asking: false, messages: [
      { role: "assistant", content: "回答 B", createdAt: "2026-10-27T01:00:00Z" },
    ] });
    expect(await screen.findByText("回答 B", {}, { timeout: 2500 })).toBeInTheDocument();
    expect(screen.queryByText("正在回答…")).not.toBeInTheDocument();
  });

  it("刷新中发出的追问不会被较早的详情覆盖", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue(detail("A"));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    fireEvent.click(screen.getByText("继续追问"));
    let resolveRefresh!: (value: DeepReadDetail) => void;
    get.mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = resolve; }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "刷新" })); });
    ask.mockResolvedValueOnce({
      ...detail("A"),
      task: { ...task("A"), updatedAt: "2026-10-15T01:01:00Z" },
      messages: [{ role: "assistant", content: "最新回答", createdAt: "2026-10-15T01:01:00Z" }],
    });
    fireEvent.change(screen.getByLabelText("精读追问"), { target: { value: "新问题" } });
    fireEvent.click(screen.getByText("发送"));
    await screen.findByText("最新回答");
    await act(async () => resolveRefresh(detail("A")));
    expect(screen.getByText("最新回答")).toBeInTheDocument();
  });

  it("后端尚未保存提问时保留本地问题，下一次轮询能显示部分回答", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue(detail("A"));
    let finish!: (value: DeepReadDetail) => void;
    ask.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    fireEvent.click(screen.getByText("继续追问"));
    vi.useFakeTimers();
    try {
      fireEvent.change(screen.getByLabelText("精读追问"), { target: { value: "我的问题" } });
      fireEvent.click(screen.getByText("发送"));
      await act(async () => vi.advanceTimersByTimeAsync(800));
      expect(screen.getByText("我的问题", { selector: "article" })).toBeInTheDocument();
      const next = { ...detail("A"), messages: [
        { role: "user" as const, content: "我的问题", createdAt: "2026-10-15T01:01:00Z" },
        { role: "assistant" as const, content: "部分回答", createdAt: "2026-10-15T01:01:00Z" },
      ] };
      get.mockResolvedValueOnce({ ...next, asking: true });
      await act(async () => vi.advanceTimersByTimeAsync(800));
      expect(screen.getByText("部分回答")).toBeInTheDocument();
      await act(async () => finish(next));
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the report actions menu with Escape or an outside click", async () => {
    list.mockResolvedValue([task("A")]);
    get.mockResolvedValue(detail("A"));
    render(<DeepReadView onOpenPaper={() => undefined} />);
    await screen.findByText("报告正文 A");
    const trigger = screen.getByRole("button", { name: "更多操作" });
    fireEvent.click(trigger);
    expect(screen.getByRole("menuitem", { name: "打开文件夹" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
