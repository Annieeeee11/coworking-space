"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef } from "react";
import { LocateFixed, MapPin, Minus, PanelLeft, Plus, WifiOff } from "lucide-react";
import { togglePane, totalUnread, useOffice } from "@/lib/store";
import { AvatarStack, Badge, type StackPerson } from "./ui";
import { FELT, FeltLayer } from "./felt";

const float = clsx(FELT, "pointer-events-auto relative rounded-xl");

// Things that float over the map: where you are, who's here, zoom and the minimap.
export function MapHud() {
  const place = useOffice((s) => s.place);
  const me = useOffice((s) => s.me);
  const game = useOffice((s) => s.game);
  const connected = useOffice((s) => s.connected);
  const sideOpen = useOffice((s) => s.sideOpen);
  const minimap = useOffice((s) => s.minimap);
  const zoom = useOffice((s) => s.zoom);
  const nAgents = useOffice((s) => s.agents.length);
  const people = useOffice((s) => s.people);
  const speaking = useOffice((s) => s.speaking);
  // you first, then everyone else
  const faces = useMemo<StackPerson[]>(
    () => [
      ...(me ? [{ id: "me", name: `${me.name} (you)`, avatar: me.avatar, status: me.status, talking: !!speaking.me }] : []),
      ...people.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, status: p.status, talking: !!speaking[p.id] })),
    ],
    [me, people, speaking],
  );
  const nPeople = faces.length;
  const unread = useOffice(() => totalUnread());
  const mini = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!game) return;
    game.attachMinimap(minimap ? mini.current : null);
    return () => game.attachMinimap(null);
  }, [game, minimap]);

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start gap-2 p-3">
        {!sideOpen && (
          <div className={clsx(float, "min-[640px]:hidden")}>
            <FeltLayer />
            <button className="grid size-10 place-items-center text-dim" aria-label="Open panel" onClick={() => useOffice.setState({ sideOpen: true })}>
              <PanelLeft size={18} />
            </button>
            {!!unread && <Badge n={unread} className="absolute -top-1.5 -right-1.5" />}
          </div>
        )}
        {me && place && (
          <div className={clsx(float, "flex h-10 items-center gap-2 px-3 text-[13px] font-semibold")}>
            <FeltLayer />
            <MapPin size={15} className="text-accent" />
            {place}
          </div>
        )}
        <button
          type="button"
          onClick={() => togglePane("people")}
          title="People and rooms (P)"
          className={clsx(float, "flex h-10 items-center gap-1.5 px-3 text-[12.5px] text-dim transition hover:text-fg max-[519px]:hidden", nPeople > 0 && "pl-1.5")}
        >
          <FeltLayer />
          <AvatarStack people={faces} size={26} max={4} ring="ring-panel" className="mr-1" />
          <span className="font-semibold text-fg tabular-nums">{nPeople}</span> {nPeople === 1 ? "person" : "people"}
          <span className="text-faint">·</span>
          <span className="font-semibold text-fg tabular-nums">{nAgents}</span> agents
        </button>
        {!connected && (
          <div className="pointer-events-auto ml-auto flex h-10 items-center gap-1.5 rounded-xl border border-amber/40 bg-amber/15 px-3 text-[13px] font-semibold text-amber-700 backdrop-blur dark:text-amber">
            <WifiOff size={14} /> Reconnecting…
          </div>
        )}
      </div>

      {/* the media dock sits bottom centre; on a map too narrow for both side by side, this column rises above it */}
      <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex flex-col items-end gap-2 @max-[1180px]:bottom-[92px]">
        {minimap && (
          <div className={clsx(float, "p-1.5 max-[519px]:hidden")}>
            <FeltLayer />
            <canvas ref={mini} className="block w-[200px] cursor-pointer rounded-lg" title="Click to walk there" />
          </div>
        )}
        <div className={clsx(float, "flex items-center p-1")}>
          <FeltLayer />
          <HudButton label="Zoom out (−)" onClick={() => game?.zoomOut()}><Minus size={16} /></HudButton>
          <span className="w-10 text-center text-[12px] font-semibold text-dim tabular-nums">{Math.round(zoom * 50)}%</span>
          <HudButton label="Zoom in (+)" onClick={() => game?.zoomIn()}><Plus size={16} /></HudButton>
          <div className="mx-1 h-5 w-px bg-line" />
          <HudButton label="Find me" onClick={() => game?.recenter()}><LocateFixed size={16} /></HudButton>
        </div>
      </div>
    </>
  );
}

function HudButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-dim transition hover:bg-hover hover:text-fg">
      {children}
    </button>
  );
}
