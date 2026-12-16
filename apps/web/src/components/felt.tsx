"use client";

import { PlushFur } from "./plush/plush";

/**
 * Felt for menus, dropdown lists and the bars that float over the map: the
 * plush library's fur, cut short and flat like the plush switch's track, in
 * the panel colour so text on it stays easy to read.
 *
 * Give the surface `FELT` and a position of its own (`relative`, `absolute`
 * or `fixed`: FELT sets none, so it never overrides a menu's), and
 * `<FeltLayer />` as its first child. It must not clip with overflow, or the
 * fringe is cut off; put any scrolling in an inner element.
 */
export const FELT = "isolate [--plush-color:var(--color-panel)]";

export function FeltLayer() {
  return <PlushFur fur={0.35} puff={0.4} brush={false} />;
}
