"use client";

import { type RefObject } from "react";

import { RotateCwFadingClock } from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { edgeById } from "@/design/lookup";
import { borderTone, MODE_COLOUR, SEVERITY_COLOUR, textTone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";
import { worstFindingBySubject } from "@/simulation/rules/findings-pipeline";

import { useFindings } from "./findings-provider";
import { useInteraction } from "./interaction-provider";
import { useSolvedDesign } from "./solution-provider";
import { StatusIcon } from "./status-icon";

interface EdgeStatusTooltipProps {
  /** The board's host, for turning a host-relative rect into a client one. */
  hostRef: RefObject<HTMLElement | null>;
}

/**
 * What the disc on an edge means, on hover.
 *
 * The board carries the disc and this carries the sentence — the whole reason
 * the disc needs no label of its own. Printing the title on the board was
 * built first and measured out: at the middle of a curve the longest shipped
 * title is wider than the gap between the nodes it runs between, so both
 * cards overlapped it — and even bounded by a wrap, a paragraph per flagged
 * edge is a board that nags. `edge-layer` records that in full.
 *
 * ── Why this is a second component and not a prop ────────────
 *
 * `status-badge-tooltip` is the same shape and reads different things: a badge
 * has a label, a figure and a description, where a finding has a title, a claim
 * and a paragraph that teaches. Two readers, two sources, one shell — which by
 * the rule of three is a duplication to leave alone until a third arrives.
 *
 * Everything that earned HTML-over-canvas its exception applies here unchanged,
 * and the test is in `CLAUDE.md`: ONE element rather than N, anchored to a
 * SCREEN rect captured on hover rather than to a world position, and alive only
 * while hovering — which is never while the camera moves, since
 * `viewport-controls` clears hover the moment a gesture starts.
 */
export function EdgeStatusTooltip({ hostRef }: EdgeStatusTooltipProps) {
  const hovered = useInteraction((state) => state.hovered);
  const findings = useFindings();
  // The solved design, which is the one the disc was drawn from.
  const design = useSolvedDesign();

  if (hovered?.kind !== "edgeBadge") return null;

  // The same reduction the disc was drawn from, so the panel cannot name a
  // different finding from the disc that raised it.
  const finding =
    hovered.mark === "finding"
      ? worstFindingBySubject(findings, "edge").get(hovered.id)
      : undefined;

  /*
   * A disc that stopped existing between the hover and this render.
   *
   * BOTH kinds need this and only the finding had it, which showed up the first
   * time the mode disc was undone out from under a stationary pointer: the edge
   * went back to `sync`, the disc vanished, and a panel explaining asynchrony
   * stayed on screen. Hover is only cleared by the pointer MOVING, so anything
   * the keyboard or a command can remove has to be re-checked here — the same
   * defence `status-badge-tooltip` makes for a packed badge row.
   */
  const isStillAsync = edgeById(design, hovered.id)?.mode === "async";
  if (hovered.mark === "finding" ? !finding : !isStillAsync) return null;

  const { screen } = hovered;
  const anchor = {
    getBoundingClientRect: () => {
      const bounds = hostRef.current?.getBoundingClientRect();

      return new DOMRect(
        (bounds?.left ?? 0) + screen.minX,
        (bounds?.top ?? 0) + screen.minY,
        screen.maxX - screen.minX,
        screen.maxY - screen.minY,
      );
    },
  };

  /*
   * What each disc says, keyed off the same `mark` the hit test reported.
   *
   * The async copy is the only place on the board that states the consequence
   * rather than the setting. "Asynchronous" alone is a restatement of a field
   * the panel already shows; what a reader needs is that the caller does not
   * wait — which is why this edge has no `callerWaitMs`, can never be on the
   * critical path, and why a chain that misses its deadline can look identical
   * to one that does not.
   */
  const panel =
    finding !== undefined
      ? {
          tone: SEVERITY_COLOUR[finding.severity],
          title: finding.title,
          // `message` and not `explain`. The claim about THIS design is what a
          // hover is for; the paragraph that teaches is four lines long and the
          // findings panel already has a disclosure for it.
          body: finding.message,
        }
      : {
          tone: MODE_COLOUR,
          title: "Asynchronous",
          body: "The caller hands this off and does not wait, so it sits outside the latency budget entirely — and never on the critical path.",
        };

  return (
    <TooltipProvider>
      <Tooltip open>
        <TooltipContent
          anchor={anchor}
          disableAnchorTracking
          // Above, because both discs sit on a bow that hangs BELOW the chord —
          // so below would put the panel over the gap between the two nodes the
          // edge connects, which is the one part of the board the reader is
          // using to see what the disc is about.
          side="top"
          sideOffset={6}
          align="center"
          className={cn(
            "w-72 max-w-none flex-col items-stretch gap-0 border bg-popover p-0 text-popover-foreground shadow-lg",
            borderTone({ tone: panel.tone }),
          )}
          // No arrow, for the reasons `status-badge-tooltip` lists at length.
          arrowClassName="hidden"
        >
          <span className="flex items-start gap-2 px-3 pt-2.5 pb-1.5">
            {finding !== undefined ? (
              <StatusIcon
                severity={finding.severity}
                aria-hidden
                className={cn("mt-0.5 size-4 shrink-0", textTone({ tone: panel.tone }))}
              />
            ) : (
              // The same icon `asyncIcon` draws in `type-icons.ts` — see there for why.
              <RotateCwFadingClock
                aria-hidden
                className={cn("mt-0.5 size-4 shrink-0", textTone({ tone: panel.tone }))}
              />
            )}
            <span className="font-semibold">{panel.title}</span>
          </span>
          <span className="px-3 pb-2.5 text-xs leading-snug text-muted-foreground">
            {panel.body}
          </span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
