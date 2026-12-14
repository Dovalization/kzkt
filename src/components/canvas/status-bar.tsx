"use client";

import { CircleX, TriangleAlert } from "lucide-react";

import { BranchNotice } from "@/components/canvas/branch-notice";
import { ConflictDialog } from "@/components/canvas/conflict-dialog";
import { CommitItem, GitControls, SyncItem } from "@/components/canvas/git-controls";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { useBottomPanel } from "./bottom-panel";
import { useFindings, useFindingsWithheld } from "./findings-provider";

import type { Severity } from "kzkt/registry/rule";
import type { ReactNode } from "react";

/**
 * The strip along the bottom: where this document is, and what is wrong with it.
 *
 * **An editor's status bar, deliberately.** The things it carries are the same
 * things one carries — which branch you are on, whether it is clean, whether it
 * has travelled, how many problems there are — and a user who has used one
 * already knows what a `*` after a branch name means. Phase 33.
 *
 * It replaces two things in the header: the repository state, which was a
 * sentence where an icon and a branch name say more in less space, and the
 * design's file name, which named the one thing on screen that was never in
 * question.
 *
 * **Left is about the document's place; right is about the version of it.**
 * That split is what stops this becoming a shelf: an item earns its way in by
 * answering "where am I" or "what am I looking at", and the simulation's own
 * readings — p99, error rate — answer neither. They stay in the traffic bar,
 * beside the traffic that produced them.
 */

interface StatusItemProps {
  /** Present when the item does something. Absent renders a `span`. */
  onClick?: (() => void) | undefined;
  className?: string | undefined;
  /**
   * Optional because Base UI's `render` supplies them: a `PopoverTrigger`
   * clones this element and passes its own children in, so the element written
   * at the call site legitimately has none.
   */
  children?: ReactNode;
  "aria-label"?: string | undefined;
  title?: string | undefined;
  /**
   * Present when the item shows something on hover as well as on press.
   *
   * Named rather than spread from `ComponentProps<'button'>`: an item on this
   * bar has a small, deliberate surface, and widening it to every DOM handler
   * invites the next control to bring behaviour the bar has not agreed to.
   */
  onMouseEnter?: (() => void) | undefined;
  onMouseLeave?: (() => void) | undefined;
  onFocus?: (() => void) | undefined;
  onBlur?: (() => void) | undefined;
}

interface StatusBarProps {
  /**
   * What this file says about itself, when there is anything to say — the
   * commit it was read at, and any mark on how it was written. Server-rendered
   * and handed through, so nothing here reads a session.
   */
  provenance?: ReactNode;
}

export function StatusBar({ provenance }: StatusBarProps) {
  return (
    <footer
      className="status-bar flex h-6 w-full shrink-0 items-center gap-1 border-t border-border bg-card px-2 text-xs"
      role="region"
      aria-label="Status"
    >
      {/*
        Renders nothing, and lives here because this is the one component that
        is always mounted inside the repository binding — which is what it has
        to read to know whether a branch the address named exists anywhere.
      */}
      <BranchNotice />
      {/*
        Also renders nothing until it has something to say, and lives here for
        the same reason: this is the one component always mounted inside the
        repository binding. It opens ONLY on divergence — see the module note.
      */}
      <ConflictDialog />

      <GitControls />
      {/* Beside the branch, the way an editor puts it: the branch says where
          you are, and this reconciles it with the repository — in whichever
          direction that turns out to mean. */}
      <SyncItem />
      <IssueCounts />

      <div className="ml-auto flex items-center gap-1 text-muted-foreground-subtle">
        {provenance}
        <CommitItem />
      </div>
    </footer>
  );
}

/**
 * One item, so every slot in this bar is the same height and the same hover.
 *
 * A `button` when it does something and a `span` when it does not, rather than
 * a disabled button: a control that never fires is chrome that looks like a
 * control, and the difference is what a keyboard user is walking through.
 */
export function StatusItem({ onClick, className, children, ...props }: StatusItemProps) {
  const shape = cn(
    "flex h-6 items-center gap-1.5 rounded-sm px-2 font-mono text-xs whitespace-nowrap",
    className,
  );

  if (!onClick) {
    return (
      <span className={shape} {...props}>
        {children}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        shape,
        "transition-colors hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Errors and warnings, counted, in the place an editor puts them.
 *
 * **Both are shown at zero**, which is the one place this bar deliberately does
 * NOT go quiet. `⊗ 0 ⚠ 0` is a statement — the design has been checked and
 * nothing fired — where an empty slot is indistinguishable from a tool that has
 * not looked. Everything else here appears only when it has something to say.
 *
 * `info` findings are counted with warnings rather than given a third slot, for
 * the reason an editor does the same: two numbers are read at a glance and
 * three are read one at a time.
 */
function IssueCounts() {
  const findings = useFindings();
  const isWithheld = useFindingsWithheld();
  const { select } = useBottomPanel();

  const count = (severity: Severity) =>
    findings.filter((each) => each.severity === severity).length;
  const errors = count("error");
  const others = count("warn") + count("info");
  // A scenario withholds its findings, and zeros there would say nothing fired.
  if (isWithheld) return null;

  return (
    <StatusItem
      onClick={() => {
        select("issues");
      }}
      aria-label={`${errors.toString()} errors, ${others.toString()} warnings — open Issues`}
      className="text-muted-foreground"
    >
      <CircleX
        aria-hidden
        className={cn("size-3.5", errors > 0 && TEXT_TONE["status-saturated"])}
      />
      {errors}
      <TriangleAlert aria-hidden className={cn("ml-1 size-3.5", others > 0 && TEXT_TONE.warning)} />
      {others}
    </StatusItem>
  );
}
