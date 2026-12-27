"use client";

import { useEffect, useState } from "react";

import { useInteraction } from "./interaction-provider";

import type { DeletionKind } from "@/board/store";

const WORDS: Record<DeletionKind, string> = { deleted: "Deleted", ungrouped: "Ungrouped" };

/** After the focus has moved near what is gone, because a screen reader stops its words for that. */
const SAY_AFTER_MS = 250;
/** Somebody who reads the page later must not find it, when the deletion may be undone. */
const CLEAR_AFTER_MS = 3000;

/**
 * Says to a screen reader that a deletion was made, because the board that shows it is a picture.
 * The region is there from the start, since one that comes with its words in it is not read out.
 */
export function DeletionAnnouncement() {
  const deletion = useInteraction((state) => state.deletion);
  const [said, setSaid] = useState<typeof deletion>(undefined);

  useEffect(() => {
    if (deletion === undefined) return;
    const saying = setTimeout(() => {
      setSaid(deletion);
    }, SAY_AFTER_MS);
    const clearing = setTimeout(() => {
      setSaid(undefined);
    }, SAY_AFTER_MS + CLEAR_AFTER_MS);
    return () => {
      clearTimeout(saying);
      clearTimeout(clearing);
    };
  }, [deletion]);

  return (
    <div role="status" className="sr-only">
      {/* The key makes the words of a second deletion new, and they are read out again. */}
      {said && <span key={said.count}>{WORDS[said.kind]}</span>}
    </div>
  );
}
