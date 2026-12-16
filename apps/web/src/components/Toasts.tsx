"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, CircleX, Info, X } from "lucide-react";
import clsx from "clsx";
import { dismissToast, pauseToasts, useOffice, type Toast } from "@/lib/store";
import { Avatar } from "./ui";

const GAP = 8; // between toasts when they're spread out
const PEEK = 8; // how much of each one behind shows above the front one
const BEHIND = 2; // how many peek out behind it

// Pop-up notifications, top right. The newest sits in front with the older
// ones peeking out behind; point at them (or tab into them) and they spread
// into a list and wait while you read.
export function Toasts() {
  const toasts = useOffice((s) => s.toasts);
  const cardOpen = useOffice((s) => !!s.selectedId);
  const [open, setOpen] = useState(false);
  const [heights, setHeights] = useState<Record<number, number>>({});
  const box = useRef<HTMLDivElement>(null);

  const order = [...toasts].reverse(); // newest first
  const expanded = open && order.length > 1;
  const measure = useCallback((id: number, h: number) => setHeights((m) => (m[id] === h ? m : { ...m, [id]: h })), []);

  // nothing left to read: stop waiting (the pointer may never "leave" a list that vanished under it)
  if (!toasts.length && open) setOpen(false);
  useEffect(() => {
    if (!toasts.length) pauseToasts(false);
  }, [toasts.length]);
  useEffect(() => () => pauseToasts(false), []);

  const hover = (on: boolean) => {
    if (!on && box.current?.contains(document.activeElement)) return; // still tabbed in
    setOpen(on);
    pauseToasts(on);
  };

  const front = heights[order[0]?.id] ?? 64;
  const peek = Math.min(order.length - 1, BEHIND) * PEEK;
  // spread out, each sits below the ones before it
  const tops: number[] = [];
  for (let i = 0, y = 0; i < order.length; i++) {
    tops.push(y);
    y += (heights[order[i].id] ?? 64) + GAP;
  }
  const listHeight = order.length ? tops[order.length - 1] + (heights[order[order.length - 1].id] ?? 64) : 0;
  const placed = order.map((t, i) => ({ t, i, at: expanded ? tops[i] : peek - Math.min(i, BEHIND + 1) * PEEK }));
  const height = order.length === 0 ? 0 : expanded ? listHeight : peek + front;

  return (
    <div
      ref={box}
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      onPointerEnter={() => hover(true)}
      onPointerLeave={() => hover(false)}
      onFocus={() => hover(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && hover(false)}
      className={clsx(
        "absolute right-3 z-30 w-[min(360px,calc(100%-24px))] transition-[height] duration-300 ease-out",
        cardOpen ? "top-16 min-[900px]:top-auto min-[900px]:bottom-24" : "top-16",
        !order.length && "pointer-events-none",
      )}
      style={{ height }}
    >
      {placed.map(({ t, i, at }) => {
        const hidden = !expanded && i > BEHIND;
        const behind = !expanded && i > 0;
        return (
          <div
            key={t.id}
            aria-hidden={behind || undefined}
            className="absolute inset-x-0 top-0 origin-top transition-[transform,opacity,height] duration-300 ease-out"
            style={{
              zIndex: order.length - i,
              transform: `translateY(${at}px) scale(${behind ? 1 - Math.min(i, BEHIND + 1) * 0.05 : 1})`,
              opacity: hidden ? 0 : 1,
              height: behind ? front : heights[t.id],
              pointerEvents: hidden ? "none" : undefined,
            }}
          >
            <ToastCard t={t} depth={behind ? Math.min(i, BEHIND) : 0} onSize={measure} />
          </div>
        );
      })}
    </div>
  );
}

function ToastCard({ t, depth, onSize }: { t: Toast; depth: number; onSize: (id: number, h: number) => void }) {
  const quiet = depth > 0;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => onSize(t.id, el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [t.id, onSize]);

  return (
    <div className={clsx("h-full animate-pop overflow-hidden rounded-[20px] border border-line shadow-float transition-colors duration-300", ["bg-panel", "bg-raised", "bg-hover"][depth])}>
      {/* the ones behind show as blank cards, like a deck */}
      <div ref={ref} className={clsx("flex items-center gap-3 py-3 pr-2.5 pl-4 transition-opacity duration-200", quiet && "invisible opacity-0")}>
        {t.avatar ? <Avatar src={t.avatar} size={32} /> : <KindIcon kind={t.kind} />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] leading-snug font-semibold">{t.title}</div>
          {t.body && <div className="line-clamp-2 text-[12.5px] leading-snug text-dim">{t.body}</div>}
        </div>
        {t.action && (
          <button
            type="button"
            onClick={() => {
              t.action!.run();
              dismissToast(t.id);
            }}
            className="h-8 shrink-0 rounded-full bg-hover px-3.5 text-[12.5px] font-semibold whitespace-nowrap text-fg transition hover:bg-line"
          >
            {t.action.label}
          </button>
        )}
        <button type="button" onClick={() => dismissToast(t.id)} aria-label="Dismiss" className="grid size-8 shrink-0 place-items-center rounded-full text-faint transition hover:bg-hover hover:text-fg">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

function KindIcon({ kind = "info" }: { kind?: Toast["kind"] }) {
  const Icon = kind === "success" ? CircleCheck : kind === "error" ? CircleX : Info;
  return <Icon size={20} strokeWidth={1.75} aria-hidden className={clsx("shrink-0", kind === "success" ? "text-ok" : kind === "error" ? "text-danger" : "text-dim")} />;
}
