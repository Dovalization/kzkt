"use client";

import { useEffect } from "react";
import { unstable_isUnrecognizedActionError } from "next/navigation";

import { toast } from "@/components/ui/toast";
import {
  claimReloadInThisPage,
  claimUpdateNotice,
  requestReloadForUpdate,
} from "@/shared/infra/app-update";

const showUpdateNotice = () => {
  try {
    if (!claimUpdateNotice(globalThis.sessionStorage, Date.now())) return;
  } catch {
    return;
  }
  toast.add({
    title: "KZKT was updated",
    description:
      "It was updated while this page was open, so the page reloaded. Your work is saved.",
    type: "info",
  });
};

/**
 * After a reload for an update, says why the page reloaded. An action that a caller does not
 * await in a transition fails as an unhandled rejection, not in the error page, so this also gives
 * that failure the same reload.
 */
export function AppUpdateListener() {
  useEffect(() => {
    showUpdateNotice();

    const handleRejection = (event: PromiseRejectionEvent) => {
      if (!unstable_isUnrecognizedActionError(event.reason)) return;
      event.preventDefault();
      if (claimReloadInThisPage()) {
        void requestReloadForUpdate();
        return;
      }
      toast.add({
        title: "KZKT was updated",
        description: "It was updated while this page was open. Reload the page to continue.",
        type: "error",
        actionProps: {
          children: "Reload",
          onClick: () => {
            window.location.reload();
          },
        },
      });
    };
    globalThis.addEventListener("unhandledrejection", handleRejection);
    return () => {
      globalThis.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);
  return null;
}
