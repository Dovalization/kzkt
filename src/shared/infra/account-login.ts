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

/** The login of a GitHub sign-in, in GitHub's own case. Absent for any other sign-in. */
export const toGitHubLogin = ({ authProviderId, profile }: SignIn): string | undefined =>
  authProviderId === "github" ? GitHubProfile.safeParse(profile).data?.login : undefined;

const readSaidLogin = (signIn: SignIn): string | undefined => {
  const { authProviderId, profile, email } = signIn;
  if (authProviderId === "github") return toGitHubLogin(signIn);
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

export const toAccountLogin = (signIn: SignIn): string => {
  const said = toLoginSegment(readSaidLogin(signIn) ?? "");
  if (said !== "") return said;

  const fromAccountId = toLoginSegment(signIn.accountId);
  return fromAccountId === "" ? "account" : fromAccountId;
};
