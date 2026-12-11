import { z } from "zod";

import { toDeveloperName } from "./dev-sign-in";

const GitHubProfile = z.object({ login: z.string().min(1) });

const SsoProfile = z.object({
  preferred_username: z.string().min(1).optional(),
  email: z.string().min(1).optional(),
});

/** One sign-in, as the `jwt` callback receives it. */
export interface SignIn {
  authProviderId: string;
  profile: unknown;
  email: string | null | undefined;
  /** The provider's id for the account, the key of its store. */
  accountId: string;
}

/** Text as a segment of `/designs/local/<login>`: lower case, and `[a-z0-9-]` only. */
export const toLoginSegment = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const readSaidLogin = ({ authProviderId, profile, email }: SignIn): string | undefined => {
  if (authProviderId === "github") return GitHubProfile.safeParse(profile).data?.login;
  if (authProviderId === "sso") {
    const ssoProfile = SsoProfile.safeParse(profile).data;
    const ssoEmail = ssoProfile?.email;
    return (
      ssoProfile?.preferred_username ??
      (ssoEmail === undefined ? undefined : toDeveloperName(ssoEmail))
    );
  }
  if (authProviderId === "dev" && email) return toDeveloperName(email);
  return undefined;
};

/**
 * The login that names an account's "My local designs" in its address. ADR-047
 *
 * It is for the address only: the account id keys the store, so a renamed login moves the address
 * and leaves the designs where they are. When a sign-in says no login, the account id stands in.
 */
export const toAccountLogin = (signIn: SignIn): string => {
  const said = toLoginSegment(readSaidLogin(signIn) ?? "");
  if (said !== "") return said;

  const fromAccountId = toLoginSegment(signIn.accountId);
  return fromAccountId === "" ? "account" : fromAccountId;
};
