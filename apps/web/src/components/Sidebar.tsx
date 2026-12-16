"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import { closeSide, useOffice, type Pane } from "@/lib/store";
import { IconButton } from "./ui";
import { PeoplePane } from "./PeoplePane";
import { ChatPane } from "./ChatPane";
import { AgentsPane } from "./AgentsPane";
import { ActivityPane } from "./ActivityPane";

const TITLES: Record<Pane, string> = { people: "People", chat: "Chat", agents: "Agents", activity: "Activity" };

// The contextual panel next to the rail. Which pane shows is the rail's choice.
export function Sidebar() {
  const open = useOffice((s) => s.sideOpen);
  const pane = useOffice((s) => s.pane);
  const nPeople = useOffice((s) => s.people.length + (s.me ? 1 : 0));
  const nAgents = useOffice((s) => s.agents.length);
  const count = pane === "people" ? nPeople : pane === "agents" ? nAgents : null;

  return (
    <>
      {open && <div className="fixed inset-0 z-20 bg-black/40 min-[900px]:hidden" onClick={closeSide} />}
      <aside
        className={clsx(
          "z-30 flex h-full w-[340px] shrink-0 flex-col border-r border-line bg-panel transition-[margin,transform] duration-200",
          "max-[899px]:fixed max-[899px]:inset-y-0 max-[899px]:left-0 max-[899px]:w-[min(360px,92vw)] max-[899px]:shadow-2xl min-[640px]:max-[899px]:left-[60px]",
          open ? "ml-0" : "-ml-[340px] max-[899px]:ml-0 max-[899px]:-translate-x-[120%]",
        )}
        aria-hidden={!open}
      >
        <header className="flex h-14 shrink-0 items-center gap-2 px-4">
          <h2 className="text-[16px] font-bold tracking-tight">{TITLES[pane]}</h2>
          {count !== null && <span className="rounded-full bg-raised px-2 text-[12px] font-semibold text-dim tabular-nums">{count}</span>}
          <div className="flex-1" />
          <IconButton label="Close panel" onClick={closeSide}>
            <X size={18} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1">
          {pane === "people" && <PeoplePane />}
          {pane === "chat" && <ChatPane />}
          {pane === "agents" && <AgentsPane />}
          {pane === "activity" && <ActivityPane />}
        </div>
      </aside>
    </>
  );
}
