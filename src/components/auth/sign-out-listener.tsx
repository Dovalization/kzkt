"use client";

import { useEffect } from "react";

import { openHomeFresh } from "@/components/auth/open-home-fresh";
import { subscribeToSignOut } from "@/workspace/storage/sign-out";
import { clearWorkspaceKeys } from "@/workspace/storage/workspace-key";

/**
 * When another tab signs out, a tab that holds the key of the account's local designs leaves. It
 * covers a page that does not draw the account, as an error page. `SessionWatch` covers the others.
 */
export function SignOutListener() {
  useEffect(
    () =>
      subscribeToSignOut(() => {
        if (clearWorkspaceKeys()) openHomeFresh();
      }),
    [],
  );
  return null;
}
