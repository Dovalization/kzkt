import { z } from "zod";

import type { CommitAuthor } from "@/workspace/storage/history";

interface SessionIdentity {
  /** The Git provider's account id, which is what `session.user.id` holds. */
  id?: string | undefined;
  name?: string | null | undefined;
  email?: string | null | undefined;
  /** Present only for a GitHub sign-in. */
  gitHubLogin?: string | undefined;
}

const GitHubAccount = z.object({
  id: z.string().regex(/^\d+$/),
  gitHubLogin: z.string().regex(/^[A-Za-z0-9-]+$/),
});

/**
 * GitHub links a commit to an account by this address, so it needs no email permission and shows
 * no private address. `.invalid` is reserved (RFC 2606), so the last fallback can never belong to
 * anybody.
 */
const toNoreplyEmail = (identity: SessionIdentity): string => {
  const account = GitHubAccount.safeParse(identity);
  if (!account.success) return "noreply@kzkt.invalid";
  return `${account.data.id}+${account.data.gitHubLogin}@users.noreply.github.com`;
};

/** Who a commit names. The noreply address stands in when the Git provider withholds the email. */
export const toCommitAuthor = (identity: SessionIdentity): CommitAuthor => ({
  name: identity.name ?? "KZKT user",
  email: identity.email ?? toNoreplyEmail(identity),
});
