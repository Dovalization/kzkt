import { vi } from "vitest";

/**
 * An account's workspace is encrypted, and in the app its key comes from a route behind the
 * session. Every test gets one fixed key instead, so every workspace test also runs through the
 * encryption. `tests/workspace/workspace-key.test.ts` tests the real module.
 */
vi.mock("@/workspace/storage/workspace-key", () => {
  const testKey = crypto.subtle.importKey("raw", new Uint8Array(32).fill(7), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return {
    readWorkspaceKey: () => testKey,
    holdsWorkspaceKey: () => true,
    clearWorkspaceKeys: () => {},
    forgetWorkspaceKeysForGood: () => {},
  };
});
