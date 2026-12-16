"use client";

import { useEffect, useRef } from "react";
import { loadAccount, loadBlocked, uiBridge, useOffice } from "@/lib/store";

// Production is same-origin (the Go server serves this page). In `next dev` the
// page is on :3000, so talk to the Go server on :8040 unless told otherwise.
const BACKEND = process.env.NEXT_PUBLIC_BACKEND ?? (process.env.NODE_ENV === "development" ? "http://localhost:8040" : "");

// Stage owns the canvas: it fills the space and the engine draws the part of
// the world the camera sees, at the current zoom.
export function Stage() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let game: import("@/lib/types").Game | null = null;
    let cancelled = false;
    import("@/engine/game").then(({ createGame }) => {
      if (cancelled || !canvas.current) return;
      game = createGame(canvas.current, { backend: BACKEND, ui: uiBridge });
      useOffice.setState({ game, muted: game.isMuted(), looks: game.looks() });
      loadBlocked();
      loadAccount(BACKEND); // then join as the saved character, or ask
    });
    return () => {
      cancelled = true;
      game?.destroy();
      useOffice.setState({ game: null });
    };
  }, []);

  return <canvas ref={canvas} className="pixel absolute inset-0 size-full cursor-pointer bg-[#6fa75a]" />;
}
