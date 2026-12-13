"use client";

import { useEffect } from "react";

import { z } from "zod";

import { openHomeFresh } from "@/components/auth/open-home-fresh";
import { announceSignOut } from "@/workspace/storage/sign-out";
import { subscribeToUnauthorized } from "@/workspace/storage/unauthorized";

/** Auth.js answers `null` when there is no session. */
const SessionAnswer = z.object({ user: z.object({}) }).nullable();

/** `true` unless the server says there is no session: a failed request is not a sign-out. */
const askWhetherSignedIn = async (): Promise<boolean> => {
  try {
    const response = await fetch("/api/auth/session", { cache: "no-store" });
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
 *
 * It asks once each time the tab becomes visible, and each time a server answers 401. It does not
 * poll. Mounted only on a page drawn for a signed-in account.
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

    document.addEventListener("visibilitychange", handleVisibilityChange);
    const unsubscribe = subscribeToUnauthorized(() => void forgetAccountIfSignedOut());
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      unsubscribe();
    };
  }, [workspaceId]);

  return null;
}
