"use client";

import { Megaphone, MoonStar } from "lucide-react";
import { useOffice } from "@/lib/store";

// One line above the dock that explains why you can or can't hear people:
// you're on a stage, you're in Focus, or someone close by is.
export function VoiceHint() {
  const me = useOffice((s) => s.me);
  const voice = useOffice((s) => s.voice);
  const people = useOffice((s) => s.people);
  const game = useOffice((s) => s.game);
  const room = useOffice((s) => (s.me?.room ? s.rooms.find((r) => r.id === s.me?.room)?.name ?? "" : ""));
  if (!me) return null;

  let icon: React.ReactNode, text: string, action: { label: string; run: () => void } | null = null;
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

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[84px] z-20 flex justify-center px-3">
      <div role="status" className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-line bg-panel/95 py-1 pr-1 pl-3 text-[12.5px] font-medium shadow-float backdrop-blur">
        <span className="text-[#a78bfa]">{icon}</span>
        <span className="truncate">{text}</span>
        {action ? (
          <button onClick={action.run} className="shrink-0 rounded-full bg-raised px-2.5 py-0.5 text-[12px] font-semibold hover:bg-hover">
            {action.label}
          </button>
        ) : (
          <span className="w-2" />
        )}
      </div>
    </div>
  );
}

const nameOf = (people: { id: string; name: string }[], id: string) => people.find((p) => p.id === id)?.name ?? "Someone";
