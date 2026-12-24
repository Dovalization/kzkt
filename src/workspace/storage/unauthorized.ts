/**
 * A 401 from a server, told to this tab's session watch, so the tab can find out whether its
 * session ended. The session watch asks; a 401 alone does not sign a tab out.
 */

import type { AppError } from "@/shared/errors/app-error";

const unauthorizedListeners = new Set<() => void>();

/** Calls `ask` each time a server answers 401. Returns the unsubscribe. */
export const subscribeToUnauthorized = (ask: () => void): (() => void) => {
  unauthorizedListeners.add(ask);
  return () => {
    unauthorizedListeners.delete(ask);
  };
};

/** Tells the subscribers when a server answered 401, and ignores every other status. */
export const announceIfUnauthorized = (statusCode: number): void => {
  if (statusCode !== 401) return;
  unauthorizedListeners.forEach((ask) => {
    ask();
  });
};

/** The same for the answer of a Server Action. */
export const announceIfSignedOut = ({ code }: AppError): void => {
  if (code === "signed-out") announceIfUnauthorized(401);
};
