"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import clsx from "clsx";
import { useOffice } from "@/lib/store";

// The card's own colour: the art fades into it at the bottom.
const CARD = "#15161d";
const SKY = ["#2b2378", "#3a2c99", "#4633b2", "#5439bd", "#6342c4", "#7347b6", "#8b52ad", "#a65fa6", "#bf6f9f"];

/** A small seeded random, so the same word always gets the same sky. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paint(cv: HTMLCanvasElement, word: string, edge: string) {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const g = cv.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const rand = rng([...word].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));

  // night sky
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#231d63");
  bg.addColorStop(1, "#2f2482");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  // brush strokes, leaning up and to the right, pinker in drifting bands
  g.lineCap = "round";
  const strokes = Math.round((w * h) / 55);
  for (let i = 0; i < strokes; i++) {
    const x = rand() * w, y = rand() * h;
    // broad, slow bands: deep indigo on the left, pink drifting across the top and lower right
    const band = (Math.sin((x / w) * 4.2 - (y / h) * 2.6 + 0.4) * 0.6 + Math.sin((x / w) * 1.7 + (y / h) * 3.1 + 2.2) * 0.4 + (x / w) * (1.2 - y / h) * 0.9 - 0.35) / 1.25;
    const k = Math.max(0, Math.min(SKY.length - 1, Math.round((band * 0.5 + 0.5) * (SKY.length - 1) + (rand() - 0.5) * 1.8)));
    const len = 10 + rand() * 34, a = -1.0 + (rand() - 0.5) * 0.3;
    g.strokeStyle = SKY[k];
    g.globalAlpha = 0.45 + rand() * 0.5;
    g.lineWidth = 0.8 + rand() * 2.2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }

  // soft pink haze: across the top, down the right, a little low on the left
  for (const [cx, cy, rx, ry] of [
    [0.6, 0.08, 0.3, 0.16],
    [0.9, 0.55, 0.2, 0.28],
    [0.12, 0.62, 0.14, 0.12],
  ]) {
    for (let i = 0; i < (w * h * rx * ry) / 9; i++) {
      const x = (cx + (rand() + rand() - 1) * rx) * w, y = (cy + (rand() + rand() - 1) * ry) * h;
      const len = 10 + rand() * 30, a = -1.0 + (rand() - 0.5) * 0.3;
      g.strokeStyle = SKY[6 + Math.floor(rand() * 3)];
      g.globalAlpha = 0.3 + rand() * 0.45;
      g.lineWidth = 1 + rand() * 2.2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
  }

  // stars: fine dust and a few bright ones
  for (let i = 0; i < (w * h) / 150; i++) {
    g.globalAlpha = 0.25 + rand() * 0.7;
    g.fillStyle = rand() < 0.15 ? "#ffd9f0" : "#ffffff";
    const s = rand() < 0.85 ? 1 : 2;
    g.fillRect(rand() * w, rand() * h * 0.85, s, s);
  }
  for (let i = 0; i < 9; i++) {
    g.globalAlpha = 0.6 + rand() * 0.4;
    g.fillStyle = "#fff4dc";
    g.beginPath();
    g.arc(rand() * w, rand() * h * 0.7, 1.5 + rand() * 2.5, 0, Math.PI * 2);
    g.fill();
  }

  // the word, in warm yellow with dark and light hatching inside the letters
  const t = document.createElement("canvas");
  t.width = cv.width;
  t.height = cv.height;
  const q = t.getContext("2d")!;
  q.setTransform(dpr, 0, 0, dpr, 0, 0);
  const family = `ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif`;
  let size = h * 0.4;
  q.font = `900 ${size}px ${family}`;
  size = Math.min(size, (size * Math.min(w * 0.82, 900)) / q.measureText(word).width);
  q.font = `900 ${size}px ${family}`;
  q.textAlign = "center";
  q.textBaseline = "middle";
  q.translate(w / 2, h * 0.45);
  q.rotate(-0.035);
  q.fillStyle = "#f5c35a";
  q.fillText(word, 0, 0);
  q.setTransform(dpr, 0, 0, dpr, 0, 0);
  q.globalCompositeOperation = "source-atop";
  q.lineCap = "round";
  for (let i = 0; i < (w * h) / 28; i++) {
    const x = rand() * w, y = rand() * h, len = 5 + rand() * 16, a = -1.2 + (rand() - 0.5) * 0.5;
    const dark = rand() < 0.42;
    q.strokeStyle = dark ? "#4b3a8f" : rand() < 0.5 ? "#ffe3a1" : "#e7a83f";
    q.globalAlpha = dark ? 0.6 : 0.7;
    q.lineWidth = 0.8 + rand() * 1.6;
    q.beginPath();
    q.moveTo(x, y);
    q.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    q.stroke();
  }
  g.globalAlpha = 1;
  g.shadowColor = "rgba(10,8,40,0.45)";
  g.shadowBlur = 18;
  g.drawImage(t, 0, 0, w, h);
  g.shadowBlur = 0;

  // a ragged dark edge where the sky meets the card
  g.globalAlpha = 1;
  g.strokeStyle = edge;
  const e = Math.min(h, w * 0.55); // how deep the edge goes: a strip, even on a tall phone screen
  for (let x = -10; x < w + 10; x += 1.6) {
    const top = h - e * (0.16 - 0.035 * Math.sin(x * 0.012) - 0.025 * Math.sin(x * 0.041 + 2)) - rand() * rand() * e * 0.12;
    g.lineWidth = 1.2 + rand() * 1.8;
    g.beginPath();
    g.moveTo(x, h + 2);
    g.lineTo(x + 3 + rand() * 6, top);
    g.stroke();
  }
  for (let i = 0; i < w / 3; i++) {
    const x = rand() * w, y = h - e * (0.06 + rand() * 0.14);
    g.strokeStyle = SKY[4 + Math.floor(rand() * 5)];
    g.globalAlpha = 0.35 + rand() * 0.3;
    g.lineWidth = 1 + rand() * 1.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 4 + rand() * 6, y - 10 - rand() * 18);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = edge;
  g.fillRect(0, h - 3, w, 3);
}

/**
 * A night sky of brush strokes with a word written across it. `edge` is the
 * colour of whatever sits below, which the ragged bottom edge fades into: a
 * colour, or a CSS variable such as "--color-panel" (remount on theme change).
 */
export function NightArt({ word, edge = CARD, className }: { word: string; edge?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const color = edge.startsWith("--") ? getComputedStyle(cv).getPropertyValue(edge).trim() || CARD : edge;
    let last = "";
    const ro = new ResizeObserver(() => {
      const size = `${cv.clientWidth}x${cv.clientHeight}`;
      if (size === last) return;
      last = size;
      paint(cv, word, color);
    });
    ro.observe(cv);
    // repaint once the rounded font has loaded, if it wasn't ready
    document.fonts?.ready.then(() => paint(cv, word, color));
    return () => ro.disconnect();
  }, [word, edge]);
  return <canvas ref={ref} role="img" aria-label={word} className={clsx("block w-full", className)} />;
}

/**
 * The art on top; a title, a line or two and one button below. A card by
 * default; `full` fills the whole screen instead (art across the top part).
 */
export function WelcomeCard({
  word,
  title,
  children,
  action,
  full = false,
  className,
}: {
  word: string;
  title: string;
  children: ReactNode;
  action: { label: string; onClick: () => void };
  full?: boolean;
  className?: string;
}) {
  return (
    <div
      className={clsx("text-center text-white", full ? "flex min-h-dvh w-full flex-col" : "w-full max-w-[560px] overflow-hidden rounded-[28px] shadow-2xl", className)}
      style={{ background: CARD }}
    >
      <NightArt word={word} className={full ? "h-[62dvh] min-h-[240px] shrink-0" : "aspect-[2.25/1]"} />
      <div className={clsx(full ? "flex flex-1 flex-col items-center px-6 pt-4 pb-12" : "px-7 pt-1 pb-8 min-[480px]:px-10")}>
        <h1 className={clsx("font-bold tracking-tight", full ? "text-[clamp(24px,3.2vw,34px)]" : "text-[22px]")}>{title}</h1>
        <p className={clsx("mx-auto mt-2 leading-relaxed text-balance text-white/60", full ? "max-w-[520px] text-[clamp(15px,1.4vw,17px)]" : "max-w-[440px] text-[14.5px]")}>{children}</p>
        <button
          type="button"
          onClick={action.onClick}
          className={clsx(
            "inline-flex items-center gap-2.5 rounded-full bg-[#f6f1e4] font-semibold text-[#15161d] transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5c35a]",
            full ? "mt-8 h-14 px-8 text-[16px]" : "mt-6 h-12 px-7 text-[15px]",
          )}
        >
          {action.label}
          <ArrowRight size={full ? 18 : 17} strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}

const NUMBERS = ["Nobody", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** "Late shift? Two people are still around. Your desk is where you left it." */
function welcomeLine(others: number, hour: number) {
  const late = hour < 5 || hour >= 22;
  const hello = late ? "Late shift?" : hour < 12 ? "Good morning." : hour < 17 ? "Good afternoon." : "Good evening.";
  const n = NUMBERS[others] ?? String(others);
  const crowd = others === 0 ? "Nobody else is in yet." : `${n} ${others === 1 ? "person is" : "people are"} ${late ? "still " : ""}around.`;
  return `${hello} ${crowd} Your desk is where you left it.`;
}

// After you walk straight back in (signed in, with a saved look): a hello,
// who's around, and a button that walks you to your desk.
export function WelcomeBack() {
  const open = useOffice((s) => s.welcomeBack);
  const others = useOffice((s) => s.people.length);
  const game = useOffice((s) => s.game);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && useOffice.setState({ welcomeBack: false });
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;
  const close = () => useOffice.setState({ welcomeBack: false });
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label="Welcome back" className="w-full max-w-[560px] animate-pop" onClick={(e) => e.stopPropagation()}>
        <WelcomeCard
          word="Welcome"
          title="Welcome back"
          action={{
            label: "Back to my desk",
            onClick: () => {
              close();
              game?.goToPlace("desk");
            },
          }}
        >
          {welcomeLine(others, new Date().getHours())}
        </WelcomeCard>
      </div>
    </div>
  );
}
