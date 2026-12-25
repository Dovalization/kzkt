"use client";

import { useEffect } from "react";

import { askWhetherSignedIn } from "@/components/auth/ask-whether-signed-in";
import { openMenuAfterSignOut } from "@/components/auth/open-menu-after-sign-out";
import { announceSignOut, subscribeToSignOut } from "@/workspace/storage/sign-out";
import { subscribeToUnauthorized } from "@/workspace/storage/unauthorized";

interface SessionWatchProps {
  /** The account's "My local designs", or `null` for an account with none. */
  workspaceId: string | null;
}

/**
 * Signs a tab out when its session ended without the account menu: it expired, or its cookie went.
 * It also leaves when another tab signs out, because the page shows the account, whatever it opened.
 *
 * It asks once when it mounts, each time the tab becomes visible, and each time a server answers
 * 401. It does not poll. Mounted only on a page drawn for a signed-in account.
 */
export function SessionWatch({ workspaceId }: SessionWatchProps) {
  useEffect(() => {
    const forgetAccountIfSignedOut = async () => {
      if (await askWhetherSignedIn()) return;
      announceSignOut(workspaceId);
      await openMenuAfterSignOut();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void forgetAccountIfSignedOut();
    };

    // Also the first read of the session that may refresh a credential, which a page render may not.
    void forgetAccountIfSignedOut();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    const unsubscribeFromUnauthorized = subscribeToUnauthorized(
      () => void forgetAccountIfSignedOut(),
    );
    const unsubscribeFromSignOut = subscribeToSignOut(() => void openMenuAfterSignOut());
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      unsubscribeFromUnauthorized();
      unsubscribeFromSignOut();
    };
  }, [workspaceId]);

  return null;
}
