"use client";

import { createContext, useContext } from "react";

import type { DesignTurn } from "@/workspace/storage/design-turn";
import type { ReactNode } from "react";

const DesignTurnContext = createContext<DesignTurn | null>(null);

interface DesignTurnProviderProps {
  turn: DesignTurn;
  children: ReactNode;
}

export function DesignTurnProvider({ turn, children }: DesignTurnProviderProps) {
  return <DesignTurnContext value={turn}>{children}</DesignTurnContext>;
}

/** `null` for a board that no other tab can have, such as one in a story. */
export function useDesignTurn(): DesignTurn | null {
  return useContext(DesignTurnContext);
}
