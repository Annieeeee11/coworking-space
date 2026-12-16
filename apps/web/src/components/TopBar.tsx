"use client";

import { PanelLeft, WifiOff } from "lucide-react";
import { totalUnread, useOffice } from "@/lib/store";
import { Badge, IconButton } from "./ui";

export function TopBar() {
  const sideOpen = useOffice((s) => s.sideOpen);
  const connected = useOffice((s) => s.connected);
  const nAgents = useOffice((s) => s.agents.length);
  const nPeople = useOffice((s) => s.people.length + (s.me ? 1 : 0));
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name : ""));
  const unread = useOffice(() => totalUnread());

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2 p-3">
      {!sideOpen && (
        <div className="pointer-events-auto relative rounded-xl border border-line bg-panel/90 backdrop-blur">
          <IconButton label="Open panel" onClick={() => useOffice.setState({ sideOpen: true })}>
            <PanelLeft size={18} />
          </IconButton>
          {!!unread && <Badge n={unread} className="absolute -top-1.5 -right-1.5" />}
        </div>
      )}
      <div className="pointer-events-auto flex h-9 items-center gap-2 rounded-xl border border-line bg-panel/90 px-3 text-[13px] text-dim backdrop-blur">
        <span className="font-semibold text-fg tabular-nums">{nAgents}</span> agents
        <span className="text-faint">·</span>
        <span className="font-semibold text-fg tabular-nums">{nPeople}</span> {nPeople === 1 ? "person" : "people"}
      </div>
      {room && (
        <div className="pointer-events-auto flex h-9 items-center gap-1.5 rounded-xl border border-accent/40 bg-accent/15 px-3 text-[13px] font-semibold text-fg backdrop-blur">
          <span className="size-1.5 rounded-full bg-accent" /> In {room}
        </div>
      )}
      {!connected && (
        <div className="pointer-events-auto ml-auto flex h-9 items-center gap-1.5 rounded-xl border border-amber/30 bg-amber/10 px-3 text-[13px] font-semibold text-amber">
          <WifiOff size={14} /> Reconnecting…
        </div>
      )}
    </div>
  );
}
