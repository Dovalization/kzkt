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
export function ActionRow({ icon, label, onClick, tone, disabled }: ActionRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "focus-ring flex size-6 items-center justify-center rounded-sm transition-colors focus-visible:ring-inset",
        "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
        disabled ? "text-muted-foreground" : "cursor-pointer",
        !disabled &&
          (tone === "destructive"
            ? "text-destructive hover:bg-destructive/10"
            : "text-muted-foreground hover:bg-accent hover:text-foreground"),
      )}
    >
      {icon}
    </button>
  );
}
