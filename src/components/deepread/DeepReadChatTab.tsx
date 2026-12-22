import { useEffect, useRef, useState } from "react";
import { LoaderCircle, SendHorizontal, Trash2 } from "lucide-react";
import type { PaperExplainMessage } from "../../types";
import { DeepReadMarkdown } from "./DeepReadMarkdown";

type Props = {
  messages: PaperExplainMessage[];
  canAsk: boolean;
  answering: boolean;
  onAsk(question: string): Promise<boolean>;
  onDeleteTurn(messageIndex: number): void;
};

export function DeepReadChatTab({ messages, canAsk, answering, onAsk, onDeleteTurn }: Props) {
  const [draft, setDraft] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const tail = messages.at(-1)?.content.length ?? 0;
  useEffect(() => {
    const flow = bottomRef.current?.parentElement;
    if (flow) flow.scrollTop = flow.scrollHeight;
  }, [messages.length, answering, tail]);

  const send = async () => {
    const question = draft.trim();
    if (!question || !canAsk || answering) return;
    if (await onAsk(question)) setDraft("");
  };

  return (
    <div className="deepread-chat">
      <div className="deepread-chat-flow">
        {!messages.length && !answering && (
          <div className="deepread-chat-empty"><h3>暂无问答</h3><p className="deepread-chat-hint">{canAsk ? "输入有关这篇论文的问题，回答将引用原文。" : "生成报告后可提问。"}</p></div>
        )}
        {messages.map((message, index) => (
          <article className={`deepread-bubble ${message.role === "user" ? "is-user" : "is-assistant"}`} key={`${message.createdAt}-${index}`}>
            {message.role === "assistant" ? <DeepReadMarkdown text={message.content} /> : message.content}
            {message.role === "assistant" && (
              <div className="deepread-turn-actions">
                {!!message.skills?.length && <span className="deepread-turn-skills">使用 skill：{message.skills.join("、")}</span>}
                <button type="button" className="ghost" disabled={answering} title="删除本轮问答" onClick={() => onDeleteTurn(index)}>
                  <Trash2 size={12} />
                  删除本轮
                </button>
              </div>
            )}
          </article>
        ))}
        {answering && <article className="deepread-bubble is-assistant deepread-answering" role="status"><LoaderCircle className="spin" size={15} />正在回答…</article>}
        <div ref={bottomRef} />
      </div>
      <div className="deepread-composer">
        <textarea
          className="research-input"
          rows={3}
          aria-label="精读追问"
          value={draft}
          placeholder="输入问题…"
          disabled={!canAsk || answering}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="deepread-composer-bar">
          <span>Enter 发送 · Shift+Enter 换行</span>
          <button type="button" className="primary" disabled={!canAsk || answering || !draft.trim()} onClick={() => void send()}>
            <SendHorizontal size={15} />
            发送
          </button>
        </div>
      </div>
    </div>
  );
}
