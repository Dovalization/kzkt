"use client";

import { createContext } from "react";

/**
 * Inside a card, a name that would open or lead somewhere is plain text: a card has nothing to
 * press, and text stays in what a screen reader reads.
 */
export const PlainNamesContext = createContext(false);
