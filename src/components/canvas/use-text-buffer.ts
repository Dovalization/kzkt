"use client";

import { useState } from "react";

/**
 * A local text buffer for a controlled numeric input, decoupled from a
 * `displayValue` fed straight back as the DOM `value` on every keystroke.
 * That round-trip is what turns "0.6" into "06": typing "0." parses to the
 * valid, unremarkable number 0, and redisplaying that number mid-keystroke
 * snaps the input's own text back down to "0", silently dropping the
 * decimal point — the next digit then lands after "0" instead of after "0.".
 *
 * The buffer re-syncs to `displayValue` only when it changes for a reason
 * other than this field's own typing — selecting a different node, undo —
 * via React's own "adjust state while rendering" pattern (compare against
 * the last-seen value, held in state) rather than an effect: a self-driven
 * change that redisplays as the same string it already was leaves the
 * comparison, and the buffer, untouched.
 *
 * `resetText` is for blur. Text that does not parse as a number never reaches
 * the store, so without it a stray "-" stays in the field beside a figure that
 * the design still holds.
 */
export function useTextBuffer(displayValue: string): {
  text: string;
  setText: (raw: string) => void;
  resetText: () => void;
} {
  const [text, setText] = useState(displayValue);
  const [lastSeen, setLastSeen] = useState(displayValue);

  if (lastSeen !== displayValue) {
    setLastSeen(displayValue);
    setText(displayValue);
  }

  const resetText = (): void => {
    setText(displayValue);
  };

  return { text, setText, resetText };
}
