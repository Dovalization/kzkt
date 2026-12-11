"use client";

import { useEffect } from "react";

import { subscribeToSignOut } from "@/workspace/storage/sign-out";

/** A full load of `/`, so nothing the tab read from the account's local designs stays in memory. */
const openHomeFresh = (): void => {
  window.location.assign("/");
};

/** When another tab signs out, a tab that holds the key of the account's local designs leaves. */
export function SignOutListener() {
  useEffect(() => subscribeToSignOut(openHomeFresh), []);
  return null;
}
