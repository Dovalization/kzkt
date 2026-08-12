"use client";

import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { othersIn } from "@/realtime/store";
import { initialsFrom } from "@/shared/lib/initials";
import { cursorColourFor, toCssColour } from "@/shared/lib/palette";

import { useRealtime } from "./realtime-provider";

import type { Participant } from "@/realtime/message";

/**
 * Who else is on this design, in the frame rather than over the canvas.
 *
 * The cursors themselves are Pixi (`render/cursor-layer.ts`) because N moving
 * marks fail every condition of `CLAUDE.md`'s HTML-over-canvas exception. A
 * roster is not one of those: it is one element, in the header, that changes
 * only when somebody joins or leaves.
 *
 * **Subscribed to `participants` alone, deliberately.** Cursors arrive at 5Hz
 * per person and live in the same store; selecting more of it than this would
 * re-render the header at pointer rate to show a list that did not change.
 */

/** Beyond this, the rest become a count — a header is not a directory. */
const SHOWN = 4;

/** Stable, so the absent case cannot hand `useStore` a new array every render. */
const NOBODY: Participant[] = [];

interface PresenceRosterProps {
  /** Whose session this is, so the roster can leave them out of it. */
  selfUserId: string;
}

export function PresenceRoster({ selfUserId }: PresenceRosterProps) {
  const participants = useRealtime((state) => state.participants, NOBODY);
  const others = othersIn(participants, selfUserId);

  // Nothing at all when you are alone, rather than an empty slot that shifts
  // the header's contents the moment somebody arrives.
  if (others.length === 0) return null;

  return (
    <TooltipProvider>
      <AvatarGroup data-size="sm" className="mr-1">
        {others.slice(0, SHOWN).map((participant) => {
          const colour = toCssColour(cursorColourFor(participant.connectionId));
          const name = participant.name ?? null;

          return (
            <Tooltip key={participant.connectionId}>
              <TooltipTrigger
                render={
                  <Avatar
                    className="size-6"
                    /* Inset, so the colour reads inside the circle and leaves
                       the group's own outer ring to do the overlap separation
                       it is there for. Same `cursorColourFor` the board draws
                       this person's pointer in — one function, so an avatar and
                       a cursor cannot disagree about who is who. */
                    style={{ boxShadow: `inset 0 0 0 2px ${colour}` }}
                  />
                }
              >
                {participant.image != null && <AvatarImage src={participant.image} alt="" />}
                {/* No initials when there is no name: a viewer is told nobody's
                    identity (`visibleTo`), and `initialsFrom`'s placeholder
                    would read as a person actually called that. Colour is the
                    whole of what a viewer gets here, which is also all their
                    cursor carries. */}
                <AvatarFallback
                  className="text-[0.625rem]"
                  style={name === null ? { backgroundColor: colour } : undefined}
                >
                  {name === null ? "" : initialsFrom(name, null)}
                </AvatarFallback>
              </TooltipTrigger>
              <TooltipContent>{name ?? "Someone else is here"}</TooltipContent>
            </Tooltip>
          );
        })}

        {others.length > SHOWN && <AvatarGroupCount>+{others.length - SHOWN}</AvatarGroupCount>}
      </AvatarGroup>
    </TooltipProvider>
  );
}
