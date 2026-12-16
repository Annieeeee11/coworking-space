"use client";

import clsx from "clsx";
import { Bell, Bot, CircleHelp, Map as MapIcon, MessageSquare, PencilRuler, Search, Settings, Users } from "lucide-react";
import type { ReactNode } from "react";
import { openEditor, togglePane, totalUnread, useOffice, type Pane } from "@/lib/store";
import { Badge } from "./ui";

// The left icon rail: one button per panel, plus search, map and settings.
export function Rail() {
  const pane = useOffice((s) => (s.sideOpen ? s.pane : null));
  const unread = useOffice(() => totalUnread());
  const needYou = useOffice((s) => s.agents.filter((a) => a.mode === "wait").length);
  const activity = useOffice((s) => s.activityUnread);
  const minimap = useOffice((s) => s.minimap);
  const mode = useOffice((s) => s.mode);
  const admin = useOffice((s) => s.admin);
  const editing = useOffice((s) => s.editor.open);

  const panel = (id: Pane, label: string, icon: ReactNode, badge?: number, amber?: boolean) => (
    <RailButton label={label} active={pane === id} onClick={() => togglePane(id)} badge={badge} amber={amber}>
      {icon}
    </RailButton>
  );

  return (
    <nav className="z-40 flex w-[60px] shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-3 max-[639px]:hidden" aria-label="Main">
      <div className="relative mb-2 grid size-10 place-items-center rounded-xl bg-gradient-to-br from-accent to-[#c56cff] text-[18px] shadow-[0_6px_18px_-6px] shadow-accent/70" title={mode === "demo" ? "Coworking space · demo" : "Coworking space"}>
        🏢
        <span className={clsx("absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-panel", mode === "demo" ? "bg-amber" : mode ? "bg-ok" : "bg-faint")} />
      </div>
      <RailButton label="Find anything (⌘K)" onClick={() => useOffice.setState({ paletteOpen: true })}>
        <Search size={20} />
      </RailButton>
      <RailButton label={minimap ? "Hide map" : "Show map"} active={minimap} onClick={() => useOffice.setState({ minimap: !minimap })}>
        <MapIcon size={20} />
      </RailButton>
      <div className="my-1.5 h-px w-7 bg-line" />
      {panel("chat", "Chat (T)", <MessageSquare size={20} />, unread)}
      {panel("people", "People (P)", <Users size={20} />)}
      {panel("agents", "Agents (G)", <Bot size={20} />, needYou, true)}
      {panel("activity", "Activity", <Bell size={20} />, activity)}
      {admin && (
        <RailButton label={editing ? "Done editing the map" : "Edit the map (admin)"} active={editing} onClick={() => openEditor(!editing)}>
          <PencilRuler size={20} />
        </RailButton>
      )}
      <div className="flex-1" />
      <RailButton label="Shortcuts (?)" onClick={() => useOffice.setState({ helpOpen: true })}>
        <CircleHelp size={20} />
      </RailButton>
      <RailButton label="Settings" onClick={() => useOffice.setState({ settingsOpen: true })}>
        <Settings size={20} />
      </RailButton>
    </nav>
  );
}

function RailButton({ label, active, onClick, badge, amber, children }: { label: string; active?: boolean; onClick: () => void; badge?: number; amber?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "group relative grid size-11 place-items-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-accent",
        active ? "bg-accent/12 text-accent" : "text-dim hover:bg-hover hover:text-fg",
      )}
    >
      {children}
      {!!badge && <Badge n={badge} className={clsx("absolute -top-0.5 -right-0.5", amber && "bg-amber text-black")} />}
      <span className="pointer-events-none absolute left-[calc(100%+10px)] z-50 rounded-lg bg-fg px-2 py-1 text-[12px] font-semibold whitespace-nowrap text-panel opacity-0 shadow-float transition group-hover:opacity-100">
        {label}
      </span>
    </button>
  );
}
