"use client";

import { useEffect } from "react";

import {
  claimUnsavedNotice,
  openMenuAfterSignOut,
} from "@/components/auth/open-menu-after-sign-out";
import { toast } from "@/components/ui/toast";
import { subscribeToSignOut } from "@/workspace/storage/sign-out";
import { holdsWorkspaceKey } from "@/workspace/storage/workspace-key";

const isUnsavedNoticeDue = (): boolean => {
  try {
    return claimUnsavedNotice(globalThis.sessionStorage);
  } catch {
    // A browser that refuses session storage kept no mark.
    return false;
  }
};

/**
 * When another tab signs out, a tab that holds the key of the account's local designs leaves. It
 * covers a page that does not draw the account, as an error page. `SessionWatch` covers the others.
 *
 * On the page after it, says once that the last change may not be saved, where it was not in time.
 */
export function SignOutListener() {
  useEffect(() => {
    if (isUnsavedNoticeDue()) {
      toast.add({
        title: "Your last change may not be saved",
        description: "The sign-out came before it was written. Sign in and check your design.",
        type: "warning",
        // Until it is closed: this is often a tab that nobody looks at.
        timeout: 0,
      });
    }

    return subscribeToSignOut(() => {
      if (holdsWorkspaceKey()) void openMenuAfterSignOut();
    });
  }, []);
  return null;
}
