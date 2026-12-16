"use client";

import { useEffect } from "react";
import { unstable_isUnrecognizedActionError } from "next/navigation";

import { requestReloadForUpdate } from "@/shared/infra/app-update";

/**
 * An action that a caller does not await in a transition fails as an unhandled rejection, not in
 * the error page. This gives that failure the same reload.
 */
export function AppUpdateListener() {
  useEffect(() => {
    const handleRejection = (event: PromiseRejectionEvent) => {
      if (!unstable_isUnrecognizedActionError(event.reason)) return;
      event.preventDefault();
      void requestReloadForUpdate();
    };
    globalThis.addEventListener("unhandledrejection", handleRejection);
    return () => {
      globalThis.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);
  return null;
}
