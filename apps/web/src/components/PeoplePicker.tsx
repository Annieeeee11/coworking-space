"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import clsx from "clsx";
import { AvatarStack, initials } from "./ui";
import { FELT, FeltLayer } from "./felt";

export type PickItem = { id: string; name: string; sub?: string; avatar?: string; color?: string };

/**
 * Pick some people from a list. The button shows the faces you picked (or
 * `allLabel` when none are, which means everyone); the list under it has a
 * tick box for each.
 */
export function PeoplePicker({
  label,
  allLabel,
  items,
  selected,
  onChange,
  className,
}: {
  label: string;
  allLabel: string;
  items: PickItem[];
  selected: string[];
  onChange: (ids: string[]) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const picked = items.filter((i) => selected.includes(i.id));

  // closes on a click outside or Esc (focus goes back to the button)
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);

  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div ref={box} className={clsx("relative", className)}>
      <button
        ref={button}
        type="button"
        aria-label={`${label}: ${picked.length ? picked.map((p) => p.name).join(", ") : allLabel}`}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className={clsx("flex h-10 items-center gap-2 rounded-full border border-line bg-raised pr-3 text-[12.5px] font-semibold transition hover:bg-hover", picked.length ? "pl-1.5" : "pl-3.5")}
      >
        {picked.length ? <AvatarStack people={picked} size={28} max={3} ring="ring-raised" /> : <span>{allLabel}</span>}
        <ChevronDown size={15} className={clsx("text-dim transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div id={listId} role="group" aria-label={label} className={clsx(FELT, "absolute top-full left-0 z-30 mt-2 w-[min(300px,calc(100vw-32px))] animate-pop rounded-2xl p-1.5")}>
          <FeltLayer />
          <ul className="max-h-[min(320px,50dvh)] overflow-y-auto">
            {items.map((i) => {
              const on = selected.includes(i.id);
              return (
                <li key={i.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(i.id)}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-hover"
                  >
                    <Face item={i} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] leading-snug font-semibold">{i.name}</span>
                      {i.sub && <span className="block truncate text-[12px] leading-snug text-dim">{i.sub}</span>}
                    </span>
                    <span className={clsx("grid size-5 shrink-0 place-items-center rounded-md border transition", on ? "border-fg bg-fg text-panel" : "border-faint/60")}>
                      {on && <Check size={13} strokeWidth={3} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {picked.length > 0 && (
            <div className="mt-1 border-t border-line px-1 pt-1.5">
              <button type="button" onClick={() => onChange([])} className="h-8 w-full rounded-lg text-[12.5px] font-semibold text-dim transition hover:bg-hover hover:text-fg">
                Show {allLabel.toLowerCase()}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Face({ item }: { item: PickItem }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-hover" style={!item.avatar && item.color ? { background: item.color } : undefined}>
      {item.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.avatar} alt="" className="pixel size-full object-cover object-top" draggable={false} />
      ) : (
        <span className={clsx("text-[13px] font-semibold", item.color ? "text-white" : "text-dim")}>{initials(item.name)}</span>
      )}
    </span>
  );
}
