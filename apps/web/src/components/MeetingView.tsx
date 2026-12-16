"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { Hand, Maximize, Mic, MicOff, Minimize, MonitorUp, Video, VideoOff, X } from "lucide-react";
import { closeMeeting, togglePin, useOffice } from "@/lib/store";
import { setCam, setMic, setScreen } from "@/lib/rtc";
import { Tile, useTiles, type TileInfo } from "./tiles";

// The big meeting view over the map: a grid of everyone you can see, or one
// tile large (pinned, or a screen share) with the rest in a strip below.
export function MeetingView() {
  const open = useOffice((s) => s.meeting);
  if (!open) return null;
  return <Meeting />;
}

function Meeting() {
  const tiles = useTiles();
  const pinned = useOffice((s) => s.pinned);
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name ?? "" : ""));
  const mic = useOffice((s) => s.mic);
  const cam = useOffice((s) => s.cam);
  const screen = useOffice((s) => s.screen);
  const ref = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const onFull = () => setFull(document.fullscreenElement === ref.current);
    const onKey = (e: KeyboardEvent) => {
      // Escape leaves fullscreen first (the browser does that), then the view
      if (e.key === "Escape" && !document.fullscreenElement) closeMeeting();
    };
    document.addEventListener("fullscreenchange", onFull);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFull);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // the big tile: what you pinned, else the first screen share
  const main = tiles.find((t) => t.key === pinned) ?? tiles.find((t) => t.kind === "screen") ?? null;
  const rest = main ? tiles.filter((t) => t !== main) : tiles;
  const people = tiles.filter((t) => t.kind === "cam").length;
  const game = useOffice((s) => s.game);
  const hand = useOffice((s) => !!s.mine.hand);
  const silenced = useOffice((s) => s.mine.muted);

  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else ref.current?.requestFullscreen().catch(() => {});
  };

  return (
    <div ref={ref} role="dialog" aria-label="Meeting view" className="absolute inset-0 z-[15] flex flex-col bg-base/97 backdrop-blur">
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-bold">{room || "Nearby"}</div>
          <div className="text-[12px] text-dim">
            {people === 1 ? "Just you so far" : `${people} people`} · double-click a tile to pin it
          </div>
        </div>
        {/* the dock isn't part of fullscreen, so the basics are here too */}
        {[["clap", "👏"], ["thumbs", "👍"], ["laugh", "😂"], ["heart", "❤️"]].map(([id, e]) => (
          <button key={id} onClick={() => game?.emote(id)} title={`React ${e}`} className="grid size-9 place-items-center rounded-xl text-[17px] transition hover:-translate-y-0.5 hover:bg-hover max-[640px]:hidden">
            {e}
          </button>
        ))}
        <IconButton label={hand ? "Lower your hand (H)" : "Raise your hand (H)"} onClick={() => game?.raiseHand(!hand)} on={hand}>
          <Hand size={17} />
        </IconButton>
        <IconButton label={silenced ? "An admin muted you" : mic ? "Mute mic" : "Turn on mic"} onClick={() => !silenced && setMic(!mic)} on={mic} off={!mic}>
          {mic ? <Mic size={17} /> : <MicOff size={17} />}
        </IconButton>
        <IconButton label={cam ? "Turn off camera" : "Turn on camera"} onClick={() => setCam(!cam)} on={cam} off={!cam}>
          {cam ? <Video size={17} /> : <VideoOff size={17} />}
        </IconButton>
        <IconButton label={screen ? "Stop sharing your screen" : "Share your screen"} onClick={() => setScreen(!screen)} on={screen}>
          <MonitorUp size={17} />
        </IconButton>
        <div className="mx-1 h-6 w-px bg-line" />
        <IconButton label={full ? "Exit fullscreen" : "Fullscreen"} onClick={toggleFull}>
          {full ? <Minimize size={17} /> : <Maximize size={17} />}
        </IconButton>
        <IconButton label="Back to the map (Esc)" onClick={closeMeeting}>
          <X size={18} />
        </IconButton>
      </div>

      {main ? (
        <div className={clsx("flex min-h-0 flex-1 flex-col gap-2 px-4", full ? "pb-4" : "pb-24")}>
          <Tile t={main} big className="min-h-0 w-full flex-1" onPin={() => togglePin(main.key)} pinned={main.key === pinned} />
          {rest.length > 0 && (
            <div className="flex shrink-0 justify-center gap-2 overflow-x-auto pb-1">
              {rest.map((t) => (
                <Tile key={t.key} t={t} className="h-[96px] w-[150px]" onPin={() => togglePin(t.key)} />
              ))}
            </div>
          )}
        </div>
      ) : (
        <Grid tiles={rest} bottomRoom={!full} />
      )}
    </div>
  );
}

function Grid({ tiles, bottomRoom }: { tiles: TileInfo[]; bottomRoom: boolean }) {
  const n = tiles.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  return (
    <div className={clsx("grid min-h-0 flex-1 content-center gap-2 overflow-y-auto px-4", bottomRoom ? "pb-24" : "pb-4")} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {tiles.map((t) => (
        <Tile key={t.key} t={t} big className={clsx("aspect-video w-full", n === 1 && "mx-auto max-w-[900px]")} onPin={() => togglePin(t.key)} />
      ))}
    </div>
  );
}

function IconButton({ label, onClick, on, off, children }: { label: string; onClick: () => void; on?: boolean; off?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={clsx(
        "grid size-9 place-items-center rounded-xl transition",
        on ? "bg-ok/15 text-[#1c8f43] dark:text-ok" : off ? "bg-danger/12 text-danger" : "text-dim hover:bg-hover hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}
