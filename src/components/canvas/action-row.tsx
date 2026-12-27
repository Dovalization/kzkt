"use client";

import { createContext, useContext } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/** Inside it, each action shows its name beside its icon, one to a row. */
export const NamedActions = createContext(false);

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
   * The full phrase, which is the visible name only inside `NamedActions`.
   *
   * Carried as `aria-label`, and as a tag where the icon is all that shows.
   */
  label: string;
  onClick?: (() => void) | undefined;
}

/**
 * One action, as an icon, or as a row with its name inside `NamedActions`.
 *
 * Small and quiet until hovered, because these sit on the same line as the
 * branch name and a row of lit buttons would out-shout the thing they are
 * about.
 */
export function ActionRow({ icon, label, onClick, tone, disabled }: ActionRowProps) {
  const isNamed = useContext(NamedActions);
  const shape = isNamed
    ? "min-h-8 w-full gap-2 rounded-md px-2.5 py-1.5 text-left text-sm"
    : "size-6 justify-center rounded-sm";
  const row = (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "focus-ring flex items-center transition-colors focus-visible:ring-inset",
        shape,
        "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
        disabled ? "text-muted-foreground" : "cursor-pointer",
        !disabled &&
          (tone === "destructive"
            ? "text-destructive hover:bg-destructive/10"
            : cn(
                "text-muted-foreground hover:text-foreground",
                isNamed ? "hover:bg-accent/50" : "hover:bg-accent",
              )),
      )}
    >
      {icon}
      {isNamed && <span className="text-foreground">{label}</span>}
    </button>
  );
  if (isNamed) return row;

  return (
    <Tooltip>
      <TooltipTrigger render={row} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
