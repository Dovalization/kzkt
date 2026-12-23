"use client";

import { useEffect } from "react";

import { z } from "zod";

import { openHomeFresh } from "@/components/auth/open-home-fresh";
import { SESSION_READ_PATH } from "@/shared/infra/session-read";
import { announceSignOut, subscribeToSignOut } from "@/workspace/storage/sign-out";
import { subscribeToUnauthorized } from "@/workspace/storage/unauthorized";
import { clearWorkspaceKeys } from "@/workspace/storage/workspace-key";

/** Auth.js answers `null` when there is no session. */
const SessionAnswer = z.object({ user: z.object({}) }).nullable();

/** `true` unless the server says there is no session: a failed request is not a sign-out. */
const askWhetherSignedIn = async (): Promise<boolean> => {
  try {
    const response = await fetch(SESSION_READ_PATH, { cache: "no-store" });
    if (!response.ok) return true;
    const answer = SessionAnswer.safeParse(await response.json());
    return !answer.success || answer.data !== null;
  } catch {
    return true;
  }
};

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
      openHomeFresh();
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
    const unsubscribeFromSignOut = subscribeToSignOut(() => {
      clearWorkspaceKeys();
      openHomeFresh();
    });
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      unsubscribeFromUnauthorized();
      unsubscribeFromSignOut();
    };
  }, [workspaceId]);

  return null;
}
