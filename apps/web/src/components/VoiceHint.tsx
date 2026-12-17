"use client";

import { useEffect, useRef, useState } from "react";
import { DoorOpen, Footprints, Lock, LockOpen, Megaphone, MoonStar, Timer } from "lucide-react";
import { toast, useOffice } from "@/lib/store";

// Pills above the dock that say what's going on with you right now: who
// you're following, the room you're in (and its lock), and why you can or
// can't hear people.
export function VoiceHint() {
  const me = useOffice((s) => s.me);
  if (!me) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[84px] z-20 flex flex-col items-center gap-1.5 px-3">
      <FollowPill />
      <TimerPill />
      <RoomPill />
      <VoicePill />
    </div>
  );
}

type Action = { label: string; run: () => void } | null;

function Pill({ icon, text, action, tone = "text-[#a78bfa]", extra }: { icon: React.ReactNode; text: string; action: Action; tone?: string; extra?: React.ReactNode }) {
  return (
    <div role="status" className="pointer-events-auto relative flex max-w-full items-center gap-2 rounded-full border border-line bg-panel/95 py-1 pr-1 pl-3 text-[12.5px] font-medium shadow-float backdrop-blur">
      <span className={tone}>{icon}</span>
      <span className="truncate">{text}</span>
      {extra}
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

// Inside a room: start a timer, and lock the room if it can be locked.
function RoomPill() {
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room) : undefined));
  const locked = useOffice((s) => !!(s.me?.room && s.locks[s.me.room]));
  const timing = useOffice((s) => !!s.timer);
  const game = useOffice((s) => s.game);
  if (!room) return null;
  const timer = timing ? null : <TimerButton />;
  if (!room.lockable) return <Pill icon={<DoorOpen size={14} />} tone="text-dim" text={room.name} action={null} extra={timer} />;
  return locked ? (
    <Pill icon={<Lock size={14} />} tone="text-[#f2b544]" text={`${room.name} is locked: others knock to come in`} action={{ label: "Unlock", run: () => game?.lockRoom(false) }} extra={timer} />
  ) : (
    <Pill icon={<LockOpen size={14} />} tone="text-dim" text={`${room.name} is open`} action={{ label: "Lock room", run: () => game?.lockRoom(true) }} extra={timer} />
  );
}

const PRESETS = [5, 10, 15, 25, 45];

// pick a length; everyone in the room sees the countdown
function TimerButton() {
  const game = useOffice((s) => s.game);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <span ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} title="Start a timer for this room" className="flex shrink-0 items-center gap-1 rounded-full bg-raised px-2.5 py-0.5 text-[12px] font-semibold hover:bg-hover">
        <Timer size={13} /> Timer
      </button>
      {open && (
        <span className="absolute bottom-8 left-1/2 flex -translate-x-1/2 gap-1 rounded-xl border border-line bg-raised p-1 shadow-float">
          {PRESETS.map((m) => (
            <button key={m} onClick={() => { game?.startTimer(m * 60); setOpen(false); }} className="rounded-lg px-2 py-1 text-[12px] font-semibold whitespace-nowrap hover:bg-hover">
              {m} min
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

const mmss = (ms: number) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

// the room's countdown; at zero everyone in the room gets a nudge
function TimerPill() {
  const timer = useOffice((s) => s.timer);
  const game = useOffice((s) => s.game);
  // only whoever started it (or an admin) can stop it early; the office says so too
  const mayStop = useOffice((s) => !!s.timer && (s.admin || !s.timer.byId || s.timer.byId === s.me?.id || s.timer.by === s.me?.name));
  const [now, setNow] = useState(() => Date.now());
  const done = useRef<number | null>(null);
  useEffect(() => {
    if (!timer) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [timer]);
  const left = timer ? timer.end - now : 0;
  useEffect(() => {
    if (timer && left <= 0 && done.current !== timer.end) {
      done.current = timer.end;
      toast({ title: "⏱ Time's up", body: timer.by ? `${timer.by}'s timer finished.` : undefined }, 6000, false);
    }
  }, [timer, left]);
  if (!timer) return null;
  if (left <= 0) return <Pill icon={<Timer size={14} />} tone="text-danger" text="Time's up" action={{ label: "Clear", run: () => game?.startTimer(0) }} />;
  return (
    <Pill
      icon={<Timer size={14} />}
      tone={left < 60_000 ? "text-danger" : "text-accent"}
      text={`${mmss(left)} left${timer.by ? ` · ${timer.by}'s timer` : ""}`}
      action={mayStop ? { label: "Stop", run: () => game?.startTimer(0) } : null}
    />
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
