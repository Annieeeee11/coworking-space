"use client";

import clsx from "clsx";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DoorOpen, Hash, SendHorizontal, SmilePlus, Trash2, X } from "lucide-react";
import { closeTab, react, reactChannel, sendChat, switchTab, useOffice } from "@/lib/store";
import { mentionQuery, mentions, pieces, REACTIONS } from "@/lib/chat";
import type { ChatMessage, Person, Reactions } from "@/lib/types";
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
  const myName = useOffice((s) => s.me?.name ?? "");
  const names = useMemo(() => [myName, ...people.map((p) => p.name)], [myName, people]);
  const canReact = reactChannel(kind) !== null && !!meId;
  const game = useOffice((s) => s.game);
  const canDelete = useOffice((s) => s.admin) && reactChannel(kind) !== null; // admins remove office and room messages
  const [picker, setPicker] = useState<string | null>(null); // message id with the emoji picker open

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
        const forMe = !mine && mentions(m.text, myName);
        return (
          <div
            key={m.id + i}
            className={clsx(
              "group relative flex gap-2.5 rounded-lg px-1.5 hover:bg-hover/60",
              grouped ? "py-0.5" : "mt-2 pt-1.5 pb-0.5",
              forMe && "bg-amber/10 shadow-[inset_2px_0_0] shadow-amber",
            )}
          >
            <div className="w-8 shrink-0">{!grouped && <Avatar src={avatarFor(m)} size={32} />}</div>
            <div className="min-w-0 flex-1">
              {!grouped && (
                <div className="flex items-baseline gap-2">
                  <span className={clsx("text-[13px] font-bold", mine ? "text-accent" : "text-fg")}>{mine ? "You" : m.name}</span>
                  <span className="text-[11px] text-faint">{time(m.ts)}</span>
                </div>
              )}
              <p className="text-[13.5px] leading-[1.45] break-words whitespace-pre-wrap text-fg/90">
                <RichText text={m.text} names={names} myName={myName} />
              </p>
              {canReact && <ReactionChips reactions={m.reactions} myName={myName} onToggle={(e) => react(kind, m.id, e)} />}
            </div>
            {(canReact || canDelete) && (
              <div className={clsx("absolute top-0.5 right-1 flex gap-1 transition", picker === m.id ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100")}>
                {canDelete && (
                  <button
                    onClick={() => game?.mod("delete", { channel: reactChannel(kind) ?? "office", id: m.id })}
                    title="Remove this message for everyone (admin)"
                    aria-label="Remove this message"
                    className="grid size-7 place-items-center rounded-lg border border-line bg-panel text-dim shadow-sm transition hover:text-danger"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                {canReact && (
                  <button
                    onClick={() => setPicker((x) => (x === m.id ? null : m.id))}
                    title="Add a reaction"
                    aria-label="Add a reaction"
                    className="grid size-7 place-items-center rounded-lg border border-line bg-panel text-dim shadow-sm transition hover:text-fg"
                  >
                    <SmilePlus size={14} />
                  </button>
                )}
              </div>
            )}
            {picker === m.id && (
              <EmojiPicker
                onPick={(e) => { react(kind, m.id, e); setPicker(null); }}
                onClose={() => setPicker(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// message text with clickable links and highlighted @mentions; never raw HTML
function RichText({ text, names, myName }: { text: string; names: string[]; myName: string }) {
  return (
    <>
      {pieces(text, names).map((p, i) =>
        p.kind === "link" ? (
          <a key={i} href={p.text} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
            {p.text}
          </a>
        ) : p.kind === "mention" ? (
          <span key={i} className={clsx("rounded px-0.5 font-semibold", p.text.slice(1).toLowerCase() === myName.toLowerCase() ? "bg-amber/30 text-fg" : "bg-accent/12 text-accent")}>
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function ReactionChips({ reactions, myName, onToggle }: { reactions?: Reactions | null; myName: string; onToggle: (emoji: string) => void }) {
  const list = Object.entries(reactions ?? {}).filter(([, who]) => who.length);
  if (!list.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {list.map(([emoji, who]) => {
        const mine = who.includes(myName);
        return (
          <button
            key={emoji}
            onClick={() => onToggle(emoji)}
            title={who.join(", ")}
            aria-pressed={mine}
            className={clsx(
              "flex h-6 items-center gap-1 rounded-full border px-2 text-[12px] font-semibold transition",
              mine ? "border-accent/50 bg-accent/12 text-accent" : "border-line bg-raised text-dim hover:text-fg",
            )}
          >
            <span className="text-[13px] leading-none">{emoji}</span>
            {who.length}
          </button>
        );
      })}
    </div>
  );
}

function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const t = setTimeout(() => window.addEventListener("mousedown", down));
    window.addEventListener("keydown", key);
    return () => { clearTimeout(t); window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key); };
  }, [onClose]);
  return (
    <div ref={ref} className="absolute top-8 right-1 z-20 flex animate-pop gap-0.5 rounded-xl border border-line bg-panel p-1 shadow-float">
      {REACTIONS.map((e) => (
        <button key={e} onClick={() => onPick(e)} className="grid size-8 place-items-center rounded-lg text-[17px] transition hover:-translate-y-0.5 hover:bg-hover">
          {e}
        </button>
      ))}
    </div>
  );
}

// the people list that pops up while typing "@na…"
function MentionList({ list, sel, onPick }: { list: Person[]; sel: number; onPick: (p: Person) => void }) {
  return (
    <div role="listbox" className="absolute inset-x-3 bottom-full mb-1 overflow-hidden rounded-xl border border-line bg-panel p-1 shadow-float">
      {list.map((p, i) => (
        <button
          key={p.id}
          role="option"
          aria-selected={i === sel}
          type="button"
          onMouseDown={(e) => { e.preventDefault(); onPick(p); }}
          className={clsx("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]", i === sel ? "bg-hover" : "hover:bg-hover")}
        >
          <Avatar src={p.avatar} size={22} status={p.status} />
          <span className="truncate font-semibold">{p.name}</span>
        </button>
      ))}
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
  const people = useOffice((s) => s.people);
  const ref = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [sel, setSel] = useState(0);
  const [mentionOff, setMentionOff] = useState(false); // closed with Escape until the text changes
  const q = mentionOff ? null : mentionQuery(text, caret);
  const matches = q
    ? people.filter((p) => p.id !== me?.id && p.name.toLowerCase().startsWith(q.query.toLowerCase())).slice(0, 5)
    : [];

  const pick = (p: Person) => {
    if (!q) return;
    const next = text.slice(0, q.start) + "@" + p.name + " " + text.slice(caret);
    const at = q.start + p.name.length + 2;
    setText(next);
    setCaret(at);
    requestAnimationFrame(() => ref.current?.setSelectionRange(at, at));
  };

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
      className="relative border-t border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {err && <div className="mb-2 text-[12px] text-danger">{err}</div>}
      {matches.length > 0 && <MentionList list={matches} sel={Math.min(sel, matches.length - 1)} onPick={pick} />}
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
            onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setSel(0); setMentionOff(false); }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={(e) => {
              if (matches.length && !e.nativeEvent.isComposing) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setSel((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  pick(matches[Math.min(sel, matches.length - 1)]);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setMentionOff(true);
                  return;
                }
              }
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
          <span className="shrink-0 text-faint">@ to mention · Enter to send</span>
        </div>
      )}
    </form>
  );
}
