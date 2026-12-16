"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { useOffice } from "@/lib/store";
import { Button, Kbd } from "./ui";

const ROWS: [string[], string][] = [
  [["W", "A", "S", "D"], "Walk (or the arrow keys)"],
  [["Click"], "Walk to a spot, or pick an agent"],
  [["⌘", "K"], "Find people, agents and places"],
  [["+", "−"], "Zoom the map (or pinch on a trackpad)"],
  [["Scroll"], "Look around the map with two fingers or the wheel"],
  [["Enter"], "Message the agent you picked"],
  [["T"], "Open chat"],
  [["P"], "People and rooms"],
  [["G"], "Agents list"],
  [["V"], "Meeting view: everyone's video and screens, big"],
  [["H"], "Raise or lower your hand"],
  [["1", "…", "8"], "Wave, heart, coffee, party, clap, thumbs up, laugh, wow"],
  [["M"], "Sound on or off"],
  [["Esc"], "Close the card, or leave a text box"],
];

const TIPS = [
  ["🎙️", "Turn on your mic or camera in the bar below. People near you, or in the same room, hear and see you. Voices get quieter as you walk away."],
  ["📢", "In Town hall, stand on the stage and everyone in the room hears you."],
  ["🖥️", "Share your screen from the bar below. People you can hear see it; press V for the big view, double-click to pin."],
  ["🚪", "Walk into a room to join its private chat and call. Leave it to go back to the office chat."],
  ["🪑", "You get your own desk on the team floor, with your name on it. ⌘K → Your desk walks you back."],
  ["🤖", "Click any agent to see what it's doing. If it's yours, type in its card and you'll walk over to tell it."],
  ["👋", "In People, hover over someone to wave, send a direct message or walk to them."],
  ["🎯", "Set your status to Focus to block calls from people walking by and mute pop-ups. Meeting rooms still connect."],
  ["💬", "In chat, type @ to mention someone, and hover a message to react."],
  ["✋", "In a meeting, raise your hand (H): everyone sees the order hands went up. Rooms have a timer in the pill above the bar."],
  ["🤖", "Have AI agents on your computer? Agents (G) → Bring your AI agents gives you the one command that brings them in."],
  ["🚫", "Someone bothering you? Their ⋯ menu in People has Block: you stop seeing their messages and hearing them."],
];

export function HelpDialog() {
  const open = useOffice((s) => s.helpOpen);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && useOffice.setState({ helpOpen: false });
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;
  const close = () => useOffice.setState({ helpOpen: false });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onClick={close}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-[640px] animate-pop overflow-y-auto rounded-3xl border border-line bg-panel p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-[20px] font-bold tracking-tight">How the office works</h2>
            <p className="mt-1 text-[13.5px] text-dim">Everything is a click or a key away.</p>
          </div>
          <button onClick={close} aria-label="Close" className="rounded-lg p-1.5 text-dim hover:bg-hover hover:text-fg">
            <X size={18} />
          </button>
        </div>
        <div className="mt-5 grid gap-5 min-[620px]:grid-cols-2">
          <ul className="space-y-2.5">
            {ROWS.map(([keys, what]) => (
              <li key={what} className="flex items-center justify-between gap-3 text-[13px]">
                <span className="text-dim">{what}</span>
                <span className="flex shrink-0 gap-1">
                  {keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <ul className="space-y-3">
            {TIPS.map(([icon, text]) => (
              <li key={text} className="flex gap-3 rounded-xl bg-raised/60 p-3 text-[13px] leading-snug">
                <span className="text-lg">{icon}</span>
                <span className="text-fg/90">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <Button className="mt-6 h-11 w-full text-[14px]" onClick={close}>
          Got it
        </Button>
      </div>
    </div>
  );
}
