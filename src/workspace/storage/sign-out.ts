import { forgetWorkspaceKeys } from "@/workspace/storage/workspace-key";

/**
 * Sign-out, told to every tab of this browser, so no tab keeps the key of an account's local
 * designs after the session goes (ADR-047).
 */

const CHANNEL_NAME = "kzkt-sign-out";

/** Forgets this tab's keys, and tells the other tabs to forget theirs. */
export const announceSignOut = (): void => {
  forgetWorkspaceKeys();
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
    if (forgetWorkspaceKeys()) leave();
  };
  return () => {
    channel.close();
  };
};
