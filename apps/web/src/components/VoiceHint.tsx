"use client";

import { Footprints, Lock, LockOpen, Megaphone, MoonStar } from "lucide-react";
import { useOffice } from "@/lib/store";

// Pills above the dock that say what's going on with you right now: who
// you're following, the room you're in (and its lock), and why you can or
// can't hear people.
export function VoiceHint() {
  const me = useOffice((s) => s.me);
  if (!me) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[84px] z-20 flex flex-col items-center gap-1.5 px-3">
      <FollowPill />
      <RoomPill />
      <VoicePill />
    </div>
  );
}

type Action = { label: string; run: () => void } | null;

function Pill({ icon, text, action, tone = "text-[#a78bfa]" }: { icon: React.ReactNode; text: string; action: Action; tone?: string }) {
  return (
    <div role="status" className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-line bg-panel/95 py-1 pr-1 pl-3 text-[12.5px] font-medium shadow-float backdrop-blur">
      <span className={tone}>{icon}</span>
      <span className="truncate">{text}</span>
      {action ? (
        <button onClick={action.run} className="shrink-0 rounded-full bg-raised px-2.5 py-0.5 text-[12px] font-semibold hover:bg-hover">
          {action.label}
        </button>
      ) : (
        <span className="w-2" />
      )}
    </div>
  );
}

function FollowPill() {
  const following = useOffice((s) => s.following);
  const game = useOffice((s) => s.game);
  if (!following) return null;
  return <Pill icon={<Footprints size={14} />} tone="text-accent" text={`Following ${following.name}`} action={{ label: "Stop", run: () => game?.follow(null) }} />;
}

// Inside a room that can be locked: lock it, or say who locked it.
function RoomPill() {
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room) : undefined));
  const locked = useOffice((s) => !!(s.me?.room && s.locks[s.me.room]));
  const game = useOffice((s) => s.game);
  if (!room?.lockable) return null;
  return locked ? (
    <Pill icon={<Lock size={14} />} tone="text-[#f2b544]" text={`${room.name} is locked: others knock to come in`} action={{ label: "Unlock", run: () => game?.lockRoom(false) }} />
  ) : (
    <Pill icon={<LockOpen size={14} />} tone="text-dim" text={`${room.name} is open`} action={{ label: "Lock room", run: () => game?.lockRoom(true) }} />
  );
}

function VoicePill() {
  const me = useOffice((s) => s.me);
  const voice = useOffice((s) => s.voice);
  const people = useOffice((s) => s.people);
  const game = useOffice((s) => s.game);
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name ?? "" : ""));
  if (!me) return null;

  let icon: React.ReactNode, text: string, action: Action = null;
  if (voice.onStage) {
    icon = <Megaphone size={14} />;
    text = `You're on stage: everyone in ${room || "the room"} hears you`;
  } else if (me.status === "focus") {
    if (!voice.blocked.length) return null;
    icon = <MoonStar size={14} />;
    text = voice.blocked.length === 1 ? `Focus is on: ${nameOf(people, voice.blocked[0])} can't hear you` : `Focus is on: ${voice.blocked.length} people nearby can't hear you`;
    action = { label: "Turn off", run: () => game?.setStatus("active") };
  } else if (voice.blocked.length) {
    const first = voice.blocked[0];
    icon = <MoonStar size={14} />;
    text = voice.blocked.length === 1 ? `${nameOf(people, first)} is in Focus, so you can't hear each other` : `${voice.blocked.length} people nearby are in Focus`;
    if (voice.blocked.length === 1) action = { label: "Wave", run: () => game?.wave(first) };
  } else return null;

  return <Pill icon={icon} text={text} action={action} />;
}

const nameOf = (people: { id: string; name: string }[], id: string) => people.find((p) => p.id === id)?.name ?? "Someone";
