"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { PlushButton } from "./plush/plush-button";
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

/**
 * The app's button. Primary and soft are felt from the plush library: violet
 * and oat, or `tint` (a side pane's colour) with white thread. Ghost stays a
 * plain text button, for quiet actions like Cancel.
 */
export function Button({ variant = "primary", tint, className, style, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "soft"; tint?: string }) {
  if (variant === "ghost")
    return (
      <button
        type="button"
        className={clsx(
          "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold text-dim transition hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40",
          className,
        )}
        style={style}
        {...rest}
      />
    );
  const colour = tint ?? (variant === "primary" ? "var(--color-accent)" : undefined);
  return (
    <PlushButton
      size="sm"
      shape="rounded"
      className={clsx("h-9 gap-1.5 px-4 text-[13px] [&_svg]:size-3.5", className)}
      style={{ ...(colour && { "--plush-button-color": colour, "--plush-button-ink": "#fff" }), ...style } as CSSProperties}
      {...rest}
    />
  );
}

/** A felt close button: an oat plush square with the X stitched on. */
export function CloseButton({ onClick, label = "Close", small, className }: { onClick: () => void; label?: string; small?: boolean; className?: string }) {
  return (
    <Button variant="soft" onClick={onClick} aria-label={label} title={label} className={clsx(small ? "size-8" : "size-9", "shrink-0 px-0", className)}>
      <X size={small ? 15 : 17} />
    </Button>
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

export type StackPerson = { id: string; name: string; avatar?: string; color?: string; status?: Status; talking?: boolean };

export const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "") // "host (you)" → "host"
    .split(/\s+/)
    .map((w) => w.match(/[\p{L}\p{N}]/u)?.[0] ?? "")
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";

/**
 * A few faces in a row, then "+N". "row" sits them side by side with a small
 * overlap; "stack" overlaps them tightly. Each shows its status dot, or a "•••"
 * badge while they talk. `ring` is the colour behind the stack (a Tailwind ring
 * class), so the cut-out edges match it.
 */
export function AvatarStack({
  people,
  max = 4,
  size = 28,
  variant = "row",
  ring = "ring-panel",
  className,
}: {
  people: StackPerson[];
  max?: number;
  size?: number;
  variant?: "row" | "stack";
  ring?: string;
  className?: string;
}) {
  if (!people.length) return null;
  const shown = people.slice(0, people.length > max ? max - 1 : max);
  const more = people.length - shown.length;
  const overlap = Math.round(size * (variant === "stack" ? 0.32 : 0.1));
  const dot = Math.max(8, Math.round(size * 0.32));
  const names = people.map((p) => p.name);
  const label = names.length > shown.length ? `${shown.map((p) => p.name).join(", ")} and ${more} more` : names.join(", ");
  const circle = clsx("relative grid shrink-0 place-items-center rounded-full ring-2", ring);

  return (
    <span role="img" aria-label={label} className={clsx("flex items-center", className)}>
      {shown.map((p, i) => (
        <span key={p.id} title={p.name} className={circle} style={{ width: size, height: size, marginLeft: i ? -overlap : 0, zIndex: shown.length - i + 1 }}>
          <span className="grid size-full place-items-center overflow-hidden rounded-full bg-raised" style={!p.avatar && p.color ? { background: p.color } : undefined}>
            {p.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.avatar} alt="" className="pixel size-full object-cover object-top" draggable={false} />
            ) : (
              <span className={clsx("font-semibold", p.color ? "text-white" : "text-dim")} style={{ fontSize: Math.round(size * 0.38) }}>
                {initials(p.name)}
              </span>
            )}
          </span>
          {p.talking ? (
            <span
              title={`${p.name} is talking`}
              className={clsx("absolute -right-1 -bottom-0.5 flex items-center justify-center gap-[2px] rounded-full bg-fg ring-2", ring)}
              style={{ height: dot + 2, paddingInline: Math.round(dot / 3) }}
            >
              {[0, 1, 2].map((d) => (
                <span key={d} className="size-[3px] rounded-full bg-panel motion-safe:animate-talk" style={{ animationDelay: `${d * 0.18}s` }} />
              ))}
            </span>
          ) : (
            p.status && (
              <span
                title={STATUS[p.status].label}
                className={clsx("absolute right-0 bottom-0 rounded-full ring-2", ring)}
                style={{ width: dot, height: dot, background: STATUS[p.status].color, transform: "translate(15%, 15%)" }}
              />
            )
          )}
        </span>
      ))}
      {more > 0 && (
        <span
          className={clsx(circle, "bg-hover leading-none font-semibold text-dim tabular-nums")}
          // tucked under the last face like the others, with the count centred in the part you can see
          style={{ width: size, height: size, marginLeft: -overlap, paddingLeft: overlap, zIndex: 1, fontSize: Math.round(size * (more > 9 ? 0.34 : 0.4)) }}
        >
          +{more > 99 ? 99 : more}
        </span>
      )}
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

/** GitHub's mark, for sign-in buttons. */
export function GithubMark({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
