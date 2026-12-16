"use client";

import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { STATUS } from "@/lib/store";
import type { Status } from "@/lib/types";

export function IconButton({ label, active, className, children, badge, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; badge?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx(
        "relative grid size-9 place-items-center rounded-xl text-dim transition hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40",
        active && "bg-hover text-fg",
        className,
      )}
      {...rest}
    >
      {children}
      {!!badge && <Badge n={badge} className="absolute -top-1 -right-1" />}
    </button>
  );
}

export function Badge({ n, className }: { n: number; className?: string }) {
  return (
    <span className={clsx("min-w-[18px] rounded-full bg-danger px-1.5 text-center text-[10.5px] leading-[18px] font-bold text-white tabular-nums", className)}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function Button({ variant = "primary", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "soft" }) {
  return (
    <button
      type="button"
      className={clsx(
        "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40",
        variant === "primary" && "bg-accent text-white hover:bg-accent-strong",
        variant === "soft" && "bg-raised text-fg hover:bg-hover",
        variant === "ghost" && "text-dim hover:bg-hover hover:text-fg",
        className,
      )}
      {...rest}
    />
  );
}

export function Avatar({ src, size = 32, status, className, ring }: { src?: string; size?: number; status?: Status; className?: string; ring?: string }) {
  return (
    <span className={clsx("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      <span
        className="block size-full overflow-hidden rounded-[10px] bg-raised"
        style={ring ? { boxShadow: `0 0 0 2px ${ring}` } : undefined}
      >
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="pixel size-full object-cover object-top" draggable={false} />
        )}
      </span>
      {status && <StatusDot status={status} className="absolute -right-0.5 -bottom-0.5 ring-2 ring-panel" />}
    </span>
  );
}

export function StatusDot({ status, className }: { status: Status; className?: string }) {
  return <span title={STATUS[status].label} className={clsx("inline-block size-2.5 rounded-full", className)} style={{ background: STATUS[status].color }} />;
}

export function Pill({ children, color, className }: { children: ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={clsx("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", className)}
      style={color ? { color, background: `color-mix(in srgb, ${color} 16%, transparent)` } : undefined}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-fg">{children}</kbd>;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-1 pt-4 pb-2">
      <h3 className="text-[11px] font-bold tracking-wider text-faint uppercase">{children}</h3>
      {right}
    </div>
  );
}

export const AGENT_STATE: Record<string, { label: string; color: string }> = {
  wait: { label: "Needs you", color: "#f5b544" },
  blocked: { label: "Blocked", color: "#ff5c5c" },
  work: { label: "Working", color: "#3fdc6a" },
  idle: { label: "Idle", color: "#9096a8" },
  sleep: { label: "Asleep", color: "#7c83a8" },
};
export const agentState = (mode: string) => AGENT_STATE[mode] ?? AGENT_STATE.idle;
