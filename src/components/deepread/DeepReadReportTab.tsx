import { useEffect, useRef, type UIEvent } from "react";
import { AlertTriangle, BookOpen, Check, LoaderCircle } from "lucide-react";
import type { DeepReadDetail } from "../../types";
import { useLibrary } from "../../state/LibraryContext";
import { DeepReadMarkdown } from "./DeepReadMarkdown";
import { MarkdownLiveEditor } from "../MarkdownLiveEditor";

export const DEEP_READ_STAGES = [
  { key: "figures", label: "图表提取" },
  { key: "visuals", label: "看图预读" },
  { key: "visual_plan", label: "选图计划" },
  { key: "what", label: "What 做了什么", en: "What", zh: "做了什么" },
  { key: "why", label: "Why 为什么做", en: "Why", zh: "为什么做" },
  { key: "how", label: "How 如何实现", en: "How", zh: "如何实现" },
  { key: "experiment", label: "Experiment 如何证明", en: "Experiment", zh: "如何证明" },
  { key: "question", label: "Question 评价与疑问", en: "Question", zh: "评价与疑问" },
] as const;

/** 看图预读阶段的 stage 形如 `visuals:3/12`。 */
export function stageLabel(stage: string | null) {
  const [key, progress] = (stage ?? "").split(":");
  const label = DEEP_READ_STAGES.find(item => item.key === key)?.label ?? "";
  return progress ? `${label} ${progress}` : label;
}

export function DeepReadReportTab({ detail, onEvidence, onFigure, onReadingChange, onSave }: {
  detail: DeepReadDetail;
  onEvidence?(segment: string): void;
  onFigure?(src: string): void;
  onReadingChange?(reading: boolean): void;
  onSave?(report: string): Promise<void>;
}) {
  const { data } = useLibrary();
  const { task, report, stagesDone, figures } = detail;
  const paperPdf = data?.papers.find(item => item.id === task.paperId)?.pdfPath;
  const pdfPath = paperPdf || `deepread/${task.id}/source.pdf`;
  const active = task.status === "running" || task.status === "queued";
  const runningKey = task.stage?.split(":")[0];
  const reading = useRef(false);
  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const top = event.currentTarget.scrollTop;
    const next = reading.current ? top > 24 : top > 72;
    if (next !== reading.current) {
      reading.current = next;
      onReadingChange?.(next);
    }
  };
  useEffect(() => () => onReadingChange?.(false), [onReadingChange]);
  return (
    <div key={task.id} className="research-report-shell deepread-report" onScroll={onScroll}>
      <details className="deepread-progress" open={active || !report.trim()}>
      <summary>
        <span className="deepread-progress-title">{active ? <LoaderCircle className="spin" size={14} /> : task.status === "completed" ? <Check size={14} /> : <BookOpen size={14} />} {active ? stageLabel(task.stage) || "等待生成" : "报告生成进度"}</span>
        <span className="deepread-progress-meta"><span className="deepread-progress-count">{stagesDone.length} / {DEEP_READ_STAGES.length} 步骤</span></span>
      </summary>
      <ol className="deepread-stages" aria-label="生成进度">
        {DEEP_READ_STAGES.map((stage, index) => {
          const state = stagesDone.includes(stage.key) ? "done" : active && runningKey === stage.key ? "active" : "pending";
          return (
            <li key={stage.key} className={state} aria-current={state === "active" ? "step" : undefined}>
              <span className="deepread-stage-index">{state === "done" ? <Check size={13} strokeWidth={2.6} /> : state === "active" ? <LoaderCircle className="spin" size={12} /> : index + 1}</span>
              <span className="deepread-stage-copy">{state === "active" ? stageLabel(task.stage) : "en" in stage ? <><span className="deepread-stage-en">{stage.en}</span><span className="deepread-stage-zh">{stage.zh}</span></> : stage.label}</span>
            </li>
          );
        })}
      </ol>
      </details>
      {task.validation.length > 0 && (
        <div className="deepread-validation" role="status">
          <AlertTriangle size={16} />
          <div>
            <strong>报告校验发现 {task.validation.length} 个问题</strong>
            <ul>{task.validation.map(problem => <li key={problem}>{problem}</li>)}</ul>
          </div>
        </div>
      )}
      {report.trim() ? (
        <article className="research-report-document" aria-label={task.title} tabIndex={0}>
          <MarkdownLiveEditor
            text={report}
            editable={!active}
            onSave={onSave}
            render={source => <DeepReadMarkdown text={source} taskId={task.id} figures={figures} pdfPath={pdfPath} onEvidence={onEvidence} onFigure={onFigure} />}
          />
        </article>
      ) : (
        <div className="research-report-empty">
          <BookOpen size={28} />
          <h3>{active ? "正在生成报告" : "尚未生成报告"}</h3>
          <p>先提取图表并逐张看图预读，再形成选图计划，然后依次生成五节正文；已完成的步骤会保存，停止或失败后可「继续生成」。</p>
        </div>
      )}
    </div>
  );
}
