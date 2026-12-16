"use client";

import { useEffect, useRef, useState } from "react";
import { uiBridge, useOffice } from "@/lib/store";

const W = 480;
const H = 270;
// Production is same-origin (the Go server serves this page). In `next dev` the
// page is on :3000, so talk to the Go server on :8040 unless told otherwise.
const BACKEND = process.env.NEXT_PUBLIC_BACKEND ?? (process.env.NODE_ENV === "development" ? "http://localhost:8040" : "");

// Stage owns the canvas: it starts the pixel engine once and keeps the map
// scaled to fit the space left over by the panel, top bar and dock.
export function Stage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(2);

  useEffect(() => {
    let game: import("@/lib/types").Game | null = null;
    let cancelled = false;
    import("@/engine/game").then(({ createGame }) => {
      if (cancelled || !canvas.current) return;
      game = createGame(canvas.current, { backend: BACKEND, ui: uiBridge });
      useOffice.setState({ game, muted: game.isMuted(), looks: game.looks() });
    });
    return () => {
      cancelled = true;
      game?.destroy();
      useOffice.setState({ game: null });
    };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const narrow = window.innerWidth < 900;
      const padX = narrow ? 8 : 40;
      const padTop = narrow ? 64 : 72;
      const padBottom = 88;
      setScale(Math.max(0.5, Math.min((r.width - padX * 2) / W, (r.height - padTop - padBottom) / H)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={box} className="absolute inset-0 grid place-items-center pt-6 pb-10">
      <canvas
        ref={canvas}
        width={W}
        height={H}
        className="pixel cursor-pointer rounded-xl shadow-[0_30px_80px_-20px_#000c] ring-1 ring-line"
        style={{ width: W * scale, height: H * scale }}
      />
    </div>
  );
}
