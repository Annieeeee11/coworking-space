"use client";

import clsx from "clsx";
import { useEffect, useRef } from "react";
import { Hand, Megaphone, MicOff, MonitorUp, Pin, PinOff } from "lucide-react";
import { screenKey, useOffice } from "@/lib/store";

// One video tile per camera and per screen share you can see right now. The
// small row over the map and the big meeting view both draw this same list.

export interface TileInfo {
  key: string; // "me", "me:screen", "<id>" or "<id>:screen"
  name: string;
  avatar: string;
  stream: MediaStream | null;
  kind: "cam" | "screen";
  mine: boolean;
  mic: boolean;
  speaking: boolean;
  stage: boolean;
  personId: string; // whose tile ("me" for mine): for raised hands and reactions
  hand: number; // place in the raised-hands queue, 0 if down
  stuck?: boolean; // the call with them couldn't connect
}

const EMOJI: Record<string, string> = { wave: "👋", heart: "❤️", coffee: "☕", party: "🎉", clap: "👏", thumbs: "👍", laugh: "😂", wow: "😮" };

export function useTiles(): TileInfo[] {
  const nearby = useOffice((s) => s.nearby);
  const people = useOffice((s) => s.people);
  const me = useOffice((s) => s.me);
  const local = useOffice((s) => s.local);
  const localScreen = useOffice((s) => s.localScreen);
  const cam = useOffice((s) => s.cam);
  const mic = useOffice((s) => s.mic);
  const streams = useOffice((s) => s.streams);
  const screens = useOffice((s) => s.screens);
  const stuck = useOffice((s) => s.stuck);
  const speaking = useOffice((s) => s.speaking);
  const voice = useOffice((s) => s.voice);
  const myHand = useOffice((s) => s.mine.hand);
  if (!me) return [];

  const lit = new Set(voice.spotlight);
  const audience = new Set(voice.audience ?? []); // you're spotlighted: the office listens, but isn't on your screen
  const near = nearby
    .filter((id) => !audience.has(id))
    .map((id) => people.find((p) => p.id === id))
    .filter((p) => !!p)
    .sort((a, b) => Number(lit.has(b.id)) - Number(lit.has(a.id))); // whoever is on stage comes first
  // raised hands in the order they went up
  const queue = [{ id: "me", hand: myHand }, ...near.map((p) => ({ id: p.id, hand: p.hand ?? 0 }))].filter((x) => x.hand).sort((a, b) => a.hand - b.hand).map((x) => x.id);
  const handOf = (id: string) => queue.indexOf(id) + 1;

  const out: TileInfo[] = [];
  // screen shares first: they are what everyone came to look at
  if (localScreen) out.push({ key: screenKey("me"), name: "Your screen", avatar: me.avatar, stream: localScreen, kind: "screen", mine: true, mic: true, speaking: false, stage: false, personId: "me", hand: 0 });
  for (const p of near) {
    if (p.screen && screens[p.id]) out.push({ key: screenKey(p.id), name: `${p.name}'s screen`, avatar: p.avatar, stream: screens[p.id], kind: "screen", mine: false, mic: true, speaking: false, stage: false, personId: p.id, hand: 0 });
  }
  out.push({ key: "me", name: "You", avatar: me.avatar, stream: cam ? local : null, kind: "cam", mine: true, mic, speaking: !!speaking.me, stage: voice.onStage, personId: "me", hand: handOf("me") });
  for (const p of near) {
    out.push({ key: p.id, name: p.name, avatar: p.avatar, stream: p.cam && !stuck[p.id] ? streams[p.id] ?? null : null, kind: "cam", mine: false, mic: !!p.mic, speaking: !!speaking[p.id], stage: lit.has(p.id), personId: p.id, hand: handOf(p.id), stuck: !!stuck[p.id] });
  }
  return out;
}

export function Tile({ t, className, onPin, pinned, big }: { t: TileInfo; className?: string; onPin?: () => void; pinned?: boolean; big?: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (v.current && v.current.srcObject !== t.stream) v.current.srcObject = t.stream;
  }, [t.stream]);
  const screen = t.kind === "screen";
  const emote = useOffice((s) => (screen ? undefined : s.tileEmotes[t.personId === "me" ? s.me?.id ?? "" : t.personId]));
  return (
    <div
      onDoubleClick={onPin}
      className={clsx(
        "group/tile relative shrink-0 overflow-hidden rounded-xl shadow-float ring-2 transition",
        screen ? "bg-black" : "bg-[#2a2d3a]",
        t.speaking ? "ring-ok" : t.stage ? "ring-amber" : "ring-transparent",
        className,
      )}
    >
      {t.stream ? (
        // our own audio plays elsewhere; tiles are always muted
        <video ref={v} autoPlay playsInline muted className={clsx("size-full", screen ? "object-contain" : "object-cover", t.mine && !screen && "-scale-x-100")} />
      ) : (
        <div className="grid size-full place-items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={t.avatar} alt="" className={clsx("pixel rounded-xl bg-white/10 object-cover object-top", big ? "size-24" : "size-12")} />
        </div>
      )}
      {emote && (
        <span key={emote.id} className="pointer-events-none absolute inset-0 z-20 grid animate-pop place-items-center" aria-hidden>
          <span className={clsx("drop-shadow-lg", big ? "text-[64px]" : "text-[34px]")}>{EMOJI[emote.e] ?? "✨"}</span>
        </span>
      )}
      {!!t.hand && (
        <span className="absolute top-1.5 right-1.5 z-10 flex items-center gap-0.5 rounded-md bg-amber px-1.5 py-0.5 text-[10.5px] font-bold text-black group-hover/tile:right-10" title="Hand raised">
          <Hand size={11} /> {t.hand}
        </span>
      )}
      {t.stage && (
        <span className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1 rounded-md bg-amber px-1.5 py-0.5 text-[10.5px] font-bold text-black">
          <Megaphone size={10} /> On stage
        </span>
      )}
      {onPin && (
        <button
          onClick={onPin}
          title={pinned ? "Unpin" : "Pin to the main view"}
          aria-label={pinned ? "Unpin" : "Pin to the main view"}
          aria-pressed={!!pinned}
          className={clsx(
            "absolute top-1.5 right-1.5 z-10 grid size-7 place-items-center rounded-lg bg-black/55 text-white transition hover:bg-black/75",
            pinned ? "opacity-100" : "opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100",
          )}
        >
          {pinned ? <PinOff size={14} /> : <Pin size={14} />}
        </button>
      )}
      <div className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1">
        <span className="flex min-w-0 items-center gap-1 truncate rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold text-white">
          {screen && <MonitorUp size={11} className="shrink-0" />}
          <span className="truncate">{t.name}</span>
        </span>
        {t.stuck && (
          <span className="shrink-0 rounded-md bg-danger/90 px-1.5 py-0.5 text-[10.5px] font-semibold text-white" title="Your networks block direct calls. The office needs a TURN relay.">
            Can&apos;t connect
          </span>
        )}
        {!screen && !t.mic && (
          <span className="grid size-5 shrink-0 place-items-center rounded-md bg-danger/90 text-white">
            <MicOff size={11} />
          </span>
        )}
      </div>
    </div>
  );
}
