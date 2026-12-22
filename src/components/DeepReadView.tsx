import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpenCheck, BookOpenText, Check, Columns2, Copy, FolderOpen, Library, Lightbulb, LoaderCircle, MessageSquare, MoreHorizontal, Play, Plus, RefreshCw, RotateCcw, Square, Trash2, X } from "lucide-react";
import { backend, isTauri } from "../services/backend";
import { useLibrary } from "../state/LibraryContext";
import { extractPdfParagraphs } from "../lib/pdfParagraphs";
import { toBase64 } from "../lib/researchAttachments";
import { resolveImportedPaper } from "../lib/importDecisions";
import { fillFromPdf, importPorts } from "./LlmTopbar";
import { FilterMenu } from "./FilterMenu";
import { filterDeepReads, parseDeepReadFacet } from "../lib/deepReadFilter";
import { DeepReadNewCard } from "./deepread/DeepReadNewCard";
import { DeepReadReportTab, stageLabel } from "./deepread/DeepReadReportTab";
import { DeepReadChatTab } from "./deepread/DeepReadChatTab";
import { DeepReadCompare } from "./deepread/DeepReadCompare";
import { Modal } from "./Modal";
import "./deepread/DeepRead.css";
import type { DeepRead, DeepReadDetail, DeepReadStatus, Paper } from "../types";

type Tab = "report" | "chat";

const STATUS_LABEL: Record<DeepReadStatus, string> = {
  draft: "待生成",
  queued: "排队中",
  running: "生成中",
  completed: "已完成",
  failed: "失败",
  cancelled: "已停止",
};

const STATUS_CLASS: Record<DeepReadStatus, string> = {
  draft: "status-draft",
  queued: "status-running",
  running: "status-running",
  completed: "status-completed",
  failed: "status-failed",
  cancelled: "status-cancelled",
};

const isActive = (task: DeepRead) => task.status === "queued" || task.status === "running";
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

function mergeDetail(current: DeepReadDetail | undefined, next: DeepReadDetail) {
  if (current?.task.id !== next.task.id) return next;
  // 追问先在本地显示，后端保存每次回答增量时更新任务时间。
  if (current.task.updatedAt > next.task.updatedAt) return current;
  if (current.asking && next.messages.length < current.messages.length) return current;
  return next;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function DeepReadView({ seed, onOpenPaper, onIdeate }: { seed?: { paperId: string; nonce: number }; onOpenPaper(paper: Paper): void; onIdeate?(paper: Paper): void }) {
  const { data, refresh } = useLibrary();
  const [tasks, setTasks] = useState<DeepRead[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [deletePrompt, setDeletePrompt] = useState<{ task: DeepRead; confirmed: boolean }>();
  const [deleting, setDeleting] = useState(false);
  const [detail, setDetail] = useState<DeepReadDetail>();
  const [tab, setTab] = useState<Tab>("report");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingAskId, setPendingAskId] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [compareId, setCompareId] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [detailRevision, setDetailRevision] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [taskQuery, setTaskQuery] = useState("");
  const [taskFacet, setTaskFacet] = useState("all");
  const moreRef = useRef<HTMLDivElement>(null);
  const reportByTask = useRef(new Map<string, boolean>());
  const selected = tasks.find(task => task.id === selectedId);
  const visibleTasks = useMemo(
    () => filterDeepReads(tasks, data?.papers ?? [], taskQuery, parseDeepReadFacet(taskFacet)),
    [tasks, data?.papers, taskQuery, taskFacet],
  );
  const taskFilterGroups = useMemo(() => {
    const used = new Set(tasks.flatMap(task => {
      const categoryId = data?.papers.find(paper => paper.id === task.paperId && !paper.deletedAt)?.categoryId;
      return categoryId ? [categoryId] : [];
    }));
    const categories = (data?.categories ?? []).filter(category => used.has(category.id));
    const uncategorized = tasks.some(task => !data?.papers.find(paper => paper.id === task.paperId && !paper.deletedAt)?.categoryId);
    return [
      { options: [{ id: "all", label: "全部精读" }] },
      { title: "任务", options: [
        { id: "task:unread", label: "未读报告" },
        { id: "task:read", label: "已读报告" },
        { id: "task:active", label: "进行中" },
        { id: "task:draft", label: "待生成" },
        { id: "task:failed", label: "失败或已停止" },
      ] },
      { title: "主领域", options: [
        ...categories.map(category => ({ id: `category:${category.id}`, label: category.name })),
        ...(uncategorized ? [{ id: "category:none", label: "未分类或未入库" }] : []),
      ] },
    ];
  }, [tasks, data?.papers, data?.categories]);
  const filtering = taskQuery.trim() !== "" || taskFacet !== "all";
  const answering = pendingAskId === selected?.id || (detail?.task.id === selected?.id && !!detail?.asking);
  const onReadingChange = useCallback((next: boolean) => setReading(next), []);

  useEffect(() => {
    if (!moreOpen) return;
    moreRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        moreRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [moreOpen]);

  const showError = useCallback((error: unknown) => setNotice(messageOf(error)), []);

  const loadTasks = useCallback(async () => {
    const list = await backend.deepreadList();
    setTasks(list);
    setSelectedId(current => current ?? list[0]?.id);
  }, []);

  useEffect(() => {
    if (seed) setCreating(true);
  }, [seed]);

  useEffect(() => {
    if (!isTauri()) return;
    void backend.researchGetSettings().then(settings => setReady(settings.enabled && settings.apiKeySaved)).catch(showError);
    void loadTasks().catch(showError);
  }, [loadTasks, showError]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(undefined);
      return;
    }
    let current = true;
    setDetail(currentDetail => currentDetail?.task.id === selectedId ? currentDetail : undefined);
    setLoadingDetail(true);
    void backend.deepreadGet(selectedId).then(next => {
      if (current) setDetail(previous => mergeDetail(previous, next));
    }).catch(error => { if (current) showError(error); }).finally(() => {
      if (current) setLoadingDetail(false);
    });
    return () => { current = false; };
  }, [selectedId, selected?.updatedAt, detailRevision, showError]);

  useEffect(() => {
    if (detail?.asking && detail.task.id === selectedId) setTab("chat");
  }, [detail?.asking, detail?.task.id, selectedId]);

  useEffect(() => {
    if (!answering || !selectedId) return;
    let active = true;
    const poll = async () => {
      try {
        const next = await backend.deepreadGet(selectedId);
        if (active) setDetail(current => current?.task.id === selectedId && current.asking ? mergeDetail(current, next) : current);
      } catch (error) {
        if (active) showError(error);
      } finally {
        if (active) timer = window.setTimeout(poll, 800);
      }
    };
    let timer = window.setTimeout(poll, 800);
    return () => { active = false; window.clearTimeout(timer); };
  }, [answering, selectedId, showError]);

  const hasActive = tasks.some(isActive);

  useEffect(() => {
    if (!hasActive) return;
    const timer = window.setInterval(() => void loadTasks().catch(showError), 2000);
    return () => window.clearInterval(timer);
  }, [hasActive, loadTasks, showError]);

  const readPaperIds = useMemo(
    () => new Set(tasks.filter(task => task.status === "completed" && task.paperId).map(task => task.paperId!)),
    [tasks],
  );

  const queueCreated = async (createdIds: string[], notes: string[]) => {
    await loadTasks();
    if (createdIds.length) {
      setCreating(false);
      setSelectedId(createdIds[0]);
      setTab("report");
    }
    const head = createdIds.length ? `已加入 ${createdIds.length} 篇精读，按顺序逐篇生成` : "";
    setNotice([head, ...notes].filter(Boolean).join("；"));
  };

  const createFromLibrary = async (papers: Paper[]) => {
    const createdIds: string[] = [];
    const notes: string[] = [];
    for (let index = 0; index < papers.length; index++) {
      const paper = papers[index];
      setBusy(`正在抽取正文 ${index + 1}/${papers.length}：${paper.titleZh || paper.titleEn}`);
      try {
        const pages = await extractPdfParagraphs(await backend.readPdf(paper.pdfPath!));
        const task = await backend.deepreadCreate({ paperId: paper.id, title: paper.titleEn, sourceName: fileName(paper.pdfPath!), pages });
        await backend.deepreadRun(task.id, false);
        createdIds.push(task.id);
      } catch (error) {
        notes.push(`《${paper.titleZh || paper.titleEn}》${messageOf(error)}`);
      }
    }
    setBusy("");
    await queueCreated(createdIds, notes);
  };

  const createFromFiles = async (files: File[]) => {
    const createdIds: string[] = [];
    const notes: string[] = [];
    const { extractPdfCover } = await import("../lib/extractPdfCover");
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      setBusy(`正在抽取正文 ${index + 1}/${files.length}：${file.name}`);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const cover = await extractPdfCover(bytes);
        const pages = await extractPdfParagraphs(bytes);
        const task = await backend.deepreadCreate({
          title: cover.titleEn || file.name.replace(/\.pdf$/i, ""),
          sourceName: file.name,
          pdfBase64: toBase64(bytes),
          pages,
        });
        await backend.deepreadRun(task.id, false);
        createdIds.push(task.id);
      } catch (error) {
        notes.push(`${file.name}：${messageOf(error)}`);
      }
    }
    setBusy("");
    await queueCreated(createdIds, notes);
  };

  const run = async (restart: boolean) => {
    if (!selected) return;
    if (restart && !confirm("重新生成会清空已生成的五个阶段，确定继续？")) return;
    try {
      await backend.deepreadRun(selected.id, restart);
      setNotice("");
      setTab("report");
      await loadTasks();
    } catch (error) {
      showError(error);
    }
  };

  const cancel = async () => {
    if (!selected) return;
    try {
      await backend.deepreadCancel(selected.id);
      await loadTasks();
    } catch (error) {
      showError(error);
    }
  };

  const setRead = async (task: DeepRead, read: boolean) => {
    const previous = task.read;
    setTasks(current => current.map(item => item.id === task.id ? { ...item, read } : item));
    try {
      const next = await backend.deepreadSetRead(task.id, read);
      setTasks(current => current.map(item => item.id === next.id ? next : item));
    } catch (error) {
      setTasks(current => current.map(item => item.id === task.id ? { ...item, read: previous } : item));
      showError(error);
    }
  };

  const remove = async (id: string) => {
    setDeleting(true);
    try {
      await backend.deepreadDelete(id);
      if (selectedId === id) setSelectedId(undefined);
      await loadTasks();
      setDeletePrompt(undefined);
      setNotice("精读任务、报告与本地工作区已删除");
    } catch (error) {
      showError(error);
    } finally {
      setDeleting(false);
    }
  };

  const ask = async (question: string) => {
    if (!selected) return false;
    const id = selected.id;
    setPendingAskId(id);
    setTab("chat");
    setDetail(current => {
      if (!current || current.task.id !== id) return current;
      return { ...current, asking: true, messages: [...current.messages, { role: "user", content: question, createdAt: new Date().toISOString() }] };
    });
    try {
      const next = await backend.deepreadAsk(id, question);
      setDetail(current => current?.task.id === next.task.id ? next : current);
      return true;
    } catch (error) {
      showError(error);
      try {
        const next = await backend.deepreadGet(id);
        setDetail(current => current?.task.id === id ? next : current);
      } catch (reloadError) {
        showError(reloadError);
      }
      return false;
    } finally {
      setPendingAskId(current => current === id ? undefined : current);
    }
  };

  const deleteTurn = async (messageIndex: number) => {
    if (!selected) return;
    try {
      const next = await backend.deepreadDeleteTurn(selected.id, messageIndex);
      setDetail(current => current?.task.id === next.task.id ? next : current);
    } catch (error) {
      showError(error);
    }
  };

  const copyReport = async () => {
    if (!detail?.report || detail.task.id !== selected?.id) return;
    try {
      await navigator.clipboard.writeText(detail.report);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch (error) {
      showError(error);
    }
  };

  const addToLibrary = async () => {
    if (!selected) return;
    setBusy("正在加入论文库…");
    try {
      const [imported] = await backend.importPdfPaths([`${selected.workspacePath}/source.pdf`], null);
      let paper = imported.paper;
      const notes: string[] = [];
      if (imported.isNew) {
        const filled = await fillFromPdf(paper, false);
        if (filled.failure) notes.push(`读取 PDF 信息失败：${filled.failure}`);
        const catalog = (await backend.initialize()).papers.filter(item => !item.deletedAt);
        const decided = await resolveImportedPaper(filled.paper, catalog, importPorts, new Set());
        if (decided.note) notes.push(decided.note);
        if (!decided.paper) {
          setNotice("已取消加入论文库");
          return;
        }
        paper = decided.paper;
      }
      await backend.deepreadLinkPaper(selected.id, paper.id);
      await refresh();
      await loadTasks();
      setNotice([`已加入论文库：${paper.titleZh || paper.titleEn}`, ...notes].join("；"));
    } catch (error) {
      showError(error);
    } finally {
      setBusy("");
    }
  };

  if (!isTauri()) {
    return (
      <main className="content-page research-page deepread-page">
        <header className="page-heading"><h1>论文精读</h1><p>请在桌面端使用此功能。</p></header>
      </main>
    );
  }

  const linkedPaper = selected?.paperId ? data?.papers.find(paper => paper.id === selected.paperId && !paper.deletedAt) : undefined;
  const matched = selected && detail?.task.id === selected.id ? detail : undefined;
  if (matched) reportByTask.current.set(matched.task.id, !!matched.report.trim());
  const stagesDone = matched?.stagesDone ?? [];
  const hasReport = matched
    ? !!matched.report.trim()
    : !!selected && (reportByTask.current.get(selected.id) ?? selected.status === "completed");

  const saveReport = async (id: string, report: string) => {
    await backend.deepreadSaveReport(id, report);
    setDetail(current => current?.task.id === id ? { ...current, report } : current);
  };

  if (compareId) {
    return <DeepReadCompare tasks={tasks} initialId={compareId} onSave={saveReport} onExit={id => {
      setSelectedId(id);
      setCompareId(undefined);
    }} />;
  }

  return (
    <main className="content-page research-page deepread-page">
        <header className="deepread-heading page-heading">
          <div className="page-title-block">
            <div className="page-title-row">
              <span className="page-title-icon"><BookOpenCheck size={19} /></span>
              <h1>论文精读</h1>
              <span className="deepread-heading-count">{tasks.length} 个任务</span>
            </div>
          </div>
        <div className="page-heading-actions">
          <button type="button" className="secondary" disabled={!!busy || refreshing} aria-busy={refreshing} onClick={async () => {
            setRefreshing(true);
            try { await loadTasks(); setDetailRevision(value => value + 1); setNotice("精读列表已刷新"); }
            catch (error) { showError(error); }
            finally { setRefreshing(false); }
          }}>
            <RefreshCw size={15} className={refreshing ? "spin" : ""} />
            {refreshing ? "刷新中…" : "刷新"}
          </button>
          <button type="button" className="primary" disabled={!!busy} onClick={() => { setNotice(""); setCreating(true); }}><Plus size={16} />新建精读</button>
        </div>
        </header>

        {!creating && (notice || busy) && <div className="deepread-notice" role="status">
          {busy && <LoaderCircle className="spin" size={16} />}
          <span>{busy || notice}</span>
          {!busy && <button type="button" className="ghost icon-only" aria-label="关闭提示" onClick={() => setNotice("")}><X size={15} /></button>}
        </div>}

        {!ready && (
          <div className="info-card research-disabled-banner research-layout-full">
            <BookOpenCheck size={18} />
            <div>
              <strong>论文精读未就绪</strong>
              <p>请打开「设置 → 文献调研」，启用调研 LLM 并保存 API Key。</p>
            </div>
          </div>
        )}

        {creating && <Modal title="新建精读" wide onClose={() => setCreating(false)}>
          <DeepReadNewCard
            papers={data?.papers ?? []}
            folders={data?.folders ?? []}
            readPaperIds={readPaperIds}
            seed={seed}
            busy={!!busy}
            ready={ready}
            onCreateFromLibrary={createFromLibrary}
            onCreateFromFiles={createFromFiles}
          />
          {busy && <p className="deepread-create-progress" role="status"><LoaderCircle className="spin" size={15} />{busy}</p>}
          {!busy && notice && <p className="deepread-create-progress" role="alert">{notice}</p>}
        </Modal>}
      <div className="research-layout deepread-layout">
        <aside className="research-sidebar">
          <section className="research-history" aria-labelledby="deepread-history-heading">
            <div className="deepread-history-head"><h3 id="deepread-history-heading">精读任务</h3><span>{filtering ? `${visibleTasks.length}/${tasks.length}` : tasks.length} 篇</span></div>
            <div className="deepread-task-filter">
              <input aria-label="搜索精读" placeholder="搜索标题" value={taskQuery} onChange={event => setTaskQuery(event.target.value)} />
              <FilterMenu value={taskFacet} groups={taskFilterGroups} onChange={setTaskFacet} />
            </div>
            <ul className="research-session-list">
              {visibleTasks.map(task => (
                <li key={task.id}>
                  <button type="button" aria-current={selectedId === task.id ? "true" : undefined} title={task.title} className={`research-session-item${selectedId === task.id ? " active" : ""}${task.status === "completed" ? " has-read-mark" : ""}`} onClick={() => { setSelectedId(task.id); setTab("report"); setMoreOpen(false); setCopied(false); }}>
                    <span className="research-session-item-top">
                      <strong>{task.title}</strong>
                      <span className={`research-session-status ${STATUS_CLASS[task.status]}`}>{STATUS_LABEL[task.status]}</span>
                    </span>
                    <small>
                      {task.sourceKind === "external" ? "外部 PDF" : "论文库"} · {formatTime(task.updatedAt)}
                      {task.status === "running" && task.stage ? ` · ${stageLabel(task.stage)}` : ""}
                    </small>
                  </button>
                  {task.status === "completed" && (
                    <button type="button" className={`deepread-read-mark${task.read ? " is-read" : ""}`} aria-pressed={task.read} aria-label={`${task.read ? "标为未读" : "标为已读"}：${task.title}`} onClick={() => void setRead(task, !task.read)}>
                      {task.read ? "已读" : "未读"}
                    </button>
                  )}
                  <button type="button" className="ghost icon-only research-session-delete" disabled={isActive(task) || answering || deleting} title="删除精读任务" aria-label={`删除精读：${task.title}`} onClick={() => { setNotice(""); setDeletePrompt({ task, confirmed: false }); }}>
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
              {!tasks.length && <li className="research-session-empty">还没有精读任务<br />点击「新建精读」选择论文。</li>}
              {!!tasks.length && !visibleTasks.length && <li className="research-session-empty">没有符合筛选的精读</li>}
            </ul>
          </section>
        </aside>

        <section className={`research-main deepread-main${reading && tab === "report" ? " is-reading" : ""}`}>
          {selected ? (
            <>
              <header className="research-detail-header">
                <div>
                  <div className="deepread-document-meta"><span className={`research-session-status ${STATUS_CLASS[selected.status]}`}>{STATUS_LABEL[selected.status]}</span>{selected.status === "completed" && <button type="button" className={`deepread-read-mark${selected.read ? " is-read" : ""}`} aria-pressed={selected.read} aria-label={`${selected.read ? "标为未读" : "标为已读"}：${selected.title}`} onClick={() => void setRead(selected, !selected.read)}>{selected.read ? "已读" : "未读"}</button>}<span>{selected.sourceKind === "external" ? "本地 PDF" : "来自论文库"}</span><span>{formatTime(selected.updatedAt)}</span></div>
                  <h2>{selected.title}</h2>
                  <p title={selected.sourceName}>{selected.model || selected.sourceName}</p>
                </div>
                <div className="research-detail-actions">
                  {isActive(selected) ? (
                    <button type="button" className="secondary" onClick={() => void cancel()}><Square size={16} />停止</button>
                  ) : (
                    <>
                      {!hasReport && (
                        <button type="button" className="primary" disabled={!ready} onClick={() => void run(false)}>
                          <Play size={16} />{stagesDone.length ? "继续生成" : "开始生成"}
                        </button>
                      )}
                    </>
                  )}
                  {hasReport && (
                    <button type="button" className="secondary" onClick={() => void copyReport()}>
                      {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "已复制" : "复制全文"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    disabled={!linkedPaper}
                    title={linkedPaper ? "左侧报告、右侧原文，点击证据跳到原文段落" : "外部 PDF 需先「加入论文库」"}
                    onClick={() => setCompareId(selected.id)}
                  >
                    <Columns2 size={16} />对照阅读
                  </button>
                  {selected.sourceKind === "external" && (
                    <button type="button" className="secondary" disabled={!!busy} onClick={() => void addToLibrary()}><Library size={16} />加入论文库</button>
                  )}
                  <button type="button" className="secondary deepread-delete-action" disabled={isActive(selected) || answering || deleting} onClick={() => { setNotice(""); setDeletePrompt({ task: selected, confirmed: false }); }}><Trash2 size={16} />删除任务</button>
                  <div className="deepread-more" ref={moreRef}>
                    <button type="button" className="secondary" aria-label="更多操作" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen(value => !value)}><MoreHorizontal size={16} /></button>
                    {moreOpen && <div className="deepread-action-menu" role="menu" aria-label="报告操作" onBlur={event => { if (!moreRef.current?.contains(event.relatedTarget as Node)) setMoreOpen(false); }} onKeyDown={event => {
                      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
                      const index = items.indexOf(document.activeElement as HTMLButtonElement);
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus(); }
                    }}>
                      {linkedPaper && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onOpenPaper(linkedPaper); }}><BookOpenText size={15} />打开原文</button>}
                      {linkedPaper && onIdeate && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onIdeate(linkedPaper); }}><Lightbulb size={15} />据此构思</button>}
                      <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); void backend.deepreadOpenWorkspace(selected.id).catch(showError); }}><FolderOpen size={15} />打开文件夹</button>
                      {stagesDone.length > 0 && !isActive(selected) && <button type="button" role="menuitem" disabled={!ready} onClick={() => { setMoreOpen(false); void run(true); }}><RotateCcw size={15} />重新生成报告</button>}
                    </div>}
                  </div>
                </div>
              </header>
              {selected.error && <p className="inline-notice">{selected.error}</p>}
              {isActive(selected) && (
                <div className="research-progress-banner">
                  <LoaderCircle className="spin" size={16} />
                  <div>
                    <strong>{selected.status === "queued" ? "排队中" : `生成中 · ${stageLabel(selected.stage)}`}</strong>
                    <p>{selected.status === "queued" ? "精读任务逐篇执行，前一篇完成后自动开始。" : "每个阶段完成后保存；点击「停止」在当前阶段结束后生效。"}</p>
                  </div>
                </div>
              )}
              <div className="research-detail-tabs research-segmented-tabs" role="tablist" aria-label="精读详情">
                <button type="button" role="tab" aria-controls="deepread-detail-panel" aria-selected={tab === "report"} className={tab === "report" ? "active" : ""} onClick={() => setTab("report")}><BookOpenText size={15} />精读报告</button>
                <button type="button" role="tab" aria-controls="deepread-detail-panel" aria-selected={tab === "chat"} className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")}>
                  <MessageSquare size={15} />继续追问
                  {detail?.task.id === selected.id && !!detail.messages.length && <span className="research-tab-badge">{Math.ceil(detail.messages.length / 2)}</span>}
                </button>
              </div>
              <div className="deepread-detail-panel" id="deepread-detail-panel" role="tabpanel" aria-label={tab === "report" ? "精读报告" : "继续追问"} aria-busy={loadingDetail}>
              {loadingDetail && detail?.task.id !== selected.id && <div className="deepread-loading" role="status"><LoaderCircle className="spin" size={22} /><span>正在加载精读内容…</span></div>}
              {!loadingDetail && !detail && <div className="deepread-loading"><p>精读内容加载失败，请点击刷新重试。</p></div>}
              {detail?.task.id === selected.id && tab === "report" && <DeepReadReportTab detail={detail} onReadingChange={onReadingChange} onSave={report => saveReport(selected.id, report)} />}
              {detail?.task.id === selected.id && tab === "chat" && (
                <DeepReadChatTab
                  key={selected.id}
                  messages={detail.messages}
                  canAsk={hasReport && ready}
                  answering={answering}
                  onAsk={ask}
                  onDeleteTurn={index => void deleteTurn(index)}
                />
              )}
              </div>
            </>
          ) : (
            <div className="deepread-welcome">
              <h2>暂无精读报告</h2>
              <p>从论文库或本地 PDF 选择论文。</p>
              <button type="button" className="primary" onClick={() => setCreating(true)}><Plus size={16} />选择论文开始</button>
            </div>
          )}
        </section>
      </div>
      {deletePrompt && <Modal title={deletePrompt.confirmed ? "确认永久删除" : "删除精读任务"} onClose={() => { if (!deleting) setDeletePrompt(undefined); }}>
        <div className="paper-editor deepread-delete-confirm">
          <strong>{deletePrompt.task.title}</strong>
          <p>{deletePrompt.confirmed ? "删除后无法恢复。请再次确认删除以下内容。" : "此操作会删除该精读任务及其本地内容："}</p>
          <ul><li>任务记录与全部追问</li><li>精读报告、生成阶段记录和图表</li><li>此任务工作区内的文件与 PDF 副本</li></ul>
          <p className="deepread-delete-path">{deletePrompt.task.workspacePath}</p>
          <p>论文库中的论文记录与原始 PDF 保留。</p>
          {notice && <p role="alert">{notice}</p>}
          <footer>
            <button type="button" className="secondary" disabled={deleting} onClick={() => setDeletePrompt(undefined)}>取消</button>
            <button type="button" className="primary" disabled={deleting} onClick={() => {
              if (deletePrompt.confirmed) void remove(deletePrompt.task.id);
              else { setNotice(""); setDeletePrompt({ ...deletePrompt, confirmed: true }); }
            }}>{deleting ? "删除中…" : deletePrompt.confirmed ? "永久删除" : "继续删除"}</button>
          </footer>
        </div>
      </Modal>}
    </main>
  );
}
