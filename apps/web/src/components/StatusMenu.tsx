"use client";

import clsx from "clsx";
import { useEffect, useRef } from "react";
import { Check, Palette } from "lucide-react";
import { STATUS, useOffice } from "@/lib/store";
import type { Status } from "@/lib/types";
import { StatusDot } from "./ui";

export function StatusMenu({ onClose, className }: { onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const me = useOffice((s) => s.me);
  const game = useOffice((s) => s.game);

  useEffect(() => {
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    setTimeout(() => window.addEventListener("pointerdown", away), 0);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);

  return (
    <div ref={ref} className={clsx("absolute z-50 w-60 animate-pop rounded-2xl border border-line bg-raised p-1.5 shadow-2xl", className)}>
      <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-bold tracking-wider text-faint uppercase">Your status</div>
      {(Object.keys(STATUS) as Status[]).map((s) => (
        <button
          key={s}
          onClick={() => {
            game?.setStatus(s);
            onClose();
          }}
          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-hover"
        >
          <StatusDot status={s} />
          <span className="flex-1">
            <span className="block text-[13px] font-semibold">{STATUS[s].label}</span>
            <span className="block text-[11.5px] text-dim">{STATUS[s].hint}</span>
          </span>
          {me?.status === s && <Check size={15} className="text-accent" />}
        </button>
      ))}
      <div className="my-1 h-px bg-line" />
      <button
        onClick={() => {
          useOffice.setState({ joinOpen: true });
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold hover:bg-hover"
      >
        <Palette size={15} className="text-dim" /> Change name or look
      </button>
    </div>
  );
}
