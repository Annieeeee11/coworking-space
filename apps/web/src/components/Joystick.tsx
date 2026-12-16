"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useOffice } from "@/lib/store";

// A thumb stick for touch screens. Drag the knob to walk; a small push walks
// slowly. Letting go stops. Tapping the map still walks there as before.

const R = 44; // how far the knob travels, px
const DEAD = 0.18; // ignore tiny wobbles

const coarse = () => window.matchMedia("(pointer: coarse)").matches;
const subscribe = (cb: () => void) => {
  const m = window.matchMedia("(pointer: coarse)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

export function Joystick() {
  const touch = useSyncExternalStore(subscribe, coarse, () => false);
  const joined = useOffice((s) => !!s.me);
  const blocked = useOffice((s) => s.meeting || s.joinOpen);
  if (!touch || !joined || blocked) return null;
  return <Stick />;
}

function Stick() {
  const game = useOffice((s) => s.game);
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);

  useEffect(() => () => game?.setStick(0, 0), [game]); // never leave it pushed

  const move = (e: React.PointerEvent) => {
    const b = base.current?.getBoundingClientRect();
    if (!b) return;
    let dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
    setKnob({ x: dx, y: dy });
    const m = Math.min(1, d / R);
    game?.setStick(m < DEAD ? 0 : dx / R, m < DEAD ? 0 : dy / R);
  };
  const end = () => {
    active.current = null;
    setKnob({ x: 0, y: 0 });
    game?.setStick(0, 0);
  };

  return (
    <div
      ref={base}
      role="group"
      aria-label="Walk: drag to move"
      className="absolute bottom-[96px] left-4 z-20 grid size-[120px] touch-none place-items-center rounded-full border border-white/15 bg-black/25 shadow-float backdrop-blur-sm select-none"
      onPointerDown={(e) => {
        if (active.current !== null) return;
        active.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => e.pointerId === active.current && move(e)}
      onPointerUp={(e) => e.pointerId === active.current && end()}
      onPointerCancel={(e) => e.pointerId === active.current && end()}
      onLostPointerCapture={(e) => e.pointerId === active.current && end()}
    >
      <div
        className="size-[52px] rounded-full border border-white/30 bg-white/80 shadow-lg transition-transform duration-75"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
    </div>
  );
}
