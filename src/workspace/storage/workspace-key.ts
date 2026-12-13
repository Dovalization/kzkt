import { z } from "zod";

import { announceIfUnauthorized } from "@/workspace/storage/unauthorized";

/**
 * The key of the signed-in account's "My local designs", held in this tab's memory only (ADR-047).
 *
 * It is never written anywhere. It is imported as a non-extractable `CryptoKey`, so a script can
 * use it but not read it.
 */

const KeyResponse = z.strictObject({ workspaceId: z.string().min(1), key: z.string().min(1) });

const heldKeys = new Map<string, Promise<CryptoKey>>();

const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

const fetchWorkspaceKey = async (workspaceId: string): Promise<CryptoKey> => {
  const response = await fetch("/api/workspace-key", { cache: "no-store" });
  if (!response.ok) {
    announceIfUnauthorized(response.status);
    throw new Error("Sign in to open your local designs.");
  }

  const answer = KeyResponse.parse(await response.json());
  if (answer.workspaceId !== workspaceId) {
    throw new Error("These local designs belong to an account that is not signed in.");
  }
  return await crypto.subtle.importKey("raw", fromBase64Url(answer.key), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
};

/** Asks the server once per tab. A refusal is not held, so a later sign-in can ask again. */
export const readWorkspaceKey = (workspaceId: string): Promise<CryptoKey> => {
  const held = heldKeys.get(workspaceId);
  if (held !== undefined) return held;

  const fetched = fetchWorkspaceKey(workspaceId);
  heldKeys.set(workspaceId, fetched);
  fetched.catch(() => heldKeys.delete(workspaceId));
  return fetched;
};

/** Forgets every key this tab holds, and says whether it held one. */
export const clearWorkspaceKeys = (): boolean => {
  const hasHeldKeys = heldKeys.size > 0;
  heldKeys.clear();
  return hasHeldKeys;
};
