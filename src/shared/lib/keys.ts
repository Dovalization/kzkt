export type KeyboardPlatform = "mac" | "other";

export interface KeyNames {
  /** The accelerator: ⌘ on a Mac, Ctrl elsewhere. The handlers accept either. */
  primary: string;
  shift: string;
  alt: string;
  enter: string;
}

export const KEY_NAMES: Record<KeyboardPlatform, KeyNames> = {
  mac: { primary: "⌘", shift: "⇧", alt: "⌥", enter: "⏎" },
  other: { primary: "Ctrl", shift: "Shift", alt: "Alt", enter: "Enter" },
};

export const toKeyboardPlatform = (userAgent: string): KeyboardPlatform =>
  /Mac|iPhone|iPad/.test(userAgent) ? "mac" : "other";
