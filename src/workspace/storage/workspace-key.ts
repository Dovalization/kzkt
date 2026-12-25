import { z } from "zod";

import { AppFailure } from "@/shared/errors/app-failure";
import { announceIfUnauthorized } from "@/workspace/storage/unauthorized";

/**
 * The key of the signed-in account's "My local designs", held in this tab's memory only (ADR-047).
 *
 * It is never written anywhere. It is imported as a non-extractable `CryptoKey`, so a script can
 * use it but not read it.
 */

const KeyResponse = z.strictObject({ workspaceId: z.string().min(1), key: z.string().min(1) });

const heldKeys = new Map<string, Promise<CryptoKey>>();

const closed = { isClosed: false };

const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

const fetchWorkspaceKey = async (workspaceId: string): Promise<CryptoKey> => {
  const response = await fetch("/api/workspace-key", { cache: "no-store" });
  if (!response.ok) {
    announceIfUnauthorized(response.status);
    throw new AppFailure("signed-out");
  }

  const answer = KeyResponse.parse(await response.json());
  if (answer.workspaceId !== workspaceId) {
    throw new AppFailure("signed-out");
  }
  return await crypto.subtle.importKey("raw", fromBase64Url(answer.key), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
};

/** Asks the server once per tab. A refusal is not held, so a later sign-in can ask again. */
export const readWorkspaceKey = (workspaceId: string): Promise<CryptoKey> => {
  if (closed.isClosed) return Promise.reject(new AppFailure("signed-out"));

  const held = heldKeys.get(workspaceId);
  if (held !== undefined) return held;

  const fetched = fetchWorkspaceKey(workspaceId);
  heldKeys.set(workspaceId, fetched);
  fetched.catch(() => heldKeys.delete(workspaceId));
  return fetched;
};

export const holdsWorkspaceKey = (): boolean => heldKeys.size > 0;

/** Forgets every key this tab holds. */
export const clearWorkspaceKeys = (): void => {
  heldKeys.clear();
};

/** Forgets every key, and asks for none again while this page is loaded. */
export const forgetWorkspaceKeysForGood = (): void => {
  closed.isClosed = true;
  clearWorkspaceKeys();
};
