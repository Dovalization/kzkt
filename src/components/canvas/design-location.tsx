"use client";

import { createContext, useContext } from "react";

import type { LocalStore } from "@/workspace/local-store";
import type { ReactNode } from "react";

/** Where a design in this browser can be kept: the account's own store, when one is signed in. */
export interface DesignLocation {
  accountStore: LocalStore | undefined;
}

const DesignLocationContext = createContext<DesignLocation | null>(null);

interface DesignLocationProviderProps {
  accountStore: LocalStore | undefined;
  children: ReactNode;
}

export function DesignLocationProvider({ accountStore, children }: DesignLocationProviderProps) {
  const location = { accountStore };
  return <DesignLocationContext value={location}>{children}</DesignLocationContext>;
}

/** `null` for a design that is not in this browser's stores, such as one opened from a remote. */
export function useDesignLocation(): DesignLocation | null {
  return useContext(DesignLocationContext);
}
