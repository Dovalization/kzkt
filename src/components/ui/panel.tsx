import { Lightbulb } from "lucide-react";

import { cn } from "@/shared/utils/cn";

import type { Tone } from "@/shared/lib/colours";
import type { ComponentProps, ReactElement, ReactNode } from "react";

/**
 * The surfaces of everything that floats: a card, a note and a tag. How one opens is a separate
 * matter, so a hover, a click, a mark on the board and a fixed panel all wear the same three.
 */

/** 288 px beside a mark and for a note, 384 px beside the inspector. */
export type PanelWidth = "narrow" | "wide";

interface PanelCardProps extends ComponentProps<"div"> {
  width?: PanelWidth;
}

/**
 * A tone never comes without the icon of its status, so that colour is not the only sign. A bar
 * with no tone has an icon only where the thing has one of its own.
 */
type PanelCardHeaderProps = ComponentProps<"div"> &
  ({ tone?: never; icon?: ReactElement } | { tone: Tone; icon: ReactElement });

interface PanelCardRowProps {
  label: ReactNode;
  children: ReactNode;
}

interface PanelCardSectionProps extends ComponentProps<"div"> {
  heading: ReactNode;
}

const SURFACE = "rounded-lg bg-popover text-popover-foreground shadow-md ring-1";

const PANEL_WIDTH: Record<PanelWidth, string> = { narrow: "w-72", wide: "w-96" };

/** A quiet status colours nothing. */
const BAR_TONE: Record<Tone, string> = {
  "status-idle": "[--panel-bar:var(--muted)] [--panel-tone:var(--foreground)]",
  warning:
    "[--panel-bar:color-mix(in_oklab,var(--warning)_12%,transparent)] [--panel-tone:var(--warning)]",
  "status-shedding":
    "[--panel-bar:color-mix(in_oklab,var(--status-shedding)_12%,transparent)] [--panel-tone:var(--status-shedding)]",
  "status-saturated":
    "[--panel-bar:color-mix(in_oklab,var(--status-saturated)_12%,transparent)] [--panel-tone:var(--status-saturated)]",
  "status-down":
    "[--panel-bar:color-mix(in_oklab,var(--status-down)_12%,transparent)] [--panel-figure:color-mix(in_oklab,var(--status-down)_70%,white)] [--panel-tone:var(--status-down)]",
};

/** The ring of a card takes the tone of its first bar. */
const RING_OF_FIRST_BAR = [
  "ring-foreground/10",
  "has-[>[data-tone=warning]:first-child]:ring-warning/50",
  "has-[>[data-tone=status-shedding]:first-child]:ring-status-shedding/50",
  "has-[>[data-tone=status-saturated]:first-child]:ring-status-saturated/50",
  "has-[>[data-tone=status-down]:first-child]:ring-status-down/50",
];

/** A title bar, a body, and a foot when there is a reason to give. */
export function PanelCard({ width = "wide", className, ...props }: PanelCardProps) {
  return (
    <div
      data-slot="panel-card"
      className={cn(
        "flex flex-col overflow-hidden text-sm",
        SURFACE,
        PANEL_WIDTH[width],
        RING_OF_FIRST_BAR,
        className,
      )}
      {...props}
    />
  );
}

/** The bar: an icon, the title, and the main figure at the right. */
export function PanelCardHeader({
  tone,
  icon,
  className,
  children,
  ...props
}: PanelCardHeaderProps) {
  return (
    <div
      data-slot="panel-card-header"
      data-tone={tone}
      className={cn(
        "flex min-h-10 items-center gap-2 border-b border-border bg-(--panel-bar) px-3 py-2 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-(--panel-tone)",
        BAR_TONE[tone ?? "status-idle"],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </div>
  );
}

export function PanelCardTitle({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-card-title"
      className={cn("min-w-0 text-sm leading-5 font-semibold text-foreground", className)}
      {...props}
    />
  );
}

export function PanelCardFigure({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="panel-card-figure"
      className={cn(
        // Violet on its own tint is under 4.5 to 1, so a tone can lighten the figure.
        "ml-auto pl-2 font-mono text-sm leading-5 font-semibold whitespace-nowrap text-(--panel-figure,var(--panel-tone))",
        className,
      )}
      {...props}
    />
  );
}

export function PanelCardBody({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-card-body"
      className={cn("flex flex-col gap-2 p-3 leading-5", className)}
      {...props}
    />
  );
}

export function PanelCardRows({ className, ...props }: ComponentProps<"dl">) {
  return <dl data-slot="panel-card-rows" className={cn("flex flex-col", className)} {...props} />;
}

/** A label in sentence case, and its value: words as they are, a figure in `PanelFigure`. */
export function PanelCardRow({ label, children }: PanelCardRowProps) {
  return (
    <div
      data-slot="panel-card-row"
      className="flex items-baseline justify-between gap-4 leading-5.5"
    >
      <dt className="min-w-0 text-muted-foreground">{label}</dt>
      <dd className="text-right text-foreground">{children}</dd>
    </div>
  );
}

export function PanelFigure({ className, ...props }: ComponentProps<"span">) {
  return <span className={cn("font-mono whitespace-nowrap", className)} {...props} />;
}

export function PanelCardSection({
  heading,
  className,
  children,
  ...props
}: PanelCardSectionProps) {
  return (
    <div
      data-slot="panel-card-section"
      className={cn("flex flex-col gap-2 not-first:pt-1", className)}
      {...props}
    >
      <p className="leading-5 font-semibold text-foreground">{heading}</p>
      {children}
    </div>
  );
}

interface PanelCardFooterProps extends ComponentProps<"div"> {
  /** The light bulb says why. A note on where a figure comes from brings the mark of that source. */
  icon?: ReactElement;
}

/** Why the answer is what it is, at the foot of a card and across its whole width. */
export function PanelCardFooter({
  icon = <Lightbulb aria-hidden />,
  className,
  children,
  ...props
}: PanelCardFooterProps) {
  return (
    <div
      data-slot="panel-card-footer"
      className={cn(
        "flex items-start gap-2 border-t border-border bg-foreground/2.5 px-3 py-2 text-xs leading-4.5 text-muted-foreground [&>svg]:mt-0.5 [&>svg]:size-3.5 [&>svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon}
      <div>{children}</div>
    </div>
  );
}

/** A few sentences, with no bar. */
export function PanelNote({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-note"
      className={cn(
        "flex flex-col gap-2 p-3 text-sm leading-5 ring-foreground/10",
        SURFACE,
        PANEL_WIDTH.narrow,
        className,
      )}
      {...props}
    />
  );
}

/** One line: the name of a control or of a mark. */
export function PanelTag({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-tag"
      className={cn(
        "flex w-fit items-center gap-1.5 px-2 py-1 text-xs leading-4 whitespace-nowrap ring-foreground/10",
        SURFACE,
        className,
      )}
      {...props}
    />
  );
}
