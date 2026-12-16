"use client";

import { Maximize2 } from "lucide-react";
import { openMeeting, useOffice } from "@/lib/store";
import { Tile, useTiles } from "./tiles";

// Video tiles across the top for the people you can hear right now. Click a
// tile, or the expand button, to open the big meeting view.
export function VideoTiles() {
  const tiles = useTiles();
  const meeting = useOffice((s) => s.meeting);
  const voice = useOffice((s) => s.voice);
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name : ""));
  const others = tiles.filter((t) => !t.mine).length;
  const anyVideo = tiles.some((t) => t.stream);
  if (meeting || !tiles.length || (!others && !anyVideo)) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 z-10 flex flex-col items-center gap-1.5 px-3">
      <div className="pointer-events-auto flex max-w-full items-start gap-2 overflow-x-auto pb-1">
        {tiles.map((t) => (
          <button key={t.key} onClick={() => openMeeting(t.mine && t.kind === "cam" ? null : t.key)} title="Open the meeting view" className="shrink-0 rounded-xl text-left">
            <Tile t={t} className={t.kind === "screen" ? "h-[100px] w-[178px]" : "h-[100px] w-[150px]"} />
          </button>
        ))}
        <button
          onClick={() => openMeeting()}
          title="Meeting view (V)"
          aria-label="Open the meeting view"
          className="grid h-[100px] w-10 shrink-0 place-items-center rounded-xl border border-line bg-panel/90 text-dim shadow-float backdrop-blur transition hover:text-fg"
        >
          <Maximize2 size={16} />
        </button>
      </div>
      {others > 0 && (
        <div className="rounded-full bg-panel/90 px-2.5 py-0.5 text-[11.5px] font-medium text-dim shadow-float backdrop-blur">
          {voice.spotlight.length ? `On stage in ${room}` : room ? `Talking in ${room}` : "Nearby · walk away to leave"}
        </div>
      )}
    </div>
  );
}
