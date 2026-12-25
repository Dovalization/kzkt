/**
 * A stand-in for `@/workspace/storage/workspace-key`. Storybook has no session and no key route,
 * so every story's account workspace gets one fixed key, as every test does in
 * `tests/setup-workspace-key.ts`.
 */
const storyKey = crypto.subtle.importKey("raw", new Uint8Array(32).fill(7), "AES-GCM", false, [
  "encrypt",
  "decrypt",
]);

export const readWorkspaceKey = (): Promise<CryptoKey> => storyKey;

export const holdsWorkspaceKey = (): boolean => false;

export const clearWorkspaceKeys = (): void => {};

export const forgetWorkspaceKeysForGood = (): void => {};
