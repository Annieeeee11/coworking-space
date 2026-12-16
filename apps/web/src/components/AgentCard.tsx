"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Lock, SendHorizontal, X } from "lucide-react";
import { useOffice } from "@/lib/store";
import { Pill, agentState } from "./ui";

function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 90 ? "just now" : s < 5400 ? Math.round(s / 60) + "m ago" : s < 129600 ? Math.round(s / 3600) + "h ago" : Math.round(s / 86400) + "d ago";
}

export function AgentCard() {
  const id = useOffice((s) => s.selectedId);
  // keyed by selection so the draft message resets when you pick another agent
  return id ? <Card key={id} id={id} /> : null;
}

function Card({ id }: { id: string }) {
  const agent = useOffice((s) => s.agents.find((a) => a.id === id));
  const visitor = useOffice((s) => s.visitors.find((v) => v.id === id));
  const game = useOffice((s) => s.game);
  const me = useOffice((s) => s.me);
  const prompt = useOffice((s) => s.prompt);
  const focusTick = useOffice((s) => s.cardFocus);
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const canMessage = !!agent?.canMessage;

  useEffect(() => {
    if (canMessage && window.innerWidth >= 900) input.current?.focus({ preventScroll: true });
  }, [canMessage]);
  useEffect(() => {
    if (focusTick) input.current?.focus({ preventScroll: true });
  }, [focusTick]);

  if (!agent && !visitor) return null;
  const close = () => game?.select(null);

  const shell = "absolute right-3 bottom-24 z-20 w-[min(360px,calc(100%-24px))] animate-pop rounded-2xl border border-line bg-panel/95 shadow-2xl backdrop-blur min-[900px]:top-16 min-[900px]:bottom-auto";

  if (visitor)
    return (
      <div className={shell}>
        <div className="flex items-start gap-3 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {visitor.avatar && <img src={visitor.avatar} alt="" className="size-12 rounded-xl" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-[15px] font-bold">{visitor.login}</span>
              <Pill color="#58a6ff">{visitor.bot ? "bot" : "contributor"}</Pill>
            </div>
            <div className="mt-0.5 text-[12.5px] text-dim">
              {visitor.action} · {ago(visitor.at)}
            </div>
            {visitor.title && <p className="mt-2 text-[13px] text-fg/90">{visitor.title}</p>}
            {visitor.url && (
              <a href={visitor.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent hover:underline">
                Open on GitHub <ExternalLink size={12} />
              </a>
            )}
          </div>
          <button onClick={close} aria-label="Close" className="rounded-lg p-1 text-dim hover:bg-hover hover:text-fg">
            <X size={16} />
          </button>
        </div>
      </div>
    );

  const a = agent!;
  const st = agentState(a.mode);
  const send = () => {
    if (game?.sendPrompt(text)) {
      setText("");
      input.current?.blur(); // hand the keyboard back to walking
    }
  };

  return (
    <div className={shell}>
      <div className="flex items-start gap-3 p-4 pb-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={a.pfp} alt="" className="pixel size-12 rounded-xl bg-raised" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[15px] font-bold">{a.name}</span>
            <Pill color={st.color}>{st.label}</Pill>
          </div>
          <div className="mt-0.5 truncate text-[12px] text-dim">
            {a.owner ? `${a.owner}'s ` : ""}
            {a.kind === "orchestrator" ? "orchestrator" : "agent"}
            {a.harness && <> · {a.harness}</>}
          </div>
        </div>
        <button onClick={close} aria-label="Close" className="rounded-lg p-1 text-dim hover:bg-hover hover:text-fg">
          <X size={16} />
        </button>
      </div>

      <div className="mx-4 rounded-xl bg-base p-3">
        <div className="text-[11px] font-bold tracking-wider text-faint uppercase">Working on</div>
        <p className="mt-1 line-clamp-3 text-[13px] text-fg/90">{a.task || a.title || "—"}</p>
        <div className="mt-2 flex items-center gap-2 text-[12px] text-dim">
          <span className="size-1.5 rounded-full" style={{ background: st.color }} />
          {a.word}
          {a.role !== "quiet" && <span className="text-faint">· last: {a.role}</span>}
        </div>
      </div>

      <div className="p-4 pt-3">
        {!me ? (
          <button onClick={() => useOffice.setState({ joinOpen: true })} className="h-10 w-full rounded-xl bg-accent text-[13px] font-semibold text-white hover:bg-accent-strong">
            Join the office to message {a.name}
          </button>
        ) : !a.canMessage ? (
          <div className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-[12.5px] text-dim">
            <Lock size={14} /> Only {a.owner || "its owner"} can message {a.name}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-end gap-2 rounded-xl border border-line bg-base p-1.5 pl-3 focus-within:border-accent/60"
          >
            <textarea
              ref={input}
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={`Tell ${a.name} what to do…`}
              className="max-h-32 min-w-0 flex-1 resize-none bg-transparent py-1 text-[13.5px] leading-5 outline-none placeholder:text-faint"
            />
            <button type="submit" aria-label="Send" disabled={!text.trim()} className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-white hover:bg-accent-strong disabled:bg-raised disabled:text-faint">
              <SendHorizontal size={15} />
            </button>
          </form>
        )}
        {prompt && <div className={clsx("mt-2 px-1 text-[12px]", prompt.err ? "text-danger" : "text-ok")}>{prompt.text}</div>}
        {me && a.canMessage && !prompt && <div className="mt-1.5 px-1 text-[11px] text-faint">You&apos;ll walk over and deliver it to {a.name}&apos;s session</div>}
      </div>
    </div>
  );
}
