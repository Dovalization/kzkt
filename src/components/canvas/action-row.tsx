"use client";

import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

interface ActionRowProps {
  icon: ReactNode;
  /**
   * Paint it as what it destroys.
   *
   * The trash sat in the same grey as Push and Publish, which made the one
   * irreversible control on the row the least distinguishable thing on it —
   * and a colour is the cue somebody reads BEFORE the pointer arrives, unlike
   * the dialog behind it.
   */
  tone?: "destructive";
  /**
   * Present but unavailable, with the reason as its label.
   *
   * Rows that lost their trash entirely went ragged, and an absent control
   * teaches nothing — a greyed one with `Cannot delete the default branch` on
   * hover answers the question the missing one raised.
   */
  disabled?: boolean;
  /**
   * A figure the action is ABOUT, set beside the icon.
   *
   * Push carried its count as a separate `↑3` earlier in the row, which said
   * the number twice — once as a mark and once on the control that acts on it
   * — and put a figure between the branch and the actions where it read as
   * part of neither.
   */
  count?: number;
  /**
   * The full phrase, because the icon is the only visible label.
   *
   * Carried as both `aria-label` and `title`: read aloud for anyone who cannot
   * see it, and on hover for anyone who can but does not recognise the glyph.
   */
  label: string;
  onClick?: (() => void) | undefined;
}

/**
 * One action, as an icon.
 *
 * Small and quiet until hovered, because these sit on the same line as the
 * branch name and a row of lit buttons would out-shout the thing they are
 * about.
 */
export function ActionRow({ icon, label, onClick, tone, disabled, count }: ActionRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "focus-ring flex h-6 items-center justify-center rounded-sm transition-colors focus-visible:ring-inset",
        count === undefined ? "w-6" : "pr-1 pl-1.5",
        "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
        disabled ? "text-muted-foreground" : "cursor-pointer",
        !disabled &&
          (tone === "destructive"
            ? "text-destructive hover:bg-destructive/10"
            : "text-muted-foreground hover:bg-accent hover:text-foreground"),
      )}
    >
      {/*
        The icon paints OVER the count, which is why it needs a stacking
        context of its own: the two are siblings, so DOM order alone would put
        the later one in front.
      */}
      <span className="relative z-10 flex">{icon}</span>

      {/*
        A badge rather than a bare figure, overlapping the icon rather than
        sitting beside it.

        Loose alongside, it read as a second unrelated mark — the same thing the
        standalone `↑3` was doing one position earlier in the row. Tucked under
        the arrow it reads as a property OF the action, which is the whole point
        of moving it here. Smaller than the icon and sitting on its baseline —
        `self-end` rather than the row's `items-center` — so it reads as a
        subscript on the arrow rather than a second item on the line. The arrow
        is what you press; the number is what it is about.
      */}
      {count !== undefined && (
        <span className="-ml-1.5 self-end rounded-full bg-muted px-[3px] py-0.5 font-mono text-[10px] leading-none">
          {count}
        </span>
      )}
    </button>
  );
}
