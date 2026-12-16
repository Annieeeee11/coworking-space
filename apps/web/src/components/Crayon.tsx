"use client";

import clsx from "clsx";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useOffice, type Pane, type PaneArt } from "@/lib/store";
import { PlushFur, PlushStitch } from "./plush/plush";

// Pane art: a crayon header band with the pane's name chalked across it,
// drawn on a canvas from a seed so it looks the same every time, and felt from
// the plush library (tabs, the day divider, buttons, room cards) in the same
// pane colours. Settings → Pane art picks the colours, or turns it off.

export type Palette = {
  label: string;
  sky: [string, string]; // the band's ground, behind the strokes
  strokes: string[]; // dark → light
  chalk: string; // the written word
  speck: string; // dark dust
  deep: string[]; // felt with white thread: picked tabs, buttons, your room
  light: string[]; // pale felt with dark thread: other tabs and rooms
  ink: string; // thread on the pale felt
};

export const PALETTES = {
  violet: {
    label: "Violet",
    sky: ["#1f1866", "#2a2085"],
    strokes: ["#231b72", "#2f2596", "#3d31b8", "#4b3dd2", "#5d4ee6", "#7465f0", "#8f84f5", "#b3a8fa", "#d9b6ee"],
    chalk: "#f4f1ff",
    speck: "#0f0b33",
    deep: ["#3426b8", "#4334d6", "#5242ea", "#2b2099", "#6352f2"],
    light: ["#cdc6ff", "#bcb3ff", "#dcd6ff", "#ada3fb"],
    ink: "#1c1640",
  },
  ocean: {
    label: "Ocean",
    sky: ["#0f2c57", "#163d73"],
    strokes: ["#0f2f5e", "#164079", "#1f5294", "#2a66ad", "#3a7fc2", "#4f98d1", "#6fb2dc", "#97cde6", "#c2e6ec"],
    chalk: "#f1f8ff",
    speck: "#06182f",
    deep: ["#1c4f93", "#2563ad", "#2f76c2", "#163f7a", "#3b88cf"],
    light: ["#a9d4f0", "#bfe0f5", "#93c7ea", "#d2eaf8"],
    ink: "#0d2440",
  },
  sunset: {
    label: "Sunset",
    sky: ["#9c3418", "#b8441d"],
    strokes: ["#8f2f15", "#b4411c", "#cf5a24", "#e2742c", "#ec8d36", "#f2a646", "#f5bd5c", "#f8d27c", "#fbe6a8"],
    chalk: "#fff7ee",
    speck: "#4a1606",
    deep: ["#c4501f", "#d8632a", "#e57a33", "#b04319", "#ee8f3d"],
    light: ["#f8cf95", "#fbdcab", "#f5c07f", "#fde8c2"],
    ink: "#3d1a08",
  },
  meadow: {
    label: "Meadow",
    sky: ["#1f4a1f", "#2a5f26"],
    strokes: ["#1e4a1e", "#2a6227", "#387c31", "#4a943a", "#62ab43", "#7fc04d", "#a0d25b", "#c3e171", "#e0ef9c"],
    chalk: "#f6ffe9",
    speck: "#0e260c",
    deep: ["#3d8a33", "#4a9d3b", "#58ae44", "#2f7529", "#68bd4d"],
    light: ["#c4e79a", "#d3eeab", "#b6e088", "#e1f4c0"],
    ink: "#1d3315",
  },
} satisfies Record<string, Palette>;
export type PaletteId = keyof typeof PALETTES;

// "Colourful": each pane its own palette
const PANE_COLOURS: Record<Pane, PaletteId> = { chat: "violet", people: "meadow", agents: "ocean", activity: "sunset" };

/** The palette for a pane under the chosen pane art, or null when it's off. */
export function paletteFor(art: PaneArt, pane: Pane): Palette | null {
  if (art === "plain") return null;
  return PALETTES[art === "colourful" ? PANE_COLOURS[pane] : art];
}
export function usePalette(pane: Pane) {
  return paletteFor(useOffice((s) => s.paneArt), pane);
}

/** A small seeded random, so the same seed always draws the same thing. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);

function setup(cv: HTMLCanvasElement, w: number, h: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const g = cv.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.lineCap = "round";
  return { g, dpr };
}

function line(g: CanvasRenderingContext2D, x: number, y: number, a: number, len: number) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
  g.stroke();
}

const FONT = `ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif`;

/** The header band: crayon sky, dust, the word in chalk, a ragged edge into `edge`. */
function paintBand(cv: HTMLCanvasElement, word: string, p: Palette, edge: string) {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const { g, dpr } = setup(cv, w, h);
  const rand = rng(seedOf(word + p.label));
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, p.sky[0]);
  bg.addColorStop(1, p.sky[1]);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  // strokes leaning up and to the right, lighter in drifting bands
  const n = p.strokes.length - 1;
  for (let i = 0; i < (w * h) / 26; i++) {
    const x = rand() * (w + 40) - 20, y = rand() * (h + 20) - 10;
    const band = Math.sin((x / w) * 3.4 - (y / h) * 2.2 + 0.6) * 0.55 + Math.sin((x / w) * 1.3 + (y / h) * 2.7 + 2.1) * 0.35 + (x / w - 0.5) * 0.4;
    const k = Math.max(0, Math.min(n, Math.round((band * 0.5 + 0.5) * n + (rand() - 0.5) * 2.6)));
    g.strokeStyle = p.strokes[k];
    g.globalAlpha = 0.5 + rand() * 0.5;
    g.lineWidth = 0.9 + rand() * 2.3;
    line(g, x, y, -1.05 + (rand() - 0.5) * 0.3, 10 + rand() * 30);
  }
  // dust: light and dark specks
  for (let i = 0; i < (w * h) / 70; i++) {
    const dark = rand() < 0.3;
    g.globalAlpha = 0.3 + rand() * 0.6;
    g.fillStyle = dark ? p.speck : "#ffffff";
    const s = rand() < 0.85 ? 1 : 1.8;
    g.fillRect(rand() * w, rand() * h * 0.85, s, s);
  }

  // the word, in chalk, left-aligned, with crayon texture and chalk gaps
  const t = document.createElement("canvas");
  t.width = cv.width;
  t.height = cv.height;
  const q = t.getContext("2d")!;
  q.setTransform(dpr, 0, 0, dpr, 0, 0);
  let size = h * 0.38;
  q.font = `900 ${size}px ${FONT}`;
  size = Math.min(size, (size * (w - 96)) / q.measureText(word).width);
  q.font = `900 ${size}px ${FONT}`;
  q.textBaseline = "middle";
  q.translate(22, h * 0.4);
  q.rotate(-0.025);
  q.fillStyle = p.chalk;
  q.fillText(word, 0, 0);
  q.setTransform(dpr, 0, 0, dpr, 0, 0);
  q.globalCompositeOperation = "source-atop";
  q.lineCap = "round";
  for (let i = 0; i < (w * h) / 34; i++) {
    q.strokeStyle = rand() < 0.5 ? p.strokes[n - 1 - Math.floor(rand() * 3)] : "#ffffff";
    q.globalAlpha = 0.35 + rand() * 0.35;
    q.lineWidth = 0.7 + rand() * 1.2;
    line(q, rand() * w, rand() * h, -1.1 + (rand() - 0.5) * 0.4, 4 + rand() * 10);
  }
  q.globalCompositeOperation = "destination-out";
  q.globalAlpha = 1;
  for (let i = 0; i < (w * h) / 60; i++) q.fillRect(rand() * w, rand() * h, rand() < 0.7 ? 1 : 1.6, 1);
  g.globalAlpha = 1;
  g.shadowColor = "rgba(0,0,0,0.3)";
  g.shadowBlur = 10;
  g.drawImage(t, 0, 0, w, h);
  g.shadowBlur = 0;

  // a ragged edge where the band meets the pane
  g.strokeStyle = edge;
  for (let x = -10; x < w + 10; x += 1.5) {
    const top = h * (0.8 + 0.05 * Math.sin(x * 0.02) + 0.03 * Math.sin(x * 0.067 + 1)) - rand() * rand() * h * 0.22;
    g.lineWidth = 1.1 + rand() * 1.7;
    line(g, x, h + 2, -1.25 + (rand() - 0.5) * 0.25, h + 2 - top);
  }
  for (let i = 0; i < w / 2.5; i++) {
    g.strokeStyle = p.strokes[n - 3 + Math.floor(rand() * 4)];
    g.globalAlpha = 0.35 + rand() * 0.4;
    g.lineWidth = 1 + rand() * 1.4;
    line(g, rand() * w, h * (0.86 + rand() * 0.14), -1.25 + (rand() - 0.5) * 0.3, 8 + rand() * 20);
  }
  g.globalAlpha = 1;
  g.fillStyle = edge;
  g.fillRect(0, h - 2, w, 2);
}

/**
 * The header band for a pane. `edge` is the colour below it (a CSS variable
 * by default), which the ragged bottom fades into. Draws in on mount.
 */
export function CrayonBand({ word, palette, edge = "--color-panel", className }: { word: string; palette: Palette; edge?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useOffice((s) => s.theme); // the edge colour follows the theme
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const color = edge.startsWith("--") ? getComputedStyle(cv).getPropertyValue(edge).trim() || "#171a23" : edge;
    let last = "";
    const ro = new ResizeObserver(() => {
      const size = `${cv.clientWidth}x${cv.clientHeight}`;
      if (size === last) return;
      last = size;
      paintBand(cv, word, palette, color);
    });
    ro.observe(cv);
    document.fonts?.ready.then(() => paintBand(cv, word, palette, color));
    return () => ro.disconnect();
  }, [word, palette, edge, theme]);
  return <canvas ref={ref} role="img" aria-label={word} className={clsx("block w-full", className)} />;
}

/**
 * Fur in a pane's colour, from the plush library: put text or an icon inside
 * and it is stitched on. `puff` and `fur` low make flat felt (an unpicked
 * tab), the defaults a full pompom pile (the picked tab, the day divider).
 */
export function Felt({ colour, ink = "#fff", fur = 1, puff = 1, stitch = true, brush = false, className, children }: { colour: string; ink?: string; fur?: number; puff?: number; stitch?: boolean; brush?: boolean; className?: string; children?: ReactNode }) {
  return (
    <span className={clsx("relative isolate", className)} style={{ "--plush-color": colour, color: ink } as CSSProperties}>
      <PlushFur fur={fur} puff={puff} brush={brush} />
      {stitch ? <PlushStitch className="gap-[inherit]">{children}</PlushStitch> : children}
    </span>
  );
}

/** The fur colour a pane's buttons and picked chips take. */
export const feltOf = (p: Palette) => p.deep[1];

/**
 * A tab chip. With pane art on, the tabs are felt in the pane's colour: a pale
 * felt track for the others and a deep pile for the open one, like the plush
 * segmented control. With art off, plain.
 */
export function TabChip({ on, palette, children, className }: { on: boolean; palette: Palette | null; seed?: string; children: ReactNode; className?: string }) {
  const chip = clsx("flex h-8 items-center gap-1.5 rounded-full px-3.5", className);
  if (!palette) return <span className={clsx(chip, on ? "bg-fg text-base" : "bg-raised text-dim group-hover:text-fg")}>{children}</span>;
  return on ? (
    <Felt colour={feltOf(palette)} className={chip}>
      {children}
    </Felt>
  ) : (
    <Felt colour={palette.light[0]} ink={palette.ink} fur={0.35} puff={0.4} className={clsx(chip, "opacity-80 transition-opacity group-hover:opacity-100")}>
      {children}
    </Felt>
  );
}
