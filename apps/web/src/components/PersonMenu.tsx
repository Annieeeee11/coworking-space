"use client";

import clsx from "clsx";
import { useEffect, useRef } from "react";
import { Ban, BellRing, Footprints, Hand, LogOut, Megaphone, Mic, MicOff } from "lucide-react";
import { blockPerson, toast, useOffice } from "@/lib/store";
import type { Person } from "@/lib/types";

// More things to do with someone: follow, ask over, block; and for admins,
// spotlight them to the whole office, mute, lower their hand, or remove them
// for a while.
export function PersonMenu({ p, onClose, className }: { p: Person; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const game = useOffice((s) => s.game);
  const admin = useOffice((s) => s.admin);
  const following = useOffice((s) => s.following?.id === p.id);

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

  const run = (f: () => void) => () => { f(); onClose(); };
  const canModerate = admin && !p.admin;

  return (
    <div ref={ref} role="menu" className={clsx("absolute z-50 w-56 animate-pop rounded-2xl border border-line bg-raised p-1.5 shadow-2xl", className)}>
      <Item icon={<Footprints size={15} />} onClick={run(() => game?.follow(following ? null : p.id))}>{following ? "Stop following" : "Follow"}</Item>
      <Item icon={<BellRing size={15} />} onClick={run(() => game?.summon(p.id) && toast({ kind: "success", title: `Asked ${p.name} to come over` }, 2500, false))}>Ask to come over</Item>
      <Item icon={<Ban size={15} />} onClick={run(() => blockPerson(p))}>Block</Item>
      {admin && <div className="px-2.5 pt-2 pb-1 text-[11px] font-bold tracking-wider text-faint uppercase">Admin</div>}
      {admin && !p.muted && (
        <Item icon={<Megaphone size={15} />} onClick={run(() => game?.mod(p.spot ? "unspotlight" : "spotlight", { to: p.id }))}>
          {p.spot ? "End spotlight" : "Spotlight to everyone"}
        </Item>
      )}
      {canModerate && (
        <>
          {p.muted ? (
            <Item icon={<Mic size={15} />} onClick={run(() => game?.mod("unmute", { to: p.id }))}>Unmute</Item>
          ) : (
            <Item icon={<MicOff size={15} />} onClick={run(() => game?.mod("mute", { to: p.id }))}>Mute (no mic, no chat)</Item>
          )}
          {!!p.hand && <Item icon={<Hand size={15} />} onClick={run(() => game?.mod("lowerHand", { to: p.id }))}>Lower their hand</Item>}
          <Item danger icon={<LogOut size={15} />} onClick={run(() => game?.mod("kick", { to: p.id }))}>Remove for 10 minutes</Item>
        </>
      )}
    </div>
  );
}

function Item({ icon, danger, onClick, children }: { icon: React.ReactNode; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button role="menuitem" onClick={onClick} className={clsx("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium transition hover:bg-hover", danger ? "text-danger" : "text-fg")}>
      <span className={danger ? "text-danger" : "text-dim"}>{icon}</span>
      {children}
    </button>
  );
}
