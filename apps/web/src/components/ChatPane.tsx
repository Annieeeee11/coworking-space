"use client";

import clsx from "clsx";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AtSign, DoorOpen, Hash, SendHorizontal, SmilePlus, Trash2, X } from "lucide-react";
import { closeTab, react, reactChannel, sendChat, switchTab, useOffice } from "@/lib/store";
import { mentionQuery, mentions, pieces, REACTIONS } from "@/lib/chat";
import type { ChatMessage, Person, Reactions } from "@/lib/types";
import { Avatar, Badge, Button } from "./ui";
import { FELT, FeltLayer } from "./felt";
import { Felt, feltOf, TabChip, usePalette, type Palette } from "./Crayon";
import { PlushButton } from "./plush/plush-button";

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayOf = (ts: number) => new Date(ts).toDateString();
/** "Today", "Yesterday", or the date. */
function dayLabel(ts: number) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function ChatPane() {
  const tabs = useOffice((s) => s.tabs);
  const active = useOffice((s) => s.activeTab);
  const tab = tabs.find((t) => t.key === active) ?? tabs[0];
  const palette = usePalette("chat");

  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1.5 overflow-x-auto px-4 pt-3 pb-2">
        {tabs.map((t) => {
          const on = t.key === tab.key;
          const inner = (
            <>
              {t.key === "office" ? <Hash size={14} strokeWidth={2.5} /> : t.key === "room" ? <DoorOpen size={14} /> : <span className="size-1.5 rounded-full bg-ok" />}
              <span className="max-w-[110px] truncate">{t.label}</span>
              {t.unread > 0 && !on && <Badge n={t.unread} />}
              {t.key.startsWith("dm:") && (
                <X
                  size={13}
                  aria-label={`Close ${t.label}`}
                  className="opacity-60 hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(t.key);
                  }}
                />
              )}
            </>
          );
          return (
            <button key={t.key} onClick={() => switchTab(t.key)} aria-pressed={on} className="group shrink-0 rounded-xl text-[13px] font-bold transition">
              <TabChip on={on} palette={palette} seed={t.key}>
                {inner}
              </TabChip>
            </button>
          );
        })}
      </div>
      <Log log={tab.log} kind={tab.key} label={tab.label} palette={palette} />
      <Composer tabKey={tab.key} label={tab.label} palette={palette} />
    </div>
  );
}

function Log({ log, kind, label, palette }: { log: ChatMessage[]; kind: string; label: string; palette: Palette | null }) {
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
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-3">
      {log.map((m, i) => {
        const prev = log[i - 1];
        const newDay = !prev || dayOf(prev.ts) !== dayOf(m.ts);
        const divider = newDay && <DayDivider key={`day-${m.id}-${i}`} ts={m.ts} palette={palette} />;
        if (m.channel === "sys")
          return [
            divider,
            <div key={m.id} className="my-2 rounded-lg bg-danger/10 px-3 py-1.5 text-center text-[12px] text-danger">
              {m.text}
            </div>,
          ];
        const grouped = !newDay && prev && prev.channel !== "sys" && prev.from === m.from && m.ts - prev.ts < 3 * 60 * 1000;
        const mine = m.from === meId;
        const forMe = !mine && mentions(m.text, myName);
        return [
          divider,
          <div key={m.id + i} className={clsx("group relative flex gap-2.5", mine && "flex-row-reverse", grouped ? "mt-1" : "mt-3")}>
            {!mine && <div className="w-8 shrink-0">{!grouped && <Avatar src={avatarFor(m)} size={32} />}</div>}
            <div className={clsx("flex max-w-[84%] min-w-0 flex-col", mine ? "items-end" : "items-start")}>
              {!grouped && (
                <div className={clsx("mb-1 flex items-baseline gap-2 px-1", mine && "flex-row-reverse")}>
                  <span className="text-[13px] font-bold text-fg">{mine ? "You" : m.name}</span>
                  <span className="text-[11px] text-faint">{time(m.ts)}</span>
                </div>
              )}
              <p
                className={clsx(
                  "selectable rounded-2xl px-3 py-2 text-[13.5px] leading-[1.45] break-words whitespace-pre-wrap",
                  mine ? "text-white" : "bg-raised text-fg",
                  !grouped && (mine ? "rounded-tr-md" : "rounded-tl-md"),
                  !mine && !palette && "border border-line",
                  forMe && "ring-2 ring-amber/70",
                )}
                style={mine ? { background: palette ? palette.deep[1] : "var(--color-accent)" } : undefined}
              >
                <RichText text={m.text} names={names} myName={myName} onColour={mine} />
              </p>
              {canReact && <ReactionChips reactions={m.reactions} myName={myName} onToggle={(e) => react(kind, m.id, e)} />}
            </div>
            {(canReact || canDelete) && (
              <div className={clsx("absolute top-0 flex gap-1 transition", mine ? "left-0" : "right-0", picker === m.id ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100")}>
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
                className={mine ? "left-0" : "right-0"}
                onPick={(e) => { react(kind, m.id, e); setPicker(null); }}
                onClose={() => setPicker(null)}
              />
            )}
          </div>,
        ];
      })}
    </div>
  );
}

// "Today" between days: scribbled in the pane's colour, or a plain pill
function DayDivider({ ts, palette }: { ts: number; palette: Palette | null }) {
  const label = dayLabel(ts);
  return (
    <div role="separator" aria-label={label} className="mt-4 mb-1 flex justify-center first:mt-2">
      {palette ? (
        <Felt colour={feltOf(palette)} className="flex h-6 items-center rounded-full px-3.5 text-[12px] font-bold">
          {label}
        </Felt>
      ) : (
        <span className="rounded-full bg-raised px-3 py-0.5 text-[11.5px] font-semibold text-dim">{label}</span>
      )}
    </div>
  );
}

// message text with clickable links and highlighted @mentions; never raw HTML
// onColour: inside a coloured bubble (your own messages), so links and mentions go white
function RichText({ text, names, myName, onColour }: { text: string; names: string[]; myName: string; onColour?: boolean }) {
  return (
    <>
      {pieces(text, names).map((p, i) =>
        p.kind === "link" ? (
          <a key={i} href={p.text} target="_blank" rel="noopener noreferrer nofollow" className={clsx("underline underline-offset-2", onColour ? "text-white decoration-white/50 hover:decoration-white" : "text-accent decoration-accent/40 hover:decoration-accent")}>
            {p.text}
          </a>
        ) : p.kind === "mention" ? (
          <span key={i} className={clsx("rounded px-0.5 font-semibold", onColour ? "bg-white/20 text-white" : p.text.slice(1).toLowerCase() === myName.toLowerCase() ? "bg-amber/30 text-fg" : "bg-accent/12 text-accent")}>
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

function EmojiPicker({ onPick, onClose, className }: { onPick: (emoji: string) => void; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const t = setTimeout(() => window.addEventListener("mousedown", down));
    window.addEventListener("keydown", key);
    return () => { clearTimeout(t); window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key); };
  }, [onClose]);
  return (
    <div ref={ref} className={clsx(FELT, "absolute top-8 z-20 flex animate-pop gap-0.5 rounded-xl p-1", className)}>
      <FeltLayer />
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
    <div role="listbox" className={clsx(FELT, "absolute inset-x-3 bottom-full mb-1.5 rounded-2xl p-1.5")}>
      <FeltLayer />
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

function Composer({ tabKey, label, palette }: { tabKey: string; label: string; palette: Palette | null }) {
  const myRoom = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name ?? "" : ""));
  // in a room, the office tab still reaches everyone: the placeholder says so
  const placeholder = tabKey === "office" ? (myRoom ? `Message the whole office, not just ${myRoom}` : "Message the whole office") : `Message ${label}`;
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

  // the @ button: start a mention at the caret, which opens the people list
  const startMention = () => {
    const el = ref.current;
    if (!el) return;
    const pos = el.selectionStart ?? text.length;
    const before = text.slice(0, pos);
    const space = before && !/\s$/.test(before) ? " " : "";
    const at = pos + space.length + 1;
    setText(before + space + "@" + text.slice(pos));
    setCaret(at);
    setSel(0);
    setMentionOff(false);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at, at);
    });
  };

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
      className="relative border-t border-line px-4 pt-3 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {err && <div className="mb-2 text-[12px] text-danger">{err}</div>}
      {matches.length > 0 && <MentionList list={matches} sel={Math.min(sel, matches.length - 1)} onPick={pick} />}
      {!me ? (
        <Button tint={palette ? feltOf(palette) : undefined} className="h-11 w-full text-[13.5px]" onClick={() => useOffice.setState({ joinOpen: true })}>
          Join the office to chat
        </Button>
      ) : (
        <div className="flex items-end gap-1 rounded-2xl border border-line bg-base p-1.5 pl-3.5 focus-within:border-accent/60">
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
            aria-describedby="composer-audience"
            className="max-h-[120px] min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[13.5px] leading-5 text-fg outline-none placeholder:text-faint"
          />
          <button
            type="button"
            onClick={startMention}
            aria-label="Mention someone"
            title="Mention someone (or type @). Enter sends, Shift+Enter starts a new line."
            className="grid size-9 shrink-0 place-items-center rounded-xl text-faint transition hover:bg-hover hover:text-fg"
          >
            <AtSign size={17} />
          </button>
          <SendButton disabled={!text.trim() || !connected} palette={palette} />
        </div>
      )}
      <span id="composer-audience" className="sr-only">
        {audience}
      </span>
    </form>
  );
}

// a felt send button in the pane's colour (violet with the art off)
function SendButton({ disabled, palette }: { disabled: boolean; palette: Palette | null }) {
  return (
    <PlushButton
      type="submit"
      aria-label="Send"
      disabled={disabled}
      size="sm"
      shape="rounded"
      className="size-9 px-0 text-white"
      style={{ "--plush-button-color": palette ? feltOf(palette) : "var(--color-accent)", "--plush-button-ink": "#fff" } as CSSProperties}
    >
      <SendHorizontal size={16} />
    </PlushButton>
  );
}
