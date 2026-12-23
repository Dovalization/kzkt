import { clearRememberedBranches } from "@/workspace/storage/last-branch";
import { clearRecentDesigns } from "@/workspace/storage/recent";
import { clearWorkspaceKeys } from "@/workspace/storage/workspace-key";

const CHANNEL_NAME = "kzkt-sign-out";

/** A page also hears its own message, through its other channels. */
const PAGE_ID = crypto.randomUUID();

/**
 * Forgets this tab's keys and the names of the account's designs, and tells the other tabs to
 * forget their keys. `null` is an account with no local designs.
 */
export const announceSignOut = (workspaceId: string | null): void => {
  clearWorkspaceKeys();
  if (workspaceId !== null) {
    clearRecentDesigns(workspaceId);
    clearRememberedBranches(workspaceId);
  }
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
