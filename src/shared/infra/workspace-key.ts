import "server-only";

import { hkdfSync } from "node:crypto";

import { devSignInEnabled } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";

const KEY_BYTES = 32;
const SALT = "kzkt-workspace-key";
const INFO_PREFIX = "kzkt-workspace/v1/";

/**
 * The AES-GCM key of one account's "My local designs" (ADR-047). The same account always gets the
 * same key, so the key is never stored.
 *
 * The developer sign-in derives it from `AUTH_SECRET` when `WORKSPACE_KEY_SECRET` is unset, so a
 * clone runs with those two alone. Everywhere else `auth.config.ts` requires the secret.
 */
export const deriveWorkspaceKey = (accountId: string): Uint8Array => {
  const secret = env.WORKSPACE_KEY_SECRET ?? (devSignInEnabled(env) ? env.AUTH_SECRET : undefined);
  if (secret === undefined) throw new Error("Set WORKSPACE_KEY_SECRET. See .env.example.");

  return new Uint8Array(hkdfSync("sha256", secret, SALT, `${INFO_PREFIX}${accountId}`, KEY_BYTES));
};
