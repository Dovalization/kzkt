"use client";

import { Separator } from "@/components/ui/separator";
import { toCssColour, TRACK_COLOUR } from "@/render/palette";

/**
 * What the colours on a track mean, in the order they get worse.
 *
 * Drawn from `TRACK_COLOUR` rather than from Tailwind tokens, so the key and the
 * canvas cannot drift — the one failure mode `palette` calls worse than having
 * no legend at all.
 */
const TRACK_KEY: [keyof typeof TRACK_COLOUR, string][] = [
  ["healthy", "keeping up"],
  ["degraded", "retrying"],
  ["failing", "losing requests"],
];

/**
 * The health ramp, as three chips.
 *
 * The board's colours mean how traffic is FARING, not which class it is — the
 * reallocation that made this key necessary. A reader who has learnt the old one
 * has to be told, and a reader who has learnt neither gets it here.
 *
 * Its own file rather than living in `workload-panel.tsx`. Both the editable
 * panel and `scenario-workload-panel.tsx`'s read-only one need this same key,
 * and `workload-panel.tsx` also renders `ScenarioWorkloadPanel` — importing
 * this from either panel file would have made the two import each other.
 */
export function TrackHealthKey() {
  return (
    <>
      <Separator className="opacity-60" />
      <div className="flex flex-col gap-1 pt-3">
        <span className="text-sm text-muted-foreground">Track colour</span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {TRACK_KEY.map(([level, meaning]) => (
            <span
              key={level}
              className="flex items-center gap-1.5 text-sm text-muted-foreground/70"
            >
              <span
                aria-hidden
                className="h-[3px] w-4 shrink-0 rounded-full"
                style={{ backgroundColor: toCssColour(TRACK_COLOUR[level]) }}
              />
              {meaning}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}
