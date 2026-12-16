"use client";

import clsx from "clsx";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { PlushFur } from "./plush/plush";
import { FELT, FeltLayer } from "./felt";

export type SelectOption<T extends string> = { value: T; label: string; icon?: ReactNode };

/**
 * A dropdown that looks the same in every browser, in place of a native
 * <select>. The list floats over everything (fixed position), so a scrolling
 * dialog doesn't clip it, and it opens upwards when there's no room below.
 * Keys: arrows, Home/End, Enter or Space to pick, Escape to close, or type
 * the first letters of an option.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
  plush = false,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  /** read out by screen readers, e.g. "Microphone" */
  label: string;
  className?: string;
  /** a felt button from the plush library, matching the plush switch and buttons */
  plush?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const current = options.find((o) => o.value === value) ?? options[0];

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const hide = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  const pick = (i: number) => {
    const o = options[i];
    if (o && o.value !== value) onChange(o.value);
    hide();
  };

  // place the list under the button (or above it), right edges lined up
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = button.current!.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
      const up = below < 200 && above > below;
      const width = Math.max(r.width, 180);
      const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
      setPos(up ? { left, width, bottom: window.innerHeight - r.top + 6, maxHeight: above } : { left, width, top: r.bottom + 6, maxHeight: below });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  // close on a click outside or when the page behind scrolls
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("scroll", away, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("scroll", away, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onKey = (e: KeyboardEvent) => {
    const k = e.key;
    if (!open) {
      if (k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " ") {
        e.preventDefault();
        show();
      }
      return;
    }
    const last = options.length - 1;
    if (k === "Escape" || k === "Tab") {
      if (k === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // close the list, not the dialog it sits in
      }
      hide(k === "Escape");
    } else if (k === "ArrowDown") setActive((i) => Math.min(last, i + 1));
    else if (k === "ArrowUp") setActive((i) => Math.max(0, i - 1));
    else if (k === "Home") setActive(0);
    else if (k === "End") setActive(last);
    else if (k === "Enter" || k === " ") pick(active);
    else if (k.length === 1) {
      const now = Date.now(), t = typed.current;
      t.text = (now - t.at > 700 ? "" : t.text) + k.toLowerCase();
      t.at = now;
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(t.text));
      if (i >= 0) setActive(i);
      return;
    } else return;
    e.preventDefault();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onKey}
        className={clsx(
          "flex h-9 max-w-full min-w-0 items-center gap-2 rounded-xl pr-2.5 pl-3 text-[13px]",
          plush
            ? // the plush button's oat fur and thread; puffs under the pointer like it
              "relative isolate font-bold text-[oklch(0.27_0.02_60)] [--plush-color:oklch(0.89_0.05_75)] transition-[scale] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] outline-none hover:scale-[1.03] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none motion-reduce:hover:scale-100"
            : clsx("border border-line bg-panel font-medium transition hover:bg-hover focus-visible:border-accent/60 focus-visible:outline-none", open && "bg-hover"),
          className,
        )}
      >
        {plush && <PlushFur />}
        {current?.icon && <span className={clsx("shrink-0", !plush && "text-dim")}>{current.icon}</span>}
        <span className="min-w-0 truncate">{current?.label}</span>
        <ChevronDown size={15} strokeWidth={plush ? 2.5 : 2} className={clsx("ml-auto shrink-0 transition-transform", !plush && "text-dim", open && "rotate-180")} />
      </button>
      {open && pos && (
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-label={label}
          style={{ left: pos.left, width: "max-content", minWidth: pos.width, maxWidth: `min(420px, calc(100vw - 16px))`, top: pos.top, bottom: pos.bottom, maxHeight: Math.min(320, pos.maxHeight) }}
          className={clsx(FELT, "fixed z-[70] flex animate-pop flex-col rounded-2xl")}
        >
          <FeltLayer />
          {/* the felt can't scroll, so the options scroll inside it */}
          <div className="min-h-0 overflow-y-auto p-1.5">
          {options.map((o, i) => {
            const on = o.value === value;
            return (
              <div
                key={o.value}
                id={`${id}-${i}`}
                data-i={i}
                role="option"
                aria-selected={on}
                onPointerEnter={() => setActive(i)}
                onClick={() => pick(i)}
                className={clsx("flex cursor-default items-center gap-2.5 rounded-lg py-2 pr-3 pl-2 text-[13px]", i === active && "bg-fg/10", on ? "font-semibold" : "text-fg")}
              >
                <Check size={15} className={clsx("shrink-0 text-accent", !on && "invisible")} />
                {o.icon && <span className="shrink-0 text-dim">{o.icon}</span>}
                <span className="min-w-0 truncate">{o.label}</span>
              </div>
            );
          })}
          </div>
        </div>
      )}
    </>
  );
}
