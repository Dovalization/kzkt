import { Lightbulb } from "lucide-react";

import { BACKGROUND_TONE, STATUS_COLOUR } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

interface PanelRowProps {
  label: ReactNode;
  value: ReactNode;
  /** The value is words rather than a figure, so it keeps the sans face and can take two lines. */
  isWords?: boolean;
}

interface PanelHeadingProps {
  children: ReactNode;
}

interface PanelGroupHeadingProps {
  children: ReactNode;
}

interface PanelLineProps {
  children: ReactNode;
}

interface PanelFooterProps {
  children: ReactNode;
}

interface UtilisationMeterProps {
  utilisation: number;
  /** Where the node starts to shed, as a share. Absent when it sheds nothing before it saturates. */
  shedAbove: number | undefined;
}

/** The answer of a panel, over a rule. Its icon and its words come from the cell. */
export function PanelHeading({ children }: PanelHeadingProps) {
  return (
    <div className="flex items-center gap-2 border-b border-border pb-2 text-base leading-[22px] font-semibold text-foreground [&_svg]:size-4 [&_svg]:shrink-0">
      {children}
    </div>
  );
}

/** A label, and a figure right-aligned in the mono face. */
export function PanelRow({ label, value, isWords = false }: PanelRowProps) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sm leading-[22px]">
      <span className={cn("text-muted-foreground", isWords ? "shrink-0" : "min-w-0 truncate")}>
        {label}
      </span>
      <span className={cn("text-right", isWords ? "font-sans" : "font-mono whitespace-nowrap")}>
        {value}
      </span>
    </div>
  );
}

export function PanelGroupHeading({ children }: PanelGroupHeadingProps) {
  return <p className="mt-2.5 text-sm leading-5 font-semibold text-foreground">{children}</p>;
}

/** A sentence of the panel's own, where there are no figures to show. */
export function PanelLine({ children }: PanelLineProps) {
  return <p className="text-sm leading-5 text-muted-foreground">{children}</p>;
}

/** Why the answer is what it is, at the foot of the panel and across its whole width. */
export function PanelFooter({ children }: PanelFooterProps) {
  return (
    <div className="-mx-3 -mb-3 mt-1 flex items-start gap-2 rounded-b-lg border-t border-border/70 bg-foreground/[0.025] px-3 py-2 text-xs leading-[18px] text-muted-foreground">
      <Lightbulb aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

/**
 * How full the node is, with a tick where it starts to shed and one where it saturates. The rows
 * under it are its legend, so it carries no labels of its own. Above 100% it is full.
 */
export function UtilisationMeter({ utilisation, shedAbove }: UtilisationMeterProps) {
  const filledPercent = Math.min(Math.max(utilisation, 0), 1) * 100;
  const shedTickPercent = shedAbove === undefined ? undefined : shedAbove * 100;

  return (
    <div
      aria-hidden
      data-slot="utilisation-meter"
      className="relative my-1 h-1.5 rounded-full bg-foreground/10"
    >
      <span
        data-slot="utilisation-fill"
        className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground"
        style={{ width: `${String(filledPercent)}%` }}
      />
      {shedTickPercent !== undefined && (
        <span
          data-slot="shed-tick"
          className={cn(
            "absolute -inset-y-[3px] w-0.5 rounded-[1px]",
            BACKGROUND_TONE[STATUS_COLOUR.shedding],
          )}
          style={{ left: `${String(shedTickPercent)}%` }}
        />
      )}
      <span
        data-slot="saturation-tick"
        className={cn(
          "absolute -inset-y-[3px] right-0 w-0.5 rounded-[1px]",
          BACKGROUND_TONE[STATUS_COLOUR.saturated],
        )}
      />
    </div>
  );
}
