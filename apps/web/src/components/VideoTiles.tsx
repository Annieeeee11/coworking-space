"use client";

import clsx from "clsx";
import { useEffect, useRef } from "react";
import { Megaphone, MicOff } from "lucide-react";
import { useOffice } from "@/lib/store";

// Video tiles across the top for the people you can hear right now.
export function VideoTiles() {
  const nearby = useOffice((s) => s.nearby);
  const people = useOffice((s) => s.people);
  const me = useOffice((s) => s.me);
  const local = useOffice((s) => s.local);
  const cam = useOffice((s) => s.cam);
  const mic = useOffice((s) => s.mic);
  const streams = useOffice((s) => s.streams);
  const speaking = useOffice((s) => s.speaking);
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name : ""));
  const voice = useOffice((s) => s.voice);

  const lit = new Set(voice.spotlight);
  // whoever is on stage comes first
  const near = nearby
    .map((id) => people.find((p) => p.id === id))
    .filter((p) => !!p)
    .sort((a, b) => Number(lit.has(b.id)) - Number(lit.has(a.id)));
  if (!me || (!near.length && !cam)) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 z-10 flex flex-col items-center gap-1.5 px-3">
      <div className="pointer-events-auto flex max-w-full gap-2 overflow-x-auto pb-1">
        <Tile name="You" avatar={me.avatar} stream={cam ? local : null} mirror mic={mic} speaking={!!speaking.me} stage={voice.onStage} />
        {near.map((p) => (
          <Tile key={p.id} name={p.name} avatar={p.avatar} stream={p.cam ? streams[p.id] ?? null : null} mic={!!p.mic} speaking={!!speaking[p.id]} stage={lit.has(p.id)} />
        ))}
      </div>
      {near.length > 0 && (
        <div className="rounded-full bg-panel/90 px-2.5 py-0.5 text-[11.5px] font-medium text-dim shadow-float backdrop-blur">
          {voice.spotlight.length ? `On stage in ${room}` : room ? `Talking in ${room}` : "Nearby · walk away to leave"}
        </div>
      )}
    </div>
  );
}

function Tile({ name, avatar, stream, mic, speaking, mirror, stage }: { name: string; avatar: string; stream: MediaStream | null; mic: boolean; speaking: boolean; mirror?: boolean; stage?: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (v.current && v.current.srcObject !== stream) v.current.srcObject = stream;
  }, [stream]);
  return (
    <div
      className={clsx(
        "relative h-[100px] w-[150px] shrink-0 overflow-hidden rounded-xl bg-[#2a2d3a] shadow-float ring-2 transition",
        speaking ? "ring-ok" : stage ? "ring-amber" : "ring-transparent",
      )}
    >
      {stage && (
        <span className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1 rounded-md bg-amber px-1.5 py-0.5 text-[10.5px] font-bold text-black">
          <Megaphone size={10} /> On stage
        </span>
      )}
      {stream ? (
        <video ref={v} autoPlay playsInline muted className={clsx("size-full object-cover", mirror && "-scale-x-100")} />
      ) : (
        <div className="grid size-full place-items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={avatar} alt="" className="pixel size-12 rounded-xl bg-white/10 object-cover object-top" />
        </div>
      )}
      <div className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1">
        <span className="truncate rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold text-white">{name}</span>
        {!mic && <span className="grid size-5 place-items-center rounded-md bg-danger/90 text-white"><MicOff size={11} /></span>}
      </div>
    </div>
  );
}
