export type KeyboardPlatform = "mac" | "other";

export interface KeyNames {
  /** The accelerator: ⌘ on a Mac, Ctrl elsewhere. The handlers accept either. */
  primary: string;
  shift: string;
  alt: string;
  enter: string;
  /** The key that deletes: the handlers accept Backspace and Delete. */
  remove: string;
}

export const KEY_NAMES: Record<KeyboardPlatform, KeyNames> = {
  mac: { primary: "⌘", shift: "⇧", alt: "⌥", enter: "⏎", remove: "⌫" },
  other: { primary: "Ctrl", shift: "Shift", alt: "Alt", enter: "Enter", remove: "Del" },
};

export const toKeyboardPlatform = (userAgent: string): KeyboardPlatform =>
  /Mac|iPhone|iPad/.test(userAgent) ? "mac" : "other";
