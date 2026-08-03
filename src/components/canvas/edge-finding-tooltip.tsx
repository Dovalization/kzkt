"use client";

import { type RefObject } from "react";

import { Flag } from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { worstFindingByEdge } from "@/engine/rules/evaluate";
import { SEVERITY_COLOUR, toCssColour } from "@/render/palette";

import { useFindings } from "./findings-provider";
import { useInteraction } from "./interaction-provider";

interface EdgeFindingTooltipProps {
  /** The board's host, for turning a host-relative rect into a client one. */
  hostRef: RefObject<HTMLElement | null>;
}

/**
 * What the disc on an edge means, on hover.
 *
 * The board carries the mark and this carries the sentence, which is the whole
 * reason the mark can be a disc. Printing the title on the board was built
 * first and measured out: at the middle of a curve the longest shipped title is
 * wider than the gap between the nodes it runs between, so both cards overlapped
 * it — and even bounded by a wrap, a paragraph per flagged edge is a board that
 * nags. `edge-layer` records that in full.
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
export function EdgeFindingTooltip({ hostRef }: EdgeFindingTooltipProps) {
  const hovered = useInteraction((state) => state.hovered);
  const findings = useFindings();

  if (hovered?.kind !== "edgeBadge") return null;

  // The same reduction the disc was drawn from, so the panel cannot name a
  // different finding from the mark that raised it.
  const finding = worstFindingByEdge(findings).get(hovered.id);

  // A finding that stopped firing between the hover and this render — the
  // traffic came down, or the edge was patched. Nothing, rather than a stale
  // claim about a design that no longer makes it.
  if (!finding) return null;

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

  const colour = toCssColour(SEVERITY_COLOUR[finding.severity]);

  return (
    <TooltipProvider>
      <Tooltip open>
        <TooltipContent
          anchor={anchor}
          disableAnchorTracking
          // Above, because the disc sits at the apex of a bow that hangs BELOW
          // the chord — so below would put the panel over the gap between the
          // two nodes the edge connects, which is the one part of the board the
          // reader is using to see what the finding is about.
          side="top"
          sideOffset={6}
          align="center"
          className="w-72 max-w-none flex-col items-stretch gap-0 border bg-popover p-0 text-popover-foreground shadow-lg"
          // No arrow, for the reasons `status-badge-tooltip` lists at length.
          arrowClassName="hidden"
          style={{ borderColor: colour }}
        >
          <span className="flex items-start gap-2 px-3 pt-2.5 pb-1.5">
            <Flag aria-hidden className="mt-0.5 size-4 shrink-0" style={{ color: colour }} />
            <span className="font-semibold">{finding.title}</span>
          </span>
          {/*
            `message` and not `explain`. The claim about THIS design is what a
            hover is for; the paragraph that teaches is four lines long and the
            findings panel already has a disclosure for it.
          */}
          <span className="px-3 pb-2.5 text-xs leading-snug text-muted-foreground">
            {finding.message}
          </span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
