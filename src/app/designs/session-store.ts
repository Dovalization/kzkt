import "server-only";

import { notFound, redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { auth } from "@/shared/infra/auth";
import { toCommitAuthor } from "@/workspace/commit-author";
import { parseStoreSegment, SHARED_STORE, toAccountStore } from "@/workspace/local-store";

import type { LocalStore } from "@/workspace/local-store";
import type { CommitAuthor } from "@/workspace/storage/history";

/**
 * Who reads a page that makes or lists designs, and where their new designs go: the shared store
 * for a visitor, and "My local designs" for an account. ADR-047
 */
export interface SessionStore {
  kind: "visitor" | "account";
  store: LocalStore;
  author: CommitAuthor;
}

/**
 * The store of the session that reads a page. A session from before ADR-047 has no login, so it has
 * no address for its store, and signs in again to get one.
 */
export const requireSessionStore = async (): Promise<SessionStore> => {
  const session = await auth();
  if (!session?.user?.id) {
    return { kind: "visitor", store: SHARED_STORE, author: toCommitAuthor({}) };
  }
  if (session.login === undefined) redirect("/sign-in");

  return {
    kind: "account",
    store: toAccountStore({ accountId: session.user.id, login: session.login }),
    author: toCommitAuthor(session.user),
  };
};

/** The account's store, for a page that has nothing for a visitor. */
export const requireAccountStore = async (): Promise<SessionStore> => {
  const sessionStore = await requireSessionStore();
  if (sessionStore.kind === "visitor") redirect("/sign-in");
  return sessionStore;
};

export interface StoreRoute {
  store: LocalStore;
  author: CommitAuthor;
}

/**
 * The store that `/designs/local/<store>` names, for the session that reads it.
 *
 * The shared store needs no session. An account's store opens only for that account: another
 * login is a 404, never a 403. A session from before ADR-047 has no login and signs in again. An
 * address from before ADR-047 named a repository, and goes to the same name in the account's store.
 */
export const requireStoreRoute = async (
  segment: string,
  designName?: string,
): Promise<StoreRoute> => {
  const address = parseStoreSegment(segment);

  if (address.kind === "shared") {
    const sessionStore = await requireSessionStore();
    return { store: SHARED_STORE, author: sessionStore.author };
  }

  const { store, author } = await requireAccountStore();

  if (address.kind === "legacy") {
    redirect(
      designName === undefined
        ? sceneHref.localStore(store.addressSegment)
        : sceneHref.localDesign(store.addressSegment, designName),
    );
  }
  if (address.addressSegment !== store.addressSegment) notFound();

  return { store, author };
};
