"use client";

import { useEffect, useState } from "react";

import { useInteraction } from "./interaction-provider";

/** After the focus has moved near what is gone, because a screen reader stops its words for that. */
const SAY_AFTER_MS = 250;
/** Somebody who reads the page later must not find it, when the deletion may be undone. */
const CLEAR_AFTER_MS = 3000;

/**
 * Says to a screen reader that a deletion was made, because the board that shows it is a picture.
 * The region is there from the start, since one that comes with its words in it is not read out.
 */
export function DeletionAnnouncement() {
  const deletionCount = useInteraction((state) => state.deletionCount);
  const [saidCount, setSaidCount] = useState(0);

  useEffect(() => {
    if (deletionCount === 0) return;
    const saying = setTimeout(() => {
      setSaidCount(deletionCount);
    }, SAY_AFTER_MS);
    const clearing = setTimeout(() => {
      setSaidCount(0);
    }, SAY_AFTER_MS + CLEAR_AFTER_MS);
    return () => {
      clearTimeout(saying);
      clearTimeout(clearing);
    };
  }, [deletionCount]);

  return (
    <div role="status" className="sr-only">
      {/* The key makes the words of a second deletion new, and they are read out again. */}
      {saidCount > 0 && <span key={saidCount}>Deleted</span>}
    </div>
  );
}
