import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { backend } from "../../services/backend";
import { EVIDENCE_SCHEME, linkEvidence } from "../../lib/deepReadEvidence";
import type { DeepReadFigure } from "../../types";

function DeepReadFigureImage({ taskId, src, alt, figure, pdfPath, onClick }: {
  taskId: string;
  src: string;
  alt: string;
  figure?: DeepReadFigure;
  pdfPath?: string;
  onClick?(): void;
}) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(false);
  const [sharp, setSharp] = useState<string>();
  const [sharpError, setSharpError] = useState("");
  const clickTimer = useRef<number>();
  useEffect(() => {
    let active = true;
    let current = "";
    setUrl(undefined);
    setError(undefined);
    void backend.readPdf(`deepread/${taskId}/${src}`).then(bytes => {
      current = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
      if (active) setUrl(current);
      else URL.revokeObjectURL(current);
    }).catch(error => { if (active) setError(error instanceof Error ? error.message : String(error)); });
    return () => {
      active = false;
      if (current) URL.revokeObjectURL(current);
      window.clearTimeout(clickTimer.current);
    };
  }, [taskId, src]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  useEffect(() => {
    if (!open || !figure || !pdfPath) return;
    let active = true;
    let current = "";
    setSharp(undefined);
    setSharpError("");
    void backend.readPdf(pdfPath).then(bytes => import("../../lib/figureCropRender").then(module => module.renderFigureCrop(bytes, figure))).then(blob => {
      current = URL.createObjectURL(blob);
      if (active) setSharp(current);
      else URL.revokeObjectURL(current);
    }).catch(error => { if (active) setSharpError(error instanceof Error ? error.message : String(error)); });
    return () => {
      active = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [open, figure, pdfPath]);
  if (error) return <span className="deepread-figure-error">插图读取失败：{src}（{error}）</span>;
  if (!url) return <span className="deepread-figure-loading">{alt}</span>;
  const enlarge = () => setOpen(true);
  const locate = () => {
    if (!onClick) return;
    window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(onClick, 250);
  };
  return <>
    <img
      className={`deepread-figure${onClick ? " clickable" : ""}`}
      src={url}
      alt={alt}
      title={onClick ? "单击定位原文，双击放大" : "双击放大"}
      onClick={locate}
      onDoubleClick={event => { event.preventDefault(); window.clearTimeout(clickTimer.current); enlarge(); }}
    />
    {open && createPortal(
      <div className="deepread-figure-lightbox" role="dialog" aria-label="放大插图" onClick={() => setOpen(false)}>
        {sharpError && <p role="status">高清图生成失败，显示预览图（{sharpError}）</p>}
        {(sharp || sharpError || !figure || !pdfPath) ? <img src={sharp || url} alt={alt} onClick={event => event.stopPropagation()} /> : <p>正在生成高清图…</p>}
      </div>,
      document.body,
    )}
  </>;
}

/**
 * 报告插图路径为工作区相对路径（`figures/…`），经资料库受管文件读取显示。
 * 传入 `onEvidence` / `onFigure` 时（对照阅读），证据锚点与插图可点击定位原文。
 */
export function DeepReadMarkdown({ text, taskId, figures, pdfPath, onEvidence, onFigure }: {
  text: string;
  taskId?: string;
  figures?: DeepReadFigure[];
  pdfPath?: string;
  onEvidence?(segment: string): void;
  onFigure?(src: string): void;
}) {
  const onFigureRef = useRef(onFigure);
  const onEvidenceRef = useRef(onEvidence);
  onFigureRef.current = onFigure;
  onEvidenceRef.current = onEvidence;
  const components = useMemo(() => {
    const next: Components = {};
    if (taskId) {
      next.img = ({ src, alt }) => {
        const path = String(src ?? "");
        const open = onFigureRef.current;
        return <DeepReadFigureImage taskId={taskId} src={path} alt={alt ?? ""} figure={figures?.find(item => item.image === path)} pdfPath={pdfPath} onClick={open ? () => open(path) : undefined} />;
      };
    }
    if (onEvidence) {
      next.a = ({ href, children, node: _node, ...rest }) => href?.startsWith(EVIDENCE_SCHEME)
        ? <a {...rest} href={href} className="deepread-evidence" onClick={event => {
          event.preventDefault();
          onEvidenceRef.current?.(decodeURIComponent(href.slice(EVIDENCE_SCHEME.length)));
        }}>{children}</a>
        : <a {...rest} href={href}>{children}</a>;
    }
    return next;
  }, [taskId, Boolean(onEvidence)]);
  return (
    <div className="markdown-body deepread-md">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={components}
        urlTransform={url => url.startsWith(EVIDENCE_SCHEME) ? url : defaultUrlTransform(url)}
      >
        {onEvidence ? linkEvidence(text) : text}
      </Markdown>
    </div>
  );
}
