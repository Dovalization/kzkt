"use client";

import { useEffect } from "react";

import { toast } from "@/components/ui/toast";

import {
  setNarrowScreenNoticeDismissed,
  useIsNarrowScreenNoticeDismissed,
} from "./board-preferences";

interface NarrowScreenNoticeProps {
  isShown: boolean;
}

const NOTICE_ID = "narrow-screen-notice";

export const NARROW_SCREEN_TEXT =
  "KZKT is made for a screen that is 1,024 px wide or more. On a narrower screen, some parts do not fit well.";

/** A toast that stays until the user closes it. Closed once, it stays closed in this browser. */
export function NarrowScreenNotice({ isShown }: NarrowScreenNoticeProps) {
  const isDismissed = useIsNarrowScreenNoticeDismissed();

  useEffect(() => {
    if (!isShown || isDismissed) return;

    // The notice also closes when the screen widens or the board unmounts, and neither is a dismissal.
    const closing = { isByTheBoard: false };
    // A frame later, because `Toaster` subscribes to the manager in its own effect, and the manager
    // drops an add that comes before it. When both mount in one commit, this effect runs first.
    const frame = requestAnimationFrame(() => {
      toast.add({
        id: NOTICE_ID,
        type: "info",
        description: NARROW_SCREEN_TEXT,
        timeout: 0,
        onClose: () => {
          if (!closing.isByTheBoard) setNarrowScreenNoticeDismissed(true);
        },
      });
    });

    return () => {
      cancelAnimationFrame(frame);
      closing.isByTheBoard = true;
      toast.close(NOTICE_ID);
    };
  }, [isShown, isDismissed]);

  return null;
}
