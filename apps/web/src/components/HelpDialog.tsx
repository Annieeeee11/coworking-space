"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import clsx from "clsx";
import { Search, X } from "lucide-react";
import { useOffice } from "@/lib/store";

type OS = "mac" | "win";
// "mod" is ⌘ on a Mac and Ctrl elsewhere; "…" is drawn as a gap, not a key
type Row = { label: string; keys: string[]; note?: string };

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Moving",
    rows: [
      { label: "Walk (or the arrow keys)", keys: ["W", "A", "S", "D"] },
      { label: "Walk to a spot, or pick an agent", keys: ["Click"] },
      { label: "Look around the map", keys: ["Scroll"] },
      { label: "Zoom the map", keys: ["+", "−"], note: "or pinch" },
      { label: "Find people, agents and places", keys: ["mod", "K"] },
    ],
  },
  {
    title: "Talking and meetings",
    rows: [
      { label: "Open chat", keys: ["T"] },
      { label: "Meeting view: everyone's video, big", keys: ["V"] },
      { label: "Raise or lower your hand", keys: ["H"] },
      { label: "React: wave, heart, party and more", keys: ["1", "…", "8"] },
    ],
  },
  {
    title: "Panels",
    rows: [
      { label: "People and rooms", keys: ["P"] },
      { label: "Agents", keys: ["G"] },
      { label: "Message the agent you picked", keys: ["Enter"] },
      { label: "Sound on or off", keys: ["M"] },
      { label: "Show these shortcuts", keys: ["?"] },
      { label: "Close the card, or leave a text box", keys: ["Esc"] },
    ],
  },
];

const TIPS: [string, string][] = [
  ["🎙️", "Turn on your mic or camera in the bar below. People near you, or in the same room, hear and see you. Voices get quieter as you walk away."],
  ["📢", "In Town hall, stand on the stage and everyone in the room hears you."],
  ["🖥️", "Share your screen from the bar below. People you can hear see it; press V for the big view, double-click to pin."],
  ["🚪", "Walk into a room to join its private chat and call. Leave it to go back to the office chat."],
  ["🪑", "You get your own desk on the team floor, with your name on it. Find → Your desk walks you back."],
  ["🤖", "Click any agent to see what it's doing. If it's yours, type in its card and you'll walk over to tell it."],
  ["👋", "In People, hover over someone to wave, send a direct message or walk to them."],
  ["🎯", "Set your status to Focus to block calls from people walking by and mute pop-ups. Meeting rooms still connect."],
  ["💬", "In chat, type @ to mention someone, and hover a message to react."],
  ["✋", "In a meeting, raise your hand (H): everyone sees the order hands went up. Rooms have a timer in the pill above the bar."],
  ["🧭", "Scrolled away on the map? Walk, click the floor, or press Find me (bottom right) to come back to yourself."],
  ["🤖", "Have AI agents on your computer? Agents (G) → Bring your AI agents gives you the one command that brings them in."],
  ["🚫", "Someone bothering you? Their ⋯ menu in People has Block: you stop seeing their messages and hearing them."],
];

// The three you'll want first, on the left
const ESSENTIALS: Row[] = [
  { label: "Find anything", keys: ["mod", "K"] },
  { label: "Raise your hand", keys: ["H"] },
  { label: "Zoom the map", keys: ["+", "−"], note: "or pinch" },
];

const noop = () => () => {};
const guessOS = (): OS => (/Mac|iPhone|iPad/i.test(navigator.userAgent) ? "mac" : "win");
const keyText = (k: string, os: OS) => (k === "mod" ? (os === "mac" ? "⌘" : "Ctrl") : k);

export function HelpDialog() {
  const open = useOffice((s) => s.helpOpen);
  // mounted fresh each time, so the search starts empty
  return open ? <Help /> : null;
}

function Help() {
  const guessed = useSyncExternalStore(noop, guessOS, () => "mac" as OS);
  const [picked, setPicked] = useState<OS | null>(null);
  const os = picked ?? guessed;
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    // with a keyboard, start in the search box (not on phones, where it would pop the keyboard up)
    if (window.matchMedia("(pointer: fine)").matches) search.current?.focus();
    return () => window.removeEventListener("keydown", esc);
  }, []);

  const q = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const hit = (r: Row) => !q || `${r.label} ${r.keys.map((k) => keyText(k, os)).join(" ")} ${r.note ?? ""}`.toLowerCase().includes(q);
    return GROUPS.map((g) => ({ ...g, rows: g.rows.filter(hit) })).filter((g) => g.rows.length);
  }, [q, os]);
  const tips = useMemo(() => TIPS.filter(([, t]) => !q || t.toLowerCase().includes(q)), [q]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(640px,90dvh)] w-full max-w-[800px] animate-pop overflow-hidden rounded-3xl border border-line bg-panel shadow-2xl"
      >
        {/* left: the essentials and the Mac / Windows switch */}
        <aside className="hidden w-[280px] shrink-0 flex-col border-r border-line bg-raised/50 p-6 min-[720px]:flex">
          <div className="flex h-9 items-center justify-between gap-3">
            <h2 id="help-title" className="text-[18px] leading-none font-bold tracking-tight">
              Shortcuts
            </h2>
            <OsSwitch os={os} onChange={setPicked} />
          </div>
          <div className="mt-6 space-y-5">
            {ESSENTIALS.map((r) => (
              <div key={r.label}>
                <div className="mb-2 text-[13px] leading-none font-semibold">{r.label}</div>
                <div className="flex h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3">
                  <Keys row={r} os={os} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-auto flex h-6 items-center gap-1.5 text-[12.5px] whitespace-nowrap text-dim">
            Press <Key>?</Key> any time to open this
          </div>
        </aside>

        {/* right: search, every shortcut, then tips */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="px-6 pt-6 pb-3">
            <h2 className="mb-4 flex h-9 items-center text-[18px] leading-none font-bold tracking-tight min-[720px]:hidden">Shortcuts</h2>
            <div className="flex h-9 items-center gap-2">
              <label className="relative h-full min-w-0 flex-1">
                <span className="sr-only">Search shortcuts</span>
                <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
                <input
                  ref={search}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search shortcuts and tips"
                  className="h-full w-full rounded-xl border border-line bg-base pr-3 pl-9 text-[13.5px] outline-none placeholder:text-faint focus:border-accent/60"
                />
              </label>
              <button type="button" onClick={close} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-xl text-dim transition hover:bg-hover hover:text-fg">
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
            {groups.map((g) => (
              <Group key={g.title} title={g.title}>
                {g.rows.map((r) => (
                  <li key={r.label} className="flex min-h-10 items-center justify-between gap-4 py-1.5 text-[13.5px]">
                    <span className="min-w-0 text-fg/90">{r.label}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <Keys row={r} os={os} />
                    </span>
                  </li>
                ))}
              </Group>
            ))}
            {tips.length > 0 && (
              <Group title="Tips">
                {tips.map(([icon, text]) => (
                  <li key={text} className="flex gap-3 py-2.5 text-[13px] leading-snug">
                    <span className="w-5 shrink-0 text-center text-[15px] leading-snug" aria-hidden>
                      {icon}
                    </span>
                    <span className="min-w-0 text-fg/90">{text}</span>
                  </li>
                ))}
              </Group>
            )}
            {!groups.length && !tips.length && <p className="pt-10 text-center text-[13px] text-dim">Nothing matches &ldquo;{query.trim()}&rdquo;.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}

function close() {
  useOffice.setState({ helpOpen: false });
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pt-5 first:pt-2">
      <h3 className="pb-1 text-[12px] font-semibold text-faint">{title}</h3>
      <ul className="divide-y divide-line">{children}</ul>
    </div>
  );
}

function Keys({ row, os }: { row: Row; os: OS }) {
  return (
    <>
      {row.keys.map((k, i) =>
        k === "…" ? (
          <span key={i} className="text-[12px] text-faint">
            …
          </span>
        ) : (
          <Key key={i}>{keyText(k, os)}</Key>
        ),
      )}
      {row.note && <span className="pl-0.5 text-[12px] whitespace-nowrap text-faint">{row.note}</span>}
    </>
  );
}

// One size for every key, so rows and columns line up
function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-6 min-w-6 place-items-center rounded-md border border-line bg-raised px-1.5 font-mono text-[11.5px] leading-none text-fg shadow-[0_1px_0_var(--color-line)]">
      {children}
    </kbd>
  );
}

const OS_LABELS: [OS, string][] = [
  ["mac", "Mac"],
  ["win", "Windows"],
];

function OsSwitch({ os, onChange }: { os: OS; onChange: (os: OS) => void }) {
  return (
    <div role="radiogroup" aria-label="Keyboard" className="flex h-9 items-center gap-0.5 rounded-xl border border-line bg-base p-1">
      {OS_LABELS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={os === id}
          onClick={() => onChange(id)}
          className={clsx("h-full rounded-lg px-2.5 text-[12px] leading-none font-semibold transition", os === id ? "bg-raised text-fg shadow-sm" : "text-dim hover:text-fg")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
