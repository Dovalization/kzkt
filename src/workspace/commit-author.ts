import type { CommitAuthor } from "@/workspace/storage/history";

interface SessionIdentity {
  name?: string | null | undefined;
  email?: string | null | undefined;
}

/**
 * Who a commit names when the Git provider withholds the user's email.
 * `.invalid` is reserved (RFC 2606), so the fallback address can never belong
 * to anybody.
 */
export const toCommitAuthor = (identity: SessionIdentity): CommitAuthor => ({
  name: identity.name ?? "KZKT user",
  email: identity.email ?? "noreply@kzkt.invalid",
});
