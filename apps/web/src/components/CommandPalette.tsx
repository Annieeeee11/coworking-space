"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, DoorOpen, Hand, MapPin, MessageSquare, Moon, Search, Settings, Sun, User } from "lucide-react";
import { openChat, openDM, setTheme, showPane, useOffice } from "@/lib/store";
import { Avatar, Kbd } from "./ui";

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

// ⌘K: find a person, an agent or a place, or run a command.
export function CommandPalette() {
  const open = useOffice((s) => s.paletteOpen);
  if (!open) return null;
  return <Palette />;
}

function Palette() {
  const game = useOffice((s) => s.game);
  const people = useOffice((s) => s.people);
  const agents = useOffice((s) => s.agents);
  const theme = useOffice((s) => s.theme);
  const me = useOffice((s) => s.me);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const close = () => useOffice.setState({ paletteOpen: false });

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const p of people) {
      out.push({ id: "walk:" + p.id, group: "People", label: p.name, hint: p.place || "Office", icon: <Avatar src={p.avatar} size={22} status={p.status} />, run: () => game?.locate(p.id, true) });
    }
    for (const a of agents) {
      out.push({ id: "agent:" + a.id, group: "Agents", label: a.name, hint: a.owner ? `${a.owner} · ${a.word}` : a.word, icon: <Bot size={17} />, run: () => game?.select(a.id) });
    }
    for (const pl of game?.places() ?? []) {
      out.push({ id: "place:" + pl.id, group: "Places", label: pl.name, hint: pl.kind === "room" ? "Room · private chat" : pl.kind === "desk" ? "Go to your desk" : "Area", icon: pl.kind === "room" ? <DoorOpen size={17} /> : <MapPin size={17} />, run: () => game?.goToPlace(pl.id) });
    }
    out.push(
      { id: "cmd:chat", group: "Actions", label: "Open office chat", icon: <MessageSquare size={17} />, run: () => openChat("office") },
      ...people.map((p) => ({ id: "dm:" + p.id, group: "Actions", label: `Message ${p.name}`, icon: <User size={17} />, run: () => openDM(p.id) })),
      ...people.map((p) => ({ id: "wave:" + p.id, group: "Actions", label: `Wave at ${p.name}`, icon: <Hand size={17} />, run: () => game?.wave(p.id) })),
      { id: "cmd:agents", group: "Actions", label: "Show agents", icon: <Bot size={17} />, run: () => showPane("agents") },
      { id: "cmd:theme", group: "Actions", label: theme === "light" ? "Switch to dark mode" : "Switch to light mode", icon: theme === "light" ? <Moon size={17} /> : <Sun size={17} />, run: () => setTheme(theme === "light" ? "dark" : "light") },
      { id: "cmd:settings", group: "Actions", label: "Settings", icon: <Settings size={17} />, run: () => useOffice.setState({ settingsOpen: true }) },
    );
    return out;
  }, [people, agents, game, theme]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? items.filter((i) => (i.label + " " + (i.hint ?? "")).toLowerCase().includes(t)) : items.filter((i) => i.group !== "Actions" || !/^(dm|wave):/.test(i.id));
    return list.slice(0, 40);
  }, [items, q]);

  useEffect(() => input.current?.focus(), []);

  const run = (i: Item | undefined) => {
    if (!i) return;
    close();
    i.run();
  };

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={close}>
      <div className="w-full max-w-[560px] animate-pop overflow-hidden rounded-2xl border border-line bg-panel shadow-float" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} className="text-faint" />
          <input
            ref={input}
            value={q}
            onChange={(e) => { setQ(e.target.value); setSel(0); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              else if (e.key === "ArrowDown") { e.preventDefault(); setSel((x) => Math.min(shown.length - 1, x + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((x) => Math.max(0, x - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); run(shown[sel]); }
            }}
            placeholder={me ? "Find people, agents, places…" : "Find agents and places…"}
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
          <Kbd>esc</Kbd>
        </div>
        <ul className="max-h-[52vh] overflow-y-auto p-2">
          {!shown.length && <li className="px-3 py-8 text-center text-[13px] text-dim">Nothing matches “{q}”</li>}
          {shown.map((i, n) => {
            const head = i.group !== lastGroup ? i.group : null;
            lastGroup = i.group;
            return (
              <li key={i.id}>
                {head && <div className="px-3 pt-2.5 pb-1 text-[11px] font-bold tracking-wide text-faint uppercase">{head}</div>}
                <button
                  onMouseEnter={() => setSel(n)}
                  onClick={() => run(i)}
                  className={clsx("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left", n === sel ? "bg-accent/12" : "hover:bg-hover")}
                >
                  <span className="grid size-6 shrink-0 place-items-center text-dim">{i.icon}</span>
                  <span className="truncate text-[13.5px] font-medium">{i.label}</span>
                  {i.hint && <span className="ml-auto truncate pl-3 text-[12px] text-faint">{i.hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
