"use client";

import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DoorOpen, Hash, SendHorizontal, X } from "lucide-react";
import { closeTab, sendChat, switchTab, useOffice } from "@/lib/store";
import type { ChatMessage } from "@/lib/types";
import { Avatar, Badge } from "./ui";

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function ChatPane() {
  const tabs = useOffice((s) => s.tabs);
  const active = useOffice((s) => s.activeTab);
  const tab = tabs.find((t) => t.key === active) ?? tabs[0];

  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 overflow-x-auto px-3 pt-3 pb-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => switchTab(t.key)}
            className={clsx(
              "group flex h-7 shrink-0 items-center gap-1.5 rounded-lg pr-2 pl-2.5 text-[12.5px] font-semibold transition",
              t.key === tab.key ? "bg-fg text-base" : "bg-raised text-dim hover:text-fg",
            )}
          >
            {t.key === "office" ? <Hash size={13} /> : t.key === "room" ? <DoorOpen size={13} /> : <span className="size-1.5 rounded-full bg-ok" />}
            <span className="max-w-[110px] truncate">{t.label}</span>
            {t.unread > 0 && t.key !== tab.key && <Badge n={t.unread} />}
            {t.key.startsWith("dm:") && (
              <X
                size={13}
                className="opacity-50 hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t.key);
                }}
              />
            )}
          </button>
        ))}
      </div>
      <Log log={tab.log} kind={tab.key} label={tab.label} />
      <Composer tabKey={tab.key} label={tab.label} />
    </div>
  );
}

function Log({ log, kind, label }: { log: ChatMessage[]; kind: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const meId = useOffice((s) => s.me?.id);
  const looks = useOffice((s) => s.looks);
  const people = useOffice((s) => s.people);
  const myAvatar = useOffice((s) => s.me?.avatar);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log.length, kind]);

  const avatarFor = (m: ChatMessage) =>
    m.from === meId ? myAvatar : people.find((p) => p.id === m.from)?.avatar ?? looks.find((l) => l.key === m.look)?.preview;

  if (log.length === 0)
    return (
      <div className="grid flex-1 place-items-center px-8 text-center">
        <div>
          <div className="mb-2 text-3xl">{kind === "office" ? "👋" : kind === "room" ? "🚪" : "💬"}</div>
          <div className="text-[14px] font-semibold">
            {kind === "office" ? "Office chat" : kind === "room" ? label : `You and ${label}`}
          </div>
          <p className="mt-1 text-[12.5px] text-dim">
            {kind === "office"
              ? "Everyone in the office sees this. Say hi!"
              : kind === "room"
                ? "Only people inside this room see these messages."
                : "Direct messages are private and aren't saved."}
          </p>
        </div>
      </div>
    );

  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
      {log.map((m, i) => {
        if (m.channel === "sys")
          return (
            <div key={m.id} className="my-2 rounded-lg bg-danger/10 px-3 py-1.5 text-center text-[12px] text-danger">
              {m.text}
            </div>
          );
        const prev = log[i - 1];
        const grouped = prev && prev.channel !== "sys" && prev.from === m.from && m.ts - prev.ts < 3 * 60 * 1000;
        const mine = m.from === meId;
        return (
          <div key={m.id + i} className={clsx("group flex gap-2.5 rounded-lg px-1.5 hover:bg-white/[0.03]", grouped ? "py-0.5" : "mt-2 pt-1.5 pb-0.5")}>
            <div className="w-8 shrink-0">{!grouped && <Avatar src={avatarFor(m)} size={32} />}</div>
            <div className="min-w-0 flex-1">
              {!grouped && (
                <div className="flex items-baseline gap-2">
                  <span className={clsx("text-[13px] font-bold", mine ? "text-accent" : "text-fg")}>{mine ? "You" : m.name}</span>
                  <span className="text-[11px] text-faint">{time(m.ts)}</span>
                </div>
              )}
              <p className="text-[13.5px] leading-[1.45] break-words whitespace-pre-wrap text-fg/90">{m.text}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Composer({ tabKey, label }: { tabKey: string; label: string }) {
  const myRoom = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name ?? "" : ""));
  const placeholder = tabKey === "office" ? "Message the whole office" : `Message ${label}`;
  // say exactly who will see this message
  const audience =
    tabKey === "office"
      ? myRoom
        ? `Everyone in the office sees this, not just ${myRoom}`
        : "Everyone in the office sees this"
      : tabKey === "room"
        ? `Only people in ${label} see this`
        : `Only ${label} sees this`;
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const me = useOffice((s) => s.me);
  const connected = useOffice((s) => s.connected);
  const focusTick = useOffice((s) => s.composerFocus);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (focusTick) ref.current?.focus({ preventScroll: true });
  }, [focusTick]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  }, [text]);

  const submit = () => {
    if (!me) {
      useOffice.setState({ joinOpen: true });
      return;
    }
    const t = text.trim();
    if (!t) return;
    const e = sendChat(t);
    setErr(e);
    if (!e) setText("");
  };

  return (
    <form
      className="border-t border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {err && <div className="mb-2 text-[12px] text-danger">{err}</div>}
      {!me ? (
        <button type="button" onClick={() => useOffice.setState({ joinOpen: true })} className="h-11 w-full rounded-xl bg-accent text-[13.5px] font-semibold text-white hover:bg-accent-strong">
          Join the office to chat
        </button>
      ) : (
        <div className="flex items-end gap-2 rounded-xl border border-line bg-base p-1.5 pl-3 focus-within:border-accent/60">
          <textarea
            ref={ref}
            rows={1}
            value={text}
            maxLength={400}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={connected ? placeholder : "Reconnecting…"}
            className="max-h-[120px] min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[13.5px] leading-5 text-fg outline-none placeholder:text-faint"
          />
          <button
            type="submit"
            aria-label="Send"
            disabled={!text.trim() || !connected}
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-white transition hover:bg-accent-strong disabled:bg-raised disabled:text-faint"
          >
            <SendHorizontal size={15} />
          </button>
        </div>
      )}
      {me && (
        <div className="mt-1.5 flex justify-between gap-2 px-1 text-[11px]">
          <span className={clsx("truncate", tabKey === "office" && myRoom ? "text-amber" : "text-faint")}>{audience}</span>
          <span className="shrink-0 text-faint">Enter to send</span>
        </div>
      )}
    </form>
  );
}
