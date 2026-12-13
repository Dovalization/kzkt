import { clearRememberedBranches } from "@/workspace/storage/last-branch";
import { clearRecentDesigns } from "@/workspace/storage/recent";
import { clearWorkspaceKeys } from "@/workspace/storage/workspace-key";

/**
 * Sign-out, told to every tab of this browser, so no tab keeps the key of an account's local
 * designs after the session goes (ADR-047). The names of those designs go too, because
 * `localStorage` holds them unencrypted.
 */

const CHANNEL_NAME = "kzkt-sign-out";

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
  channel.postMessage("signed-out");
  channel.close();
};

/** Calls `leave` when another tab signs out and this tab held a key. Returns the unsubscribe. */
export const subscribeToSignOut = (leave: () => void): (() => void) => {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = () => {
    if (clearWorkspaceKeys()) leave();
  };
  return () => {
    channel.close();
  };
};
