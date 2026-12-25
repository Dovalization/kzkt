import { clearRememberedBranches } from "@/workspace/storage/last-branch";
import { clearRecentDesigns } from "@/workspace/storage/recent";

const CHANNEL_NAME = "kzkt-sign-out";

/** A page also hears its own message, through its other channels. */
const PAGE_ID = crypto.randomUUID();

/** Forgets the names of the account's designs. `null` is an account with no local designs. */
export const forgetAccountNames = (workspaceId: string | null): void => {
  if (workspaceId === null) return;
  clearRecentDesigns(workspaceId);
  clearRememberedBranches(workspaceId);
};

/**
 * Forgets the names of the account's designs, and tells the other tabs that the session ended, so
 * it is for a sign-out that happened. Each tab forgets its own keys as it leaves.
 */
export const announceSignOut = (workspaceId: string | null): void => {
  forgetAccountNames(workspaceId);
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.postMessage(PAGE_ID);
  channel.close();
};

/** Calls `handleSignOut` when another tab signs out. Returns the unsubscribe. */
export const subscribeToSignOut = (handleSignOut: () => void): (() => void) => {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (data !== PAGE_ID) handleSignOut();
  };
  return () => {
    channel.close();
  };
};
