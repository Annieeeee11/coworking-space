"use client";

import * as React from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import {
  PlushFur,
  PlushStitch,
  type PlushFurProps,
} from "./plush";
import { useControllableState } from "@/hooks/use-controllable-state";
import { cn } from "@/lib/utils";

export type PlushSegmentedSize = "sm" | "md" | "lg";

/** Height, padding round the pad, text, icon size and each option's side padding. */
const SIZES: Record<PlushSegmentedSize, string> = {
  sm: "h-9 p-[3px] text-xs [--plush-segmented-x:0.75rem] [&_svg:not([class*='size-'])]:size-3.5",
  md: "h-11 p-1 text-sm [--plush-segmented-x:1rem] [&_svg:not([class*='size-'])]:size-4",
  lg: "h-14 p-[5px] text-base [--plush-segmented-x:1.25rem] [&_svg:not([class*='size-'])]:size-5",
};

/** The track's pile against `fur`: short, so it reads as felt. */
const TRACK_FUR = 0.35;
/** How domed the track is: a low cushion the pad sits in. */
const TRACK_PUFF = 0.4;
/**
 * The felt's shadowed fibres: lighter than the core's shade on pale felt, so
 * it does not look dusty, and about as deep on dark felt.
 */
const TRACK_SHADE =
  "supports-[color:oklch(from_red_l_c_h)]:[--plush-shade:oklch(from_var(--plush-color)_calc(l*(0.52+0.3*l))_calc(c*1.35)_h)]";
/** The pad's pile against `fur`: long, since it is small. */
const PAD_FUR = 1.3;
/** The pad stretches as it sets off, bunches up as it lands and settles, as scale keyframes. */
const SQUISH: Keyframe[] = [
  { scale: "1 1" },
  { scale: "1.08 0.9", offset: 0.3 },
  { scale: "0.97 1.04", offset: 0.65 },
  { scale: "1 1" },
];
/** How long the squish lasts, in ms: the same as the slide, so both land together. */
const SQUISH_DURATION = 500;

/**
 * Keyboard focus: a ring stitched just inside the option in its own thread, so
 * it reads on the pad or the felt as the label does and leaves the pad's fringe
 * alone. An outline, not a ring, since the fur would cover a box shadow, and
 * outline-none sets the style to none, so focus sets it back to solid.
 */
const FOCUS =
  "outline-none focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current focus-visible:outline-solid";

/** Read inside the effect, not from a hook, which reports the server's answer during hydration. */
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** Where the option with `value` sits among `children`, or -1 when it is not a direct child. */
function indexOf(children: React.ReactNode, value: string) {
  if (!value) return -1;
  return React.Children.toArray(children).findIndex(
    (child) =>
      React.isValidElement<{ value?: unknown }>(child) &&
      child.props.value === value,
  );
}

export interface PlushSegmentedProps
  extends
    Omit<React.ComponentProps<typeof RadioGroupPrimitive.Root>, "orientation">,
    Pick<PlushFurProps, "fur" | "seed" | "brush"> {
  /** Height, text and icon size. Default "md". */
  size?: PlushSegmentedSize;
}

/**
 * A row of options on a felt track, with a fur pad under the one that is
 * picked. Picking another slides the pad across on a spring, stretching as it
 * sets off and bunching up as it lands, and the labels are embroidered, the
 * picked one in its own thread.
 *
 * It is a Radix radio group, not a toggle group: exactly one option is picked,
 * the arrow keys move the pick, and it never clears. A single toggle group
 * lets the picked option be pressed off, and its arrow keys only move focus.
 * Options share the width equally, so the pad keeps one size and its fur is
 * painted once.
 *
 * Colours come from CSS variables, so a consumer changes them with classes:
 * `--plush-segmented-track` and `--plush-segmented-pad` (the fur), and
 * `--plush-segmented-ink` and `--plush-segmented-ink-active` (the labels). It
 * takes `value`, `defaultValue` and `onValueChange`, and needs an
 * `aria-label` or `aria-labelledby`.
 */
function PlushSegmented({
  size = "md",
  fur = 1,
  seed,
  brush,
  value: valueProp,
  defaultValue,
  onValueChange,
  className,
  children,
  ref,
  ...props
}: PlushSegmentedProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const padRef = React.useRef<HTMLSpanElement>(null);
  React.useImperativeHandle(ref, () => rootRef.current as HTMLDivElement);

  // Tracked here as well as in Radix, so a new pick re-renders this component and moves the pad.
  const [value, setValue] = useControllableState({
    // Radix takes null for "controlled, nothing picked", which is "" here.
    value: valueProp === null ? "" : valueProp,
    defaultValue: defaultValue ?? "",
    onChange: onValueChange,
  });

  // Placed while rendering too, so the server's markup already has the pad
  // under the picked option. Only the first render's answer is used: after
  // that the effect below moves the pad.
  const [first] = React.useState(() => indexOf(children, value));
  const placed = React.useRef<number | null>(first < 0 ? null : first);
  const settled = React.useRef(false);

  // The pad sits in the first option's cell and is moved by whole cells. The
  // index is read from the DOM after each render, so options can be wrapped,
  // mapped or reordered.
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    const pad = padRef.current;
    if (!root || !pad) return;
    const items = Array.from(
      root.querySelectorAll<HTMLElement>('[data-slot="plush-segmented-item"]'),
    ).filter((item) => item.closest('[data-slot="plush-segmented"]') === root);
    const index = items.findIndex((item) => item.dataset.state === "checked");
    const appearing = placed.current === null || !settled.current;
    settled.current = true;
    if (index < 0) {
      delete pad.dataset.placed;
      placed.current = null;
      return;
    }
    if (index === placed.current) return;
    pad.style.setProperty("--plush-segmented-index", String(index));
    // Landing against either end of the felt, the slide does not overshoot, so the fur stays on the track.
    pad.toggleAttribute("data-end", index === 0 || index === items.length - 1);
    if (appearing) {
      // Appearing, the pad jumps: flush the new position while it is hidden and still, then fade it in.
      delete pad.dataset.placed;
      pad.getBoundingClientRect();
      pad.dataset.placed = "";
    } else if (!window.matchMedia(REDUCED_MOTION).matches) {
      pad.animate(SQUISH, {
        duration: SQUISH_DURATION,
        easing: "ease-out",
        composite: "replace",
      });
    }
    placed.current = index;
  });

  return (
    <RadioGroupPrimitive.Root
      ref={rootRef}
      data-slot="plush-segmented"
      value={value}
      // A radio group never clears; an empty value is ignored all the same.
      onValueChange={(next) => next && setValue(next)}
      className={cn(
        "group/plush-segmented relative isolate inline-grid max-w-full auto-cols-[minmax(0,1fr)] grid-flow-col rounded-full font-semibold select-none",
        "[--plush-segmented-ink-active:var(--background)] [--plush-segmented-ink:var(--muted-foreground)] [--plush-segmented-pad:var(--foreground)] [--plush-segmented-track:var(--muted)]",
        "[--plush-color:var(--plush-segmented-track)] [&_svg:not([class*='stroke-'])]:stroke-[2.5]",
        "data-disabled:pointer-events-none data-disabled:opacity-50",
        SIZES[size],
        className,
      )}
      {...props}
    >
      <PlushFur
        fur={fur * TRACK_FUR}
        puff={TRACK_PUFF}
        seed={seed}
        brush={brush}
        className={TRACK_SHADE}
      />
      <span
        ref={padRef}
        aria-hidden
        data-slot="plush-segmented-pad"
        data-placed={first < 0 ? undefined : ""}
        style={
          first < 0
            ? undefined
            : ({ "--plush-segmented-index": first } as React.CSSProperties)
        }
        className={cn(
          // Absolutely placed in the first cell, so it is exactly one option wide and takes no cell of its own.
          "pointer-events-none absolute inset-0 isolate rounded-full opacity-0 [--plush-color:var(--plush-segmented-pad)] [grid-area:1/1/2/2] data-placed:opacity-100",
          // Moved by whole cells, which run right to left when Radix lays the group out that way.
          "translate-x-[calc(var(--plush-segmented-index,0)*100%)] group-[[dir=rtl]]/plush-segmented:translate-x-[calc(var(--plush-segmented-index,0)*-100%)]",
          // The slide springs past the option and back, except against an end of the felt.
          "[--plush-segmented-slide:var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1))] data-end:[--plush-segmented-slide:cubic-bezier(0.22,1,0.36,1)]",
          // No transition until it is placed, and none at all for reduced motion, so the pad jumps.
          "motion-safe:data-placed:[transition:translate_500ms_var(--plush-segmented-slide),scale_300ms_var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1)),opacity_200ms_ease-out]",
          // Pressing the picked option squashes the pad under it.
          "motion-safe:group-has-[[data-state=checked]:active]/plush-segmented:scale-[0.94] motion-safe:group-has-[[data-state=checked]:active]/plush-segmented:duration-100",
        )}
      >
        <PlushFur fur={fur * PAD_FUR} seed={seed} brush={false} />
      </span>
      {children}
    </RadioGroupPrimitive.Root>
  );
}

export type PlushSegmentedItemProps = React.ComponentProps<
  typeof RadioGroupPrimitive.Item
>;

/**
 * One option. Its text and icons are embroidered in `--plush-segmented-ink`,
 * or `--plush-segmented-ink-active` while it is picked. An option with only an
 * icon needs an `aria-label`.
 */
function PlushSegmentedItem({
  className,
  children,
  ...props
}: PlushSegmentedItemProps) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="plush-segmented-item"
      className={cn(
        // A label too long for its share is clipped at its own cell, starting from its first letter.
        "group/plush-segmented-item relative flex h-full min-w-0 items-center justify-center-safe overflow-hidden rounded-full px-(--plush-segmented-x)",
        // The picked label takes the pad's thread only once the pad is under it.
        "text-(--plush-segmented-ink) transition-[color] duration-300 group-has-[[data-slot=plush-segmented-pad][data-placed]]/plush-segmented:data-[state=checked]:text-(--plush-segmented-ink-active)",
        FOCUS,
        // Radix marks every option of a disabled group too, which already fades as a whole.
        "data-disabled:pointer-events-none not-group-data-disabled/plush-segmented:data-disabled:opacity-50",
        // Forced colours drop the fur, so the picked option is filled with the system highlight
        // instead. Its text is important to outrank the pad's thread above.
        "forced-colors:data-[state=checked]:bg-[Highlight] forced-colors:data-[state=checked]:text-[HighlightText]! forced-colors:data-[state=checked]:forced-color-adjust-none",
        className,
      )}
      {...props}
    >
      <PlushStitch
        data-slot="plush-segmented-label"
        className={cn(
          "gap-1.5 whitespace-nowrap",
          // The label puffs under the pointer and dips when pressed, springing back past its size.
          "transition-[scale] duration-300 ease-[var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1))] group-hover/plush-segmented-item:scale-[1.06] group-active/plush-segmented-item:scale-[0.9] group-active/plush-segmented-item:duration-100",
          "motion-reduce:transition-none motion-reduce:group-hover/plush-segmented-item:scale-100 motion-reduce:group-active/plush-segmented-item:scale-100",
        )}
      >
        {children}
      </PlushStitch>
    </RadioGroupPrimitive.Item>
  );
}

export { PlushSegmented, PlushSegmentedItem };
