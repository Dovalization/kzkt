import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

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

/** What a store is called on screen, wherever it is named. */
export const toStoreTitle = (store: LocalStore): string =>
  store.workspaceId === SHARED_STORE.workspaceId ? "Shared in this browser" : "My local designs";

/** An account's "My local designs", addressed by the account's login. */
export const toAccountStore = ({
  accountId,
  login,
}: {
  accountId: string;
  login: string;
}): LocalStore => ({
  workspaceId: toAccountWorkspaceId(accountId),
  addressSegment: login,
});

export const hasOwnAddress = (store: LocalStore): boolean =>
  store.workspaceId === SHARED_STORE.workspaceId ||
  store.addressSegment !== SHARED_STORE.addressSegment;

const LEGACY_REPOSITORY_ID = /^local-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type StoreAddress =
  { kind: "shared" } | { kind: "legacy" } | { kind: "account"; addressSegment: string };

export const parseStoreSegment = (segment: string): StoreAddress => {
  if (segment === SHARED_STORE_SEGMENT) return { kind: "shared" };
  if (LEGACY_REPOSITORY_ID.test(segment)) return { kind: "legacy" };
  return { kind: "account", addressSegment: segment };
};
