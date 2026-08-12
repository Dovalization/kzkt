import Link from "next/link";

import { Eye } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { Badge } from "@/components/ui/badge";

import { LegendPopover } from "./legend-popover";
import { PresenceRoster } from "./presence-roster";

import type { ReactNode } from "react";

interface WorkspaceHeaderProps {
  /** `AccountPanel`, server-rendered and handed through — see `Workspace`. */
  account: ReactNode;
  /** `SharePanel`, absent for a viewer and for every scene but `"design"`. */
  share?: ReactNode;
  /**
   * `HistoryPanel`. Absent for every scene but `"design"` — a scenario's row is
   * scratch state for an attempt, not a document with a record — and present
   * for a viewer, unlike `share`: reading what happened is not the disclosure
   * this phase gated, authorship is, and that is withheld in the query.
   */
  history?: ReactNode;
  /** True when the viewer's role is `"viewer"` — see `designRoleFor`. */
  readOnly: boolean;
  /**
   * Whose session this is, so `PresenceRoster` can leave them out of the room
   * it shows. Absent for a scene with no room — a scenario joins none.
   */
  selfUserId?: string | undefined;
}

/**
 * The page header: where you are, who you are, and who else can see this.
 *
 * These used to be a strip inside the inspector, which meant collapsing the
 * inspector took the account menu with it. They belong to the page rather than
 * to the panel, so they sit above both it and the board.
 *
 * Opening the inspector is NOT here — that control belongs on the thing it
 * opens, so it can stay in reach at the board's edge once the panel is gone.
 * See `InspectorToggle`. With it went the last hook in this file, which is why
 * there is no `"use client"`: it renders `account` and `share`, both already
 * server-rendered nodes.
 *
 * **`history` and `share` are wrapped in fragments, and that is not
 * decoration.** Both are client components handed down as props from a server
 * component, so they cross the RSC boundary as client references and are
 * re-created on the client — arriving without the internal "already checked for
 * a key" mark that `jsx` puts on children written inline here. Dropped straight
 * into this row they are unkeyed elements in a children array, and the
 * reconciler says so: every child in a list should have a unique key. The
 * fragment is what the array holds instead, and it IS written here, so it
 * carries the mark and the node inside it stops being an array element at all.
 * `account` needs no wrapper: it is a server component, so what crosses is its
 * rendered output rather than a reference to be re-created.
 */
export function WorkspaceHeader({
  account,
  share,
  history,
  readOnly,
  selfUserId,
}: WorkspaceHeaderProps) {
  return (
    <header className="flex h-12 w-full shrink-0 items-center gap-2 border-b border-border bg-card px-4">
      <Link
        href={sceneHref.menu()}
        className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
      >
        System Design Canvas
      </Link>

      <div className="ml-auto flex items-center gap-2">
        {/* Leftmost of the right-hand group, because it is the only thing here
            that changes on its own — a control moving under the hand reaching
            for it is worse than one sitting past a list that grew. */}
        {selfUserId !== undefined && <PresenceRoster selfUserId={selfUserId} />}

        <>{history}</>

        {/* A viewer sees why they can't edit; an owner/editor sees who else
            can. Never both — the badge states a fact about the whole
            document, `SharePanel` is a control for changing it.

            Filled rather than outlined, because it stands exactly where the
            Share *button* stands for everyone else: two outlined pills in the
            same slot read as two controls, and this one does nothing when you
            press it. */}
        {readOnly ? (
          <Badge variant="secondary" className="h-7 shrink-0 gap-1.5 px-2.5 text-xs">
            <Eye aria-hidden className="size-3.5 text-muted-foreground" />
            View only
          </Badge>
        ) : (
          <>{share}</>
        )}

        <LegendPopover />

        {account}
      </div>
    </header>
  );
}
