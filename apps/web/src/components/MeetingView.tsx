"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { Maximize, Minimize, MonitorUp, Users, X } from "lucide-react";
import { closeMeeting, togglePin, useOffice } from "@/lib/store";
import { MediaDock } from "./MediaDock";
import { Tile, useTiles, type TileInfo } from "./tiles";

// The big meeting view over the map: a dark stage with everyone you can see,
// or one tile large (pinned, or a screen share) with the rest in a strip
// below. The dock lives inside it, so its controls stay in fullscreen too.
export function MeetingView() {
  const open = useOffice((s) => s.meeting);
  if (!open) return null;
  return <Meeting />;
}

function Meeting() {
  const tiles = useTiles();
  const pinned = useOffice((s) => s.pinned);
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name ?? "" : ""));
  const ref = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null); // the big tile, for the share's size
  const [full, setFull] = useState(false);

  useEffect(() => {
    const onFull = () => setFull(document.fullscreenElement === ref.current);
    const onKey = (e: KeyboardEvent) => {
      // Escape closes an open dock menu first, leaves fullscreen next (the
      // browser does that), and only then the view
      if (e.key === "Escape" && !document.fullscreenElement && !document.querySelector("[data-menu]")) closeMeeting();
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

  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else ref.current?.requestFullscreen().catch(() => {});
  };

  return (
    <div ref={ref} role="dialog" aria-label="Meeting view" className="absolute inset-0 z-[15] flex flex-col bg-[#101116] text-white">
      <header className="flex shrink-0 items-center gap-3 px-5 pt-4 pb-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-[14px]">
          <Users size={16} className="shrink-0 text-white/50" />
          <span className="truncate font-semibold">{room || "Nearby"}</span>
          {main?.kind === "screen" ? (
            <>
              <span className="text-white/30">·</span>
              <MonitorUp size={15} className="shrink-0 text-white/60" />
              <span className="truncate text-white/80">{main.mine ? "Your screen" : main.name}</span>
              <Live stage={stage} />
            </>
          ) : (
            <span className="truncate text-white/45">
              · {people === 1 ? "just you so far" : `${people} people`}
              <span className="max-[720px]:hidden"> · double-click a tile to pin it</span>
            </span>
          )}
        </div>
        <HeaderButton label={full ? "Exit fullscreen" : "Fullscreen"} onClick={toggleFull}>
          {full ? <Minimize size={17} /> : <Maximize size={17} />}
        </HeaderButton>
        <HeaderButton label="Back to the map (Esc)" onClick={closeMeeting}>
          <X size={18} />
        </HeaderButton>
      </header>

      {main ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pb-24">
          <div ref={stage} className="flex min-h-0 flex-1">
            <Tile t={main} big className="min-h-0 w-full flex-1 ring-white/5" onPin={() => togglePin(main.key)} pinned={main.key === pinned} />
          </div>
          {rest.length > 0 && (
            <div className="flex shrink-0 justify-center gap-2.5 overflow-x-auto pb-1">
              {rest.map((t) => (
                <Tile key={t.key} t={t} className="h-[108px] w-[176px]" onPin={() => togglePin(t.key)} />
              ))}
            </div>
          )}
        </div>
      ) : (
        <Grid tiles={rest} />
      )}

      <MediaDock />
    </div>
  );
}

function Grid({ tiles }: { tiles: TileInfo[] }) {
  const n = tiles.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  return (
    <div className="flex min-h-0 flex-1 items-center overflow-y-auto px-5 pb-24">
      {/* capped width: two people shouldn't become two wall-sized boxes */}
      <div
        className={clsx("mx-auto grid w-full gap-3", n <= 1 ? "max-w-[760px]" : n <= 4 ? "max-w-[1120px]" : "max-w-[1400px]")}
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {tiles.map((t) => (
          <Tile key={t.key} t={t} big className="aspect-video w-full" onPin={() => togglePin(t.key)} />
        ))}
      </div>
    </div>
  );
}

// "LIVE" with the share's size and smoothness as it plays here, like
// "1080p · 15 fps": read from the video itself, which works for remote
// shares too (their tracks don't report a size)
function Live({ stage }: { stage: React.RefObject<HTMLDivElement | null> }) {
  const [size, setSize] = useState("");
  useEffect(() => {
    let frames = -1;
    const read = () => {
      const v = stage.current?.querySelector("video");
      if (!v?.videoHeight) return setSize("");
      const now = v.getVideoPlaybackQuality?.().totalVideoFrames ?? -1;
      const fps = frames >= 0 && now >= frames ? Math.round((now - frames) / 2) : 0;
      frames = now;
      setSize(`${v.videoHeight}p${fps ? ` · ${fps} fps` : ""}`);
    };
    read();
    const t = setInterval(read, 2000);
    return () => clearInterval(t);
  }, [stage]);
  return (
    <span className="ml-1 flex shrink-0 items-center overflow-hidden rounded-md text-[11px] font-bold tracking-wide">
      {size && <span className="bg-white/12 px-1.5 py-0.5 text-white/80 tabular-nums">{size}</span>}
      <span className="bg-danger px-1.5 py-0.5 text-white">LIVE</span>
    </span>
  );
}

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className="grid size-9 place-items-center rounded-xl text-white/60 transition hover:bg-white/10 hover:text-white">
      {children}
    </button>
  );
}
