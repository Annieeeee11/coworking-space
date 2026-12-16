import * as React from "react";
import { Slot } from "radix-ui";
import {
  PlushFur,
  PlushStitch,
  type PlushFurProps,
} from "./plush";
import { cn } from "@/lib/utils";

export type PlushButtonSize = "sm" | "md" | "lg";
export type PlushButtonShape = "pill" | "rounded";

/** Height, padding, gap, text and icon size for each size. */
const SIZES: Record<PlushButtonSize, string> = {
  sm: "h-10 gap-2 px-5 text-sm [&_svg:not([class*='size-'])]:size-4",
  md: "h-12 gap-2.5 px-6 text-base [&_svg:not([class*='size-'])]:size-5",
  lg: "h-16 gap-3 px-8 text-xl [&_svg:not([class*='size-'])]:size-7",
};

/** Corner radius for each shape. Fixed lengths, not percentages, so the fur and the focus outline share one curve. */
const SHAPES: Record<PlushButtonShape, Record<PlushButtonSize, string>> = {
  pill: { sm: "rounded-full", md: "rounded-full", lg: "rounded-full" },
  rounded: { sm: "rounded-xl", md: "rounded-2xl", lg: "rounded-[1.25rem]" },
};

export interface PlushButtonProps
  extends
    React.ComponentProps<"button">,
    Pick<PlushFurProps, "fur" | "seed" | "brush"> {
  /** Render the one child element (a link) with fur instead of a `<button>`. Default false. */
  asChild?: boolean;
  /** Height, padding, text and icon size. Default "md". */
  size?: PlushButtonSize;
  /** A pill or a rounded rectangle. Default "pill". */
  shape?: PlushButtonShape;
  /** Embroiders the label and icons onto the fur. Off leaves them as plain text. Default true. */
  stitch?: boolean;
}

/**
 * A button made of fur, with its label and icons embroidered on. It puffs up
 * under the pointer, squashes when pressed and springs back past its size on
 * release, and moving the pointer across it brushes the pile.
 *
 * Colours come from CSS variables, so a consumer changes them with classes:
 * `--plush-button-color` (the fur, a warm oat by default) and
 * `--plush-button-ink` (the thread). Both are fixed colours that read on
 * light and dark pages alike. Pass `asChild` and an `<a>` to make a link,
 * and `aria-disabled="true"` to disable it: a link cannot take `disabled`.
 */
function PlushButton({
  asChild = false,
  size = "md",
  shape = "pill",
  stitch = true,
  fur,
  seed,
  brush,
  type,
  className,
  children,
  tabIndex,
  ...props
}: PlushButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  // A link cannot be disabled, so aria-disabled, set here or on the link, takes it out of the tab order too.
  const linkDisabled = asChild
    ? (props["aria-disabled"] ??
      (React.isValidElement<React.AriaAttributes>(children)
        ? children.props["aria-disabled"]
        : undefined))
    : undefined;
  const off = linkDisabled === true || linkDisabled === "true";
  const Label = stitch ? PlushStitch : "span";
  const label = (content: React.ReactNode) => (
    <Label
      data-slot="plush-button-label"
      className="inline-flex items-center justify-center gap-[inherit]"
    >
      {content}
    </Label>
  );

  return (
    <Comp
      data-slot="plush-button"
      type={asChild ? undefined : (type ?? "button")}
      className={cn(
        "group/plush-button relative isolate inline-flex shrink-0 items-center justify-center font-bold whitespace-nowrap select-none",
        "[&_svg]:shrink-0 [&_svg:not([class*='stroke-'])]:stroke-[2.5]",
        // Defaults sit in var() fallbacks rather than on the button, so a wrapper can dye a whole group.
        "text-[color:var(--plush-button-ink,oklch(0.27_0.02_60))] [--plush-color:var(--plush-button-color,oklch(0.89_0.05_75))]",
        // Pressing flattens the pile, so the fur darkens a touch while it is held.
        "active:[--plush-color:color-mix(in_oklch,var(--plush-button-color,oklch(0.89_0.05_75)),black_7%)]",
        // Puffs up under the pointer and squashes when pressed, springing back past its size on release.
        "transition-[scale,color] duration-300 ease-[var(--ease-spring,cubic-bezier(0.34,1.56,0.64,1))] hover:scale-[1.03] active:scale-x-[0.96] active:scale-y-[0.92] active:duration-100",
        "motion-reduce:transition-[color] motion-reduce:hover:scale-100 motion-reduce:active:scale-100",
        // An outline, not a ring: a ring is a box shadow, which the fur would cover. outline-none
        // also sets the outline style to none, so focus sets it back to solid.
        "outline-none focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring focus-visible:outline-solid",
        "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
        SIZES[size],
        SHAPES[shape][size],
        className,
      )}
      tabIndex={off ? -1 : tabIndex}
      {...props}
    >
      <PlushFur fur={fur} seed={seed} brush={brush} />
      {asChild ? (
        // The link keeps its own element and props; only its content is embroidered.
        <Slot.Slottable>
          {React.isValidElement<{ children?: React.ReactNode }>(children)
            ? React.cloneElement(
                children,
                undefined,
                label(children.props.children),
              )
            : children}
        </Slot.Slottable>
      ) : (
        label(children)
      )}
    </Comp>
  );
}

export { PlushButton };
