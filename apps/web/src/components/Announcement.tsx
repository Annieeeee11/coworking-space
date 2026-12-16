"use client";

import { Megaphone, X } from "lucide-react";
import { useOffice } from "@/lib/store";

// An admin's announcement: a banner across the top for everyone, for 20s.
export function Announcement() {
  const a = useOffice((s) => s.announcement);
  if (!a) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-14 z-30 flex justify-center px-3">
      <div role="alert" className="pointer-events-auto flex max-w-[560px] animate-pop items-start gap-2.5 rounded-2xl border border-amber/40 bg-panel px-4 py-3 shadow-float">
        <Megaphone size={18} className="mt-0.5 shrink-0 text-amber" />
        <div className="min-w-0 text-[13.5px] leading-snug">
          <div className="text-[11.5px] font-semibold text-dim">Announcement from {a.name}</div>
          <div className="break-words whitespace-pre-wrap">{a.text}</div>
        </div>
        <button onClick={() => useOffice.setState({ announcement: null })} aria-label="Dismiss" className="-mr-1 grid size-7 shrink-0 place-items-center rounded-lg text-dim hover:bg-hover hover:text-fg">
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
