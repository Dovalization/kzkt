"use client";

import { useEffect } from "react";

import { openHomeFresh } from "@/components/auth/open-home-fresh";
import { subscribeToSignOut } from "@/workspace/storage/sign-out";

/** When another tab signs out, a tab that holds the key of the account's local designs leaves. */
export function SignOutListener() {
  useEffect(() => subscribeToSignOut(openHomeFresh), []);
  return null;
}
