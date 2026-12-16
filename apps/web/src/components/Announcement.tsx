"use client";

import { Megaphone, X } from "lucide-react";
import { useOffice } from "@/lib/store";
import { Button } from "./ui";

// Banners across the top for everyone: an admin's announcement (for 20s), and
// who is spotlighted right now.
export function Announcement() {
  const a = useOffice((s) => s.announcement);
  // names as one string, so the selector returns the same value until it changes
  const litNames = useOffice((s) => s.people.filter((p) => p.spot && p.id !== s.me?.id).map((p) => p.name).join("\n"));
  const meLit = useOffice((s) => s.mine.spot);
  const lit = litNames ? litNames.split("\n") : [];
  if (!a && !lit.length && !meLit) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-14 z-30 flex flex-col items-center gap-2 px-3">
      {a && (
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
      )}
      {(lit.length > 0 || meLit) && <SpotlightBar names={lit} meLit={meLit} />}
    </div>
  );
}

function SpotlightBar({ names, meLit }: { names: string[]; meLit: boolean }) {
  const game = useOffice((s) => s.game);
  const others = names.join(", ");
  return (
    <div role="status" className="pointer-events-auto flex max-w-[560px] animate-pop items-center gap-2 rounded-full border border-accent/40 bg-panel py-1.5 pr-1.5 pl-3.5 text-[13px] shadow-float">
      <span aria-hidden>📣</span>
      <span className="min-w-0 truncate">
        {meLit ? (
          <><b>You&apos;re spotlighted</b>: everyone in the office hears you{others ? `, with ${others}` : ""}</>
        ) : (
          <><b>{others}</b> {names.length === 1 ? "is" : "are"} spotlighted: everyone hears them</>
        )}
      </span>
      {meLit && (
        <Button variant="soft" className="h-7 shrink-0 rounded-full px-3 text-[12px]" onClick={() => game?.endSpotlight()}>
          End
        </Button>
      )}
    </div>
  );
}
