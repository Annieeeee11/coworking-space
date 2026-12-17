"use client";

import clsx from "clsx";
import { Bell, Bot, CircleHelp, Map as MapIcon, MessageSquare, PanelLeftClose, PanelLeftOpen, PencilRuler, Search, Settings, Users } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { feltOf, paletteFor } from "./Crayon";
import { PlushFur, PlushStitch } from "./plush/plush";
import { openEditor, openSettings, togglePane, toggleSide, totalUnread, useOffice, type Pane } from "@/lib/store";
import { Badge } from "./ui";

// The left icon rail: one button per panel, plus search, map and settings.
export function Rail() {
  const paneArt = useOffice((s) => s.paneArt);
  const pane = useOffice((s) => (s.sideOpen ? s.pane : null));
  const unread = useOffice(() => totalUnread());
  const needYou = useOffice((s) => s.agents.filter((a) => a.mode === "wait").length);
  const activity = useOffice((s) => s.activityUnread);
  const minimap = useOffice((s) => s.minimap);
  const mode = useOffice((s) => s.mode);
  const admin = useOffice((s) => s.admin);
  const editing = useOffice((s) => s.editor.open);
  const sideOpen = useOffice((s) => s.sideOpen);

  // an open pane's button takes that pane's felt colour (violet with the art off)
  const tintOf = (id: Pane) => {
    const p = paletteFor(paneArt, id);
    return p ? feltOf(p) : undefined;
  };
  const panel = (id: Pane, label: string, icon: ReactNode, badge?: number, amber?: boolean) => (
    <RailButton label={label} active={pane === id} tint={tintOf(id)} onClick={() => togglePane(id)} badge={badge} amber={amber}>
      {icon}
    </RailButton>
  );

  return (
    <nav className="z-40 flex w-[60px] shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-3 max-[639px]:hidden" aria-label="Main">
      {/* the app's mark: a violet felt tile with a little office stitched on in white */}
      <div
        className="relative isolate mb-2 grid size-10 place-items-center rounded-xl text-white [--plush-color:var(--color-accent)]"
        title={mode === "demo" ? "Coworking space · demo" : "Coworking space"}
      >
        <PlushFur fur={0.7} puff={0.8} brush={false} />
        <PlushStitch>
          <OfficeMark />
        </PlushStitch>
        <span className={clsx("absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-panel", mode === "demo" ? "bg-amber" : mode ? "bg-ok" : "bg-faint")} />
      </div>
      <RailButton label={sideOpen ? "Hide panel" : "Show panel"} onClick={toggleSide}>
        {sideOpen ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}
      </RailButton>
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
      {/* empty rail: a click here brings the panel back (the button above does it for keyboards) */}
      <div className={clsx("w-full flex-1", !sideOpen && "cursor-pointer")} aria-hidden onClick={() => !sideOpen && toggleSide()} />
      <RailButton label="Shortcuts (?)" onClick={() => useOffice.setState({ helpOpen: true })}>
        <CircleHelp size={20} />
      </RailButton>
      <RailButton label="Settings" onClick={() => openSettings()}>
        <Settings size={20} />
      </RailButton>
    </nav>
  );
}

/**
 * A rail button on a felt pad from the plush library, its icon stitched on:
 * low grey felt at rest, and when it is on, a deep pile in `tint` (the open
 * pane's colour) with white thread. It puffs up under the pointer and
 * squashes when pressed, like the plush buttons.
 */
function RailButton({ label, active, tint, onClick, badge, amber, children }: { label: string; active?: boolean; tint?: string; onClick: () => void; badge?: number; amber?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      style={{ "--plush-color": active ? (tint ?? "var(--color-accent)") : "var(--color-raised)" } as CSSProperties}
      className={clsx(
        "group relative isolate grid size-11 place-items-center rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid",
        "transition-[scale,color] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:scale-[1.06] active:scale-[0.94] active:duration-100 motion-reduce:transition-[color] motion-reduce:hover:scale-100 motion-reduce:active:scale-100",
        active ? "text-white" : "text-dim hover:text-fg",
      )}
    >
      <PlushFur fur={active ? 0.9 : 0.45} puff={active ? 0.8 : 0.45} brush={false} />
      <PlushStitch>{children}</PlushStitch>
      {!!badge && <Badge n={badge} className={clsx("absolute -top-0.5 -right-0.5", amber && "bg-amber text-black")} />}
      <span className="pointer-events-none absolute left-[calc(100%+10px)] z-50 rounded-lg bg-fg px-2 py-1 text-[12px] font-semibold whitespace-nowrap text-panel opacity-0 shadow-float transition group-hover:opacity-100">
        {label}
      </span>
    </button>
  );
}

// a little office: a pitched roof, four lit windows and a door
function OfficeMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-[22px]" aria-hidden fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 10.5 12 4l8.5 6.5" />
      <path d="M5.5 9v11h13V9" />
      <path d="M10 20v-4.5h4V20" />
      <g fill="currentColor" stroke="none">
        <rect x="8" y="10.5" width="2.6" height="2.4" rx="0.6" />
        <rect x="13.4" y="10.5" width="2.6" height="2.4" rx="0.6" />
      </g>
    </svg>
  );
}
