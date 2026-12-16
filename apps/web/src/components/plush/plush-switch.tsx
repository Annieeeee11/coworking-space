"use client";

import * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { PlushFur, type PlushFurProps } from "./plush";
import { cn } from "@/lib/utils";

export type PlushSwitchSize = "sm" | "md" | "lg";

/** Track width and height, and the gap round the pompom, in CSS pixels. */
const SIZES: Record<
  PlushSwitchSize,
  { width: number; height: number; gap: number }
> = {
  sm: { width: 46, height: 26, gap: 3 },
  md: { width: 62, height: 34, gap: 4 },
  lg: { width: 80, height: 44, gap: 5 },
};

/** The track's pile against `fur`: short, so it reads as felt. */
const TRACK_FUR = 0.35;
/** How domed the track is: a low cushion the pompom sits in. */
const TRACK_PUFF = 0.4;
/** The pompom's pile against `fur`: longer than a button's, since it is small. */
const POMPOM_FUR = 1.4;

/**
 * The track's size, where the pompom stops, and how far it turns on the way.
 * A ball that rolls without slipping turns once per circumference travelled.
 */
function geometry(size: PlushSwitchSize) {
  const { width, height, gap } = SIZES[size];
  const thumb = height - 2 * gap;
  const travel = width - height;
  return {
    "--plush-switch-width": `${width}px`,
    "--plush-switch-height": `${height}px`,
    "--plush-switch-gap": `${gap}px`,
    "--plush-switch-travel": `${travel}px`,
    "--plush-switch-roll": `${(travel / (Math.PI * thumb)).toFixed(4)}turn`,
  } as React.CSSProperties;
}

// The felt and the pompom are its children, so it takes none, and it cannot hand them to one asChild element.
export interface PlushSwitchProps
  extends
    Omit<
      React.ComponentProps<typeof SwitchPrimitive.Root>,
      "children" | "asChild"
    >,
    Pick<PlushFurProps, "fur" | "seed" | "brush"> {
  /** Track and pompom size. Default "md". */
  size?: PlushSwitchSize;
}

/**
 * A switch made of felt with a pompom for a thumb. Switching it rolls the
 * pompom along the track, turning exactly as far as it travels, while the
 * felt fades to its "on" colour. Hovering puffs the pompom up, pressing
 * squashes it wide, and it springs back when let go.
 *
 * Colours come from CSS variables, so a consumer changes them with classes:
 * `--plush-switch-off` and `--plush-switch-on` (the track) and
 * `--plush-switch-thumb` (the pompom). It takes `checked`, `defaultChecked`,
 * `onCheckedChange` and the rest of Radix Switch's props, and needs a label:
 * a `<label htmlFor>` or an `aria-label`.
 */
function PlushSwitch({
  size = "md",
  fur = 1,
  seed,
  brush,
  className,
  style,
  ...props
}: PlushSwitchProps) {
  // Both coats share one painting: same size, same seed.
  const coat = seed ?? 1;
  return (
    <SwitchPrimitive.Root
      data-slot="plush-switch"
      className={cn(
        "group/plush-switch relative isolate inline-flex h-(--plush-switch-height) w-(--plush-switch-width) shrink-0 items-center rounded-full p-(--plush-switch-gap) select-none",
        // The "off" felt is a mid-tone of the surface's own ink, so the track stands off the card and the pompom off the felt, in either theme.
        "[--plush-switch-off:color-mix(in_oklab,var(--card-foreground)_45%,var(--card))] [--plush-switch-on:oklch(0.58_0.12_165)] [--plush-switch-thumb:oklch(0.97_0.012_90)]",
        // Right to left, the pompom starts at the right, so it rolls the other way.
        "[--plush-switch-way:1] rtl:[--plush-switch-way:-1]",
        // The fur reads --plush-color, so the state only swaps which colour that is; the felt fades to it.
        "[--plush-color:var(--plush-switch-off)] data-[state=checked]:[--plush-color:var(--plush-switch-on)]",
        "transition-[scale] duration-300 ease-[var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1))] active:scale-[0.97] active:duration-100 motion-reduce:transition-none motion-reduce:active:scale-100",
        // An outline, not a ring: a ring is a box shadow, which the fur would cover.
        // outline-solid is needed because outline-none leaves the outline style at none.
        "outline-none focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring focus-visible:outline-solid",
        "disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      style={{ ...geometry(size), ...style }}
      {...props}
    >
      <PlushFur
        fur={fur * TRACK_FUR}
        puff={TRACK_PUFF}
        seed={seed}
        brush={brush}
      />
      <SwitchPrimitive.Thumb
        data-slot="plush-switch-thumb"
        className={cn(
          "pointer-events-none relative isolate block aspect-square h-full rounded-full [--plush-color:var(--plush-switch-thumb)]",
          // The roll below shares this duration and easing, so the pompom never slides, even through the bounce.
          "transition-[translate,scale] duration-500 ease-[var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1))] group-data-[state=checked]/plush-switch:translate-x-[calc(var(--plush-switch-travel)*var(--plush-switch-way))]",
          "group-hover/plush-switch:scale-[1.06] group-active/plush-switch:scale-x-[1.14] group-active/plush-switch:scale-y-[0.88] group-active/plush-switch:duration-150",
          "motion-reduce:duration-150 motion-reduce:ease-out motion-reduce:group-hover/plush-switch:scale-100 motion-reduce:group-active/plush-switch:scale-100",
        )}
      >
        {/* Its shadow on the felt stays below it however it turns. */}
        <span
          aria-hidden
          data-slot="plush-switch-shadow"
          className="absolute inset-[6%] -z-10 translate-y-[16%] rounded-full bg-black/40 blur-[3px] dark:bg-black/80"
        />
        {/*
         * The fur's painting has its light baked in, so a turned painting would
         * be lit from the wrong side. Two coats roll together instead: one lit
         * right at "off", one turned back by the whole roll so it is lit right
         * at "on". The coat for the new state rises on top and fades in as the
         * roll goes, and only then does the other fade out beneath it, so the
         * pompom never turns see-through.
         */}
        <span
          aria-hidden
          data-slot="plush-switch-pompom"
          className={cn(
            "absolute inset-0 isolate z-1 rounded-full group-data-[state=checked]/plush-switch:z-0",
            "[transition:rotate_500ms_var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1)),opacity_200ms_ease-out] group-data-[state=checked]/plush-switch:opacity-0 group-data-[state=checked]/plush-switch:[transition-delay:0ms,250ms]",
            "motion-safe:group-data-[state=checked]/plush-switch:rotate-[calc(var(--plush-switch-roll)*var(--plush-switch-way))]",
          )}
        >
          <PlushFur
            fur={fur * POMPOM_FUR}
            seed={coat}
            brush={false}
            shadow={false}
          />
        </span>
        <span
          aria-hidden
          data-slot="plush-switch-pompom"
          className={cn(
            "absolute inset-0 isolate z-0 rounded-full opacity-0 group-data-[state=checked]/plush-switch:z-1",
            "[transition:rotate_500ms_var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1)),opacity_200ms_ease-out_250ms] group-data-[state=checked]/plush-switch:opacity-100 group-data-[state=checked]/plush-switch:[transition-delay:0ms]",
            "motion-safe:-rotate-[calc(var(--plush-switch-roll)*var(--plush-switch-way))] motion-safe:group-data-[state=checked]/plush-switch:rotate-0",
          )}
        >
          <PlushFur
            fur={fur * POMPOM_FUR}
            seed={coat}
            brush={false}
            shadow={false}
          />
        </span>
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  );
}

export { PlushSwitch };
