import { X } from "lucide-react";

/**
 * The tint, the ring and the icon of a failure, so that the red toast and the message in a window
 * cannot drift apart.
 */
export const FAILURE_TINT =
  "bg-[color-mix(in_oklab,var(--destructive)_12%,var(--popover))] ring-destructive/40";

/** The line over what was said, at the foot of the card. */
export const FAILURE_DETAIL_EDGE = "border-t border-destructive/25 px-3.5 py-2";

export const FAILURE_ICON = <X aria-hidden className="size-5 text-destructive" />;
