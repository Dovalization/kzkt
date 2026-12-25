"use client";

import { useEffect, useState } from "react";

import { DesignTurnProvider } from "@/components/canvas/design-turn-context";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { DesignMessage } from "@/components/workspace/design-message";
import { createDesignTurn } from "@/workspace/storage/design-turn";

import type { ReactNode } from "react";

interface OneTabProps {
  /** One name for each design, from `toDesignLockName` or `toAttemptLockName`. */
  lockName: string;
  thing: "design" | "scenario";
  /** What is opening, for the accessible name. */
  label: string;
  /** Not mounted before this tab has the design, so it reads and writes nothing while it waits. */
  children: ReactNode;
}

/** A design that is open in one tab at a time. A second tab says so, and opens it when the first lets go. */
export function OneTab({ lockName, thing, label, children }: OneTabProps) {
  const [turn] = useState(createDesignTurn);
  const [status, setStatus] = useState<"asking" | "waiting" | "open">("asking");

  useEffect(() => {
    const asking = new AbortController();
    const onWaiting = () => {
      if (!asking.signal.aborted) setStatus("waiting");
    };
    void turn.take(lockName, { signal: asking.signal, onWaiting }).then(
      (isTaken) => {
        if (isTaken) setStatus("open");
      },
      // A browser that cannot answer is one with no locks.
      () => {
        setStatus("open");
      },
    );
    return () => {
      asking.abort();
    };
  }, [turn, lockName]);

  // Not in the effect above: a rename changes the name, and the design stays with this tab.
  useEffect(
    () => () => {
      turn.release();
    },
    [turn],
  );

  if (status !== "open") {
    // One region for both, because a screen reader says what changes in one that it knows already.
    return (
      <div role="status" className="contents">
        {status === "asking" ? (
          <BoardSkeleton label={label} />
        ) : (
          <DesignMessage
            title={`This ${thing} is already open in another tab.`}
            fault="edge"
            action={null}
          >
            Close it there, and it opens here.
          </DesignMessage>
        )}
      </div>
    );
  }
  return <DesignTurnProvider turn={turn}>{children}</DesignTurnProvider>;
}
