import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

/** One of the two homes in this browser: the workspace it is kept in, and the segment that addresses it. ADR-047 */
export interface LocalStore {
  workspaceId: string;
  /** The `<store>` of `/designs/local/<store>/<design>`. */
  addressSegment: string;
}

const SHARED_STORE_SEGMENT = "public";

/** "Shared in this browser", which anybody with this browser profile opens. */
export const SHARED_STORE: LocalStore = {
  workspaceId: SHARED_WORKSPACE_ID,
  addressSegment: SHARED_STORE_SEGMENT,
};

/**
 * An account's "My local designs". A login is `[a-z0-9-]` only, so the one login that would name
 * the shared store gets a `~` and still has an address of its own.
 */
export const toAccountStore = ({
  accountId,
  login,
}: {
  accountId: string;
  login: string;
}): LocalStore => ({
  workspaceId: toAccountWorkspaceId(accountId),
  addressSegment: login === SHARED_STORE_SEGMENT ? `~${login}` : login,
});

/** The repository id a local design had before ADR-047, which was its address then. */
const LEGACY_REPOSITORY_ID = /^local-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type StoreAddress =
  { kind: "shared" } | { kind: "legacy" } | { kind: "account"; addressSegment: string };

export const parseStoreSegment = (segment: string): StoreAddress => {
  if (segment === SHARED_STORE_SEGMENT) return { kind: "shared" };
  if (LEGACY_REPOSITORY_ID.test(segment)) return { kind: "legacy" };
  return { kind: "account", addressSegment: segment };
};
