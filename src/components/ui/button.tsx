import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/shared/utils/cn";

import { Spinner } from "./spinner";

import type { ReactNode } from "react";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        /*
         * The tint is 10%, and the `dark:` overrides that used to raise it are
         * gone. `globals.css` defines `dark` as `&`, so every `dark:` utility
         * here applied unconditionally and simply won — the effective
         * background was 20%, which put `--destructive` on its own tint at
         * 4.32:1, under the 4.5 floor. The contrast pass of 2026-08-17 raised
         * the text tiers and the status ramp and never measured this one,
         * because a button whose background is derived from its own foreground
         * is not a pair anybody thinks to check.
         *
         * The ring keeps the strength the `dark:` variant gave it, written
         * once rather than as a base value plus an override that always beats
         * it — a focus ring is not text and was never the problem.
         */
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

interface ButtonProps extends ButtonPrimitive.Props, VariantProps<typeof buttonVariants> {
  /** Disables the button and swaps its face for a spinner and `pendingLabel`. */
  isPending?: boolean | undefined;
  /** What the button says while the action is in flight — "Saving…" for "Save". */
  pendingLabel?: ReactNode | undefined;
}

/**
 * `isPending`/`pendingLabel` are `DestructiveDialog`'s own two props, so an
 * action reads the same whether it is confirmed in a dialog or fired from a
 * button.
 *
 * Both faces stay in the DOM, stacked in one grid cell, so the box is always
 * the wider of them and a label swap mid-flight cannot resize the button — a
 * dialog footer used to shift under the pointer as "Save" became "Saving…".
 * The hidden face is `aria-hidden` as well as `invisible`. A browser drops a
 * `visibility: hidden` subtree from the accessible name on its own, but saying
 * so explicitly is what stops the name being read as "SaveSaving…" anywhere the
 * classes are not applied — which is every jsdom test in `tests/components`.
 */
function Button({
  className,
  variant = "default",
  size = "default",
  isPending = false,
  pendingLabel,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const face = "col-start-1 row-start-1 flex items-center justify-center [gap:inherit]";

  return (
    <ButtonPrimitive
      data-slot="button"
      disabled={disabled === true || isPending}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {pendingLabel === undefined ? (
        children
      ) : (
        <span className="grid [gap:inherit]">
          <span aria-hidden={isPending} className={cn(face, isPending && "invisible")}>
            {children}
          </span>
          <span aria-hidden={!isPending} className={cn(face, !isPending && "invisible")}>
            <Spinner aria-hidden data-icon="inline-start" />
            {pendingLabel}
          </span>
        </span>
      )}
    </ButtonPrimitive>
  );
}

export { Button, buttonVariants };
