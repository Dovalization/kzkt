"use client";

import { useSyncExternalStore } from "react";

import { KEY_NAMES, toKeyboardPlatform } from "@/shared/lib/keys";

import type { KeyboardPlatform, KeyNames } from "@/shared/lib/keys";

const subscribeToNothing = () => () => undefined;

const readPlatform = (): KeyboardPlatform => toKeyboardPlatform(navigator.userAgent);

/** The server cannot know the platform, so it renders the names that are not a Mac's. */
const readServerPlatform = (): KeyboardPlatform => "other";

export function useKeyNames(): KeyNames {
  const platform = useSyncExternalStore(subscribeToNothing, readPlatform, readServerPlatform);
  return KEY_NAMES[platform];
}
