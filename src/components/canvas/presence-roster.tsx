"use client";

import { PlugZap } from "lucide-react";

import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { otherUsersInRoom } from "@/realtime/store";
import { initialsFrom } from "@/shared/lib/initials";
import { cursorColourFor, toCssColour } from "@/shared/lib/palette";

import { useRealtime } from "./realtime-provider";

import type { Participant } from "@/realtime/message";
import type { RealtimeStatus } from "@/realtime/store";

/**
 * Who else is on this design, in the frame rather than over the canvas.
 *
 * The cursors themselves are Pixi (`render/cursor-layer.ts`) because N moving
 * marks fail every condition of `CLAUDE.md`'s HTML-over-canvas exception. A
 * roster is not one of those: it is one element, in the header, that changes
 * only when somebody joins or leaves.
 *
 * **Subscribed to `participants` and `status`, and nothing else.** Cursors
 * arrive at 5Hz per person and live in the same store; selecting more of it than
 * this would re-render the header at pointer rate to show a list that did not
 * change. `status` is safe to add for the opposite reason — it changes when a
 * socket opens or breaks, which is a handful of times in a session.
 */

/** Beyond this, the rest become a count — a header is not a directory. */
const SHOWN = 4;

/** Stable, so the absent case cannot hand `useStore` a new array every render. */
const NOBODY: Participant[] = [];

interface PresenceRosterProps {
  /** Whose session this is, so the roster can leave them out of it. */
  selfUserId: string;
}

/**
 * What a broken connection has to say for itself.
 *
 * An empty roster is the same shape as being alone, which is why losing the
 * socket used to be invisible: you went on editing, nobody saw it, and nothing
 * on the screen differed from a quiet afternoon by yourself. In a tool whose
 * premise is watching each other work, ceasing to is the one state that must not
 * look like the ordinary one.
 *
 * Only the two states worth interrupting for. `"open"` is the normal case and
 * says nothing; `"connecting"` is a second at page load and would flash;
 * `"unavailable"` is a design with no room at all, where there is nothing to be
 * disconnected FROM and a warning would be a lie.
 */
export const CONNECTION_NOTICE: Record<RealtimeStatus, { label: string; title: string } | null> = {
  // Total rather than partial, so adding a status to `RealtimeStatus` fails the
  // build until somebody decides whether it is worth saying out loud.
  open: null,
  connecting: null,
  unavailable: null,
  reconnecting: {
    label: "Reconnecting",
    title: "Lost the connection to this room. Your edits are still being saved.",
  },
  refused: {
    label: "Not connected",
    title: "This room is not available to you. Your edits are still being saved.",
  },
};

export function PresenceRoster({ selfUserId }: PresenceRosterProps) {
  const participants = useRealtime((state) => state.participants, NOBODY);
  const status = useRealtime((state) => state.status, "unavailable");
  const others = otherUsersInRoom(participants, selfUserId);

  const notice = CONNECTION_NOTICE[status];
  /*
   * The warning outranks the roster, and replaces it rather than sitting beside
   * it — the roster is empty in both of these states anyway, and two things
   * saying "nobody" is one more than the header has room for.
   *
   * "Your edits are still being saved" is the sentence that matters. It is true
   * (invariant 6, and the autosave is a Server Action that has nothing to do
   * with the socket), and without it a connection warning reads as "stop
   * working", which would be the opposite of what this tool promises.
   */
  if (notice) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                className="mr-1 flex items-center gap-1.5 text-xs text-muted-foreground"
                aria-live="polite"
              />
            }
          >
            <PlugZap className="size-3.5" aria-hidden />
            {notice.label}
          </TooltipTrigger>
          <TooltipContent>{notice.title}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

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
                    className="size-6 border-2"
                    /* Whoever this is, in the colour the board draws their
                       pointer in — same `cursorColourFor`, so an avatar and a
                       cursor cannot disagree about who is who.

                       A BORDER rather than the inset ring this used to be. Inset
                       was chosen to keep the colour inside the circle and leave
                       the group's outer ring to separate overlapping avatars,
                       and it did neither: an inset shadow paints under the
                       element's own children, so the image — or the fallback's
                       opaque background — covered it. What survived was a two
                       pixel smudge that read as grey at any size. A border
                       reserves the space instead, so the content starts inside
                       it, which is what the inset was reaching for. */
                    style={{ borderColor: colour }}
                  />
                }
              >
                {participant.image != null && <AvatarImage src={participant.image} alt="" />}
                {/* `initialsFrom` already answers the nameless case with `"?"`,
                    and its own note says why: an empty avatar reads as broken
                    where a placeholder reads as unknown. A viewer is told
                    nobody's identity (`visibleTo`), so that is the case they
                    see — a person who is definitely here and cannot be named.
                    Not the same as `HistoryPanel` rendering no avatar at all,
                    which is for an author who is ABSENT rather than unknown. */}
                <AvatarFallback className="text-[0.625rem]">
                  {initialsFrom(name, null)}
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
