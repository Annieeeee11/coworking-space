"use client";

import clsx from "clsx";
import { Bot, MessageSquare, PanelLeftClose, Users } from "lucide-react";
import { closeSide, showPane, totalUnread, useOffice, type Pane } from "@/lib/store";
import { Badge, IconButton } from "./ui";
import { PeoplePane } from "./PeoplePane";
import { ChatPane } from "./ChatPane";
import { AgentsPane } from "./AgentsPane";

const TABS: { id: Pane; label: string; icon: typeof Users }[] = [
  { id: "people", label: "People", icon: Users },
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "agents", label: "Agents", icon: Bot },
];

export function Sidebar() {
  const open = useOffice((s) => s.sideOpen);
  const pane = useOffice((s) => s.pane);
  const mode = useOffice((s) => s.mode);
  const unread = useOffice(() => totalUnread());
  const nAgents = useOffice((s) => s.agents.length);
  const needYou = useOffice((s) => s.agents.filter((a) => a.mode === "wait").length);

  return (
    <>
      {open && <div className="fixed inset-0 z-20 bg-black/50 min-[900px]:hidden" onClick={closeSide} />}
      <aside
        className={clsx(
          "z-30 flex h-full w-[340px] shrink-0 flex-col border-r border-line bg-panel transition-[margin,transform] duration-200",
          "max-[899px]:fixed max-[899px]:inset-y-0 max-[899px]:left-0 max-[899px]:w-[min(360px,92vw)] max-[899px]:shadow-2xl",
          open ? "ml-0" : "-ml-[340px] max-[899px]:ml-0 max-[899px]:-translate-x-full",
        )}
      >
        <header className="flex items-center gap-2.5 px-4 pt-4 pb-3">
          <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-accent to-[#c56cff] text-[15px] shadow-[0_4px_16px_-4px] shadow-accent/60">🏢</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-bold tracking-tight">Coworking space</div>
            <div className="flex items-center gap-1.5 text-[11.5px] text-dim">
              <span className={clsx("size-1.5 rounded-full", mode === "demo" ? "bg-amber" : "bg-ok")} />
              {mode === "demo" ? "Demo · sample agents" : mode ? "Live" : "Connecting…"}
            </div>
          </div>
          <IconButton label="Close panel" onClick={closeSide}>
            <PanelLeftClose size={18} />
          </IconButton>
        </header>

        <nav className="mx-3 grid grid-cols-3 gap-1 rounded-xl bg-base p-1" role="tablist">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={pane === id}
              onClick={() => showPane(id)}
              className={clsx(
                "relative flex h-8 items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition",
                pane === id ? "bg-raised text-fg shadow-sm" : "text-dim hover:text-fg",
              )}
            >
              <Icon size={15} />
              {label}
              {id === "chat" && unread > 0 && <Badge n={unread} />}
              {id === "agents" && (needYou > 0 ? <Badge n={needYou} className="bg-amber text-black" /> : <span className="text-[11px] text-faint tabular-nums">{nAgents}</span>)}
            </button>
          ))}
        </nav>

        <div className="min-h-0 flex-1">
          {pane === "people" && <PeoplePane />}
          {pane === "chat" && <ChatPane />}
          {pane === "agents" && <AgentsPane />}
        </div>
      </aside>
    </>
  );
}
