"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type PointerEvent } from "react";

// A felt switch: a fuzzy track and a pompom that rolls across when it flips.
// Everything is drawn once onto small canvases (seeded, so it looks the same
// every time); the motion is plain CSS. Colours come from --plush-switch-off,
// --plush-switch-on and --plush-switch-thumb, so a className can restyle it.

const SIZES = { sm: [46, 26], md: [62, 34], lg: [80, 44] } as const;
const OFF = "#8a8d96", ON = "#3f9a6b", THUMB = "#f4f1ea";
const PAD = 4; // room around the track and pompom for stray fibres

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Any CSS colour as [r, g, b], by letting the canvas parse it. */
function rgbOf(g: CanvasRenderingContext2D, color: string, fallback: string): [number, number, number] {
  g.fillStyle = fallback;
  g.fillStyle = color || fallback;
  const hex = String(g.fillStyle);
  if (hex.startsWith("#")) return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  const m = hex.match(/[\d.]+/g)?.map(Number) ?? [128, 128, 128];
  return [m[0], m[1], m[2]];
}
const shade = ([r, g, b]: number[], k: number, a = 1) => {
  const f = (c: number) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k);
  return `rgba(${f(r)},${f(g)},${f(b)},${a})`;
};

function canvas(cv: HTMLCanvasElement, w: number, h: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const g = cv.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.lineCap = "round";
  return g;
}

function stroke(g: CanvasRenderingContext2D, x: number, y: number, a: number, len: number, width: number, color: string) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
  g.stroke();
}

/** The felt track: a pill of short fibres, fuzzy at the edge, a little shadow inside. */
function paintTrack(cv: HTMLCanvasElement, w: number, h: number, color: string, fur: number, seed: number) {
  const g = canvas(cv, w + PAD * 2, h + PAD * 2);
  const rand = rng(seed);
  const base = rgbOf(g, color, OFF);
  const r = h / 2;
  g.translate(PAD, PAD);
  const pill = () => {
    g.beginPath();
    g.roundRect(0, 0, w, h, r);
  };
  pill();
  g.fillStyle = shade(base, 0);
  g.fill();
  g.save();
  pill();
  g.clip();
  // the pile: short strokes every which way, lighter and darker than the felt
  for (let i = 0; i < w * h * 0.9; i++) {
    const k = (rand() - 0.5) * 0.36;
    stroke(g, rand() * w, rand() * h, rand() * Math.PI * 2, (1.2 + rand() * 2.4) * (0.4 + fur * 0.6), 0.6 + rand() * 0.6, shade(base, k, 0.55 + rand() * 0.4));
  }
  // pressed into the surface: darker along the top
  const inset = g.createLinearGradient(0, 0, 0, h);
  inset.addColorStop(0, "rgba(0,0,0,0.28)");
  inset.addColorStop(0.35, "rgba(0,0,0,0)");
  inset.addColorStop(1, "rgba(255,255,255,0.06)");
  g.fillStyle = inset;
  g.fillRect(0, 0, w, h);
  g.restore();
  // stray fibres sticking out past the edge
  if (fur > 0)
    for (let i = 0; i < (w + h) * 3; i++) {
      const t = rand() * Math.PI * 2;
      // a point on the pill's outline and the way out from it
      const cx = Math.cos(t) > 0 ? w - r : r, x = cx + Math.cos(t) * r, y = r + Math.sin(t) * r;
      const along = Math.abs(Math.sin(t)) > 0.7 ? (rand() - 0.5) * (w - h) : 0;
      stroke(g, x + along, y, t + (rand() - 0.5) * 0.9, (0.8 + rand() * 1.8) * fur, 0.6 + rand() * 0.5, shade(base, (rand() - 0.5) * 0.3, 0.5 + rand() * 0.4));
    }
}

/** The pompom: fibres bursting out from the middle, lit from the top left. */
function paintThumb(cv: HTMLCanvasElement, d: number, color: string, fur: number, seed: number) {
  const size = d + PAD * 2;
  const g = canvas(cv, size, size);
  const rand = rng(seed * 7 + 3);
  const base = rgbOf(g, color, THUMB);
  const c = size / 2, r = d / 2;
  // a soft shadow on the felt underneath
  const sh = g.createRadialGradient(c + r * 0.12, c + r * 0.22, r * 0.3, c + r * 0.12, c + r * 0.22, r * 1.05);
  sh.addColorStop(0, "rgba(0,0,0,0.35)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = sh;
  g.fillRect(0, 0, size, size);
  // a shaded core so no felt shows through: lit from the top left
  const lightAt = (x: number, y: number) => 0.5 - ((x - c) * 0.7 + (y - c) * 0.7) / (r * 2); // 0 dark … 1 lit
  const core = g.createRadialGradient(c - r * 0.35, c - r * 0.4, r * 0.1, c, c, r);
  core.addColorStop(0, shade(base, 0.1));
  core.addColorStop(1, shade(base, -0.3));
  g.fillStyle = core;
  g.beginPath();
  g.arc(c, c, r * 0.86, 0, Math.PI * 2);
  g.fill();
  const pile = 0.5 + 0.5 * Math.min(fur, 2);
  const tuft = (x: number, y: number, a: number, len: number) => {
    const lit = lightAt(x, y);
    stroke(g, x, y, a, len, 0.45 + rand() * 0.55, shade(base, -0.34 + lit * 0.44 + (rand() - 0.5) * 0.16, 0.5 + rand() * 0.5));
  };
  // all over: short tufts leaning outwards, every which way
  for (let i = 0; i < d * d * 3; i++) {
    const t = rand() * Math.PI * 2, at = r * 0.88 * Math.sqrt(rand());
    const x = c + Math.cos(t) * at, y = c + Math.sin(t) * at;
    const out = at / r; // near the middle tufts point anywhere, near the rim mostly out
    tuft(x, y, t + (rand() - 0.5) * (Math.PI * 2 - out * 4.6), r * (0.1 + rand() * 0.22) * pile);
  }
  // the fringe: fibres sticking out past the round edge
  for (let i = 0; i < d * 9; i++) {
    const t = rand() * Math.PI * 2, at = r * (0.78 + rand() * 0.16);
    tuft(c + Math.cos(t) * at, c + Math.sin(t) * at, t + (rand() - 0.5) * 1.1, r * (0.12 + rand() * 0.26) * pile);
  }
  // a highlight on top
  const hi = g.createRadialGradient(c - r * 0.3, c - r * 0.35, 0, c - r * 0.3, c - r * 0.35, r * 0.8);
  hi.addColorStop(0, "rgba(255,255,255,0.45)");
  hi.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = hi;
  g.beginPath();
  g.arc(c, c, r, 0, Math.PI * 2);
  g.fill();
}

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "value"> & {
  size?: keyof typeof SIZES;
  /** pile length: 0 is shorn, 1 normal, 2 shaggy */
  fur?: number;
  /** picks the fibres */
  seed?: number;
  /** the pointer combs the felt as it moves over it */
  brush?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
};

export function PlushSwitch({ size = "md", fur = 1, seed = 1, brush = true, checked, defaultChecked = false, onCheckedChange, disabled, className, style, onClick, ...rest }: Props) {
  const [w, h] = SIZES[size];
  const [own, setOwn] = useState(defaultChecked);
  const on = checked ?? own;
  const root = useRef<HTMLButtonElement>(null);
  const offCv = useRef<HTMLCanvasElement>(null);
  const onCv = useRef<HTMLCanvasElement>(null);
  const thumbCv = useRef<HTMLCanvasElement>(null);

  const d = Math.round(h * 0.94); // the pompom nearly fills the track
  const inset = (h - d) / 2;
  const travel = w - d - inset * 2;
  const roll = (travel / (d / 2)) * (180 / Math.PI); // rolls, doesn't slide

  useEffect(() => {
    const css = getComputedStyle(root.current!);
    const v = (name: string, dflt: string) => css.getPropertyValue(name).trim() || dflt;
    paintTrack(offCv.current!, w, h, v("--plush-switch-off", OFF), fur, seed);
    paintTrack(onCv.current!, w, h, v("--plush-switch-on", ON), fur, seed + 1);
    paintThumb(thumbCv.current!, d, v("--plush-switch-thumb", THUMB), fur, seed);
  }, [w, h, d, fur, seed, className]);

  const comb = (e: PointerEvent<HTMLButtonElement>) => {
    if (!brush) return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--bx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--by", `${e.clientY - r.top}px`);
  };

  const layer = { left: -PAD, top: -PAD, width: w + PAD * 2, height: h + PAD * 2 } as CSSProperties;
  return (
    <button
      ref={root}
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (checked === undefined) setOwn(!on);
        onCheckedChange?.(!on);
      }}
      onPointerMove={comb}
      style={{ width: w, height: h, ...style }}
      className={clsx(
        "group/plush relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-panel disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...rest}
    >
      <canvas ref={offCv} aria-hidden className="pointer-events-none absolute" style={layer} />
      <canvas ref={onCv} aria-hidden className={clsx("pointer-events-none absolute transition-opacity duration-300", on ? "opacity-100" : "opacity-0")} style={layer} />
      {brush && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full opacity-0 transition-opacity duration-300 group-hover/plush:opacity-100 group-disabled/plush:hidden"
          style={{ background: "radial-gradient(circle at var(--bx, 50%) var(--by, 50%), rgba(255,255,255,0.16), transparent 22px)" }}
        />
      )}
      {/* slide, then squash while pressed, then roll */}
      <span
        aria-hidden
        className="pointer-events-none absolute transition-transform duration-500 ease-[cubic-bezier(.3,1.45,.55,1)] motion-reduce:duration-200 motion-reduce:ease-out"
        style={{ left: inset - PAD, top: inset - PAD, width: d + PAD * 2, height: d + PAD * 2, transform: `translateX(${on ? travel : 0}px)` }}
      >
        <span className="block size-full transition-transform duration-150 group-active/plush:scale-x-[1.12] group-active/plush:scale-y-[0.86] group-disabled/plush:!scale-100 motion-reduce:!scale-100">
          <canvas
            ref={thumbCv}
            className="block size-full transition-transform duration-500 ease-[cubic-bezier(.3,1.45,.55,1)] [transform:rotate(var(--roll))] motion-reduce:[transform:none]"
            style={{ "--roll": `${on ? roll : 0}deg` } as CSSProperties}
          />
        </span>
      </span>
    </button>
  );
}
