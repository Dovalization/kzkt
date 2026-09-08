import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * `clsx` resolves conditionals; `twMerge` resolves conflicts, so a caller's
 * `px-6` beats a component's default `px-4` instead of both landing and the
 * winner depending on stylesheet order.
 *
 * tailwind-merge is v3 deliberately — it is the release that understands
 * Tailwind v4's token syntax. arch-type fixes v2 against Tailwind v4, which
 * silently fails to merge the newer utilities rather than erroring.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
