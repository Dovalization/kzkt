"use client";

import { OneTab } from "@/components/workspace/one-tab";
import { toAttemptLockName } from "@/workspace/storage/design-turn";

import type { ReactNode } from "react";

interface ScenarioInTurnProps {
  scenarioId: string;
  title: string;
  children: ReactNode;
}

/** A scenario has one attempt in a browser, so it is open in one tab at a time, as a design is. */
export function ScenarioInTurn({ scenarioId, title, children }: ScenarioInTurnProps) {
  const lockName = toAttemptLockName(scenarioId);
  return (
    <OneTab thing="scenario" lockName={lockName} label={title}>
      {children}
    </OneTab>
  );
}
