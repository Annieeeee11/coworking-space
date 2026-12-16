import type { Game, UI } from "@/lib/types";

export function createGame(cv: HTMLCanvasElement, opts: { backend?: string; ui: UI }): Game;
