import "server-only";

import { notFound, redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { auth } from "@/shared/infra/auth";
import { toCommitAuthor } from "@/workspace/commit-author";
import { parseStoreSegment, SHARED_STORE, toAccountStore } from "@/workspace/local-store";

import type { LocalStore } from "@/workspace/local-store";
import type { CommitAuthor } from "@/workspace/storage/history";
import type { Session } from "next-auth";

export interface SessionStore {
  kind: "visitor" | "account";
  store: LocalStore;
  author: CommitAuthor;
}

/** A session with no login is a visitor's here, since an account's store is addressed by its login. */
const toSessionStore = (session: Session | null): SessionStore => {
  if (!session?.user?.id || session.login === undefined) {
    return { kind: "visitor", store: SHARED_STORE, author: toCommitAuthor({}) };
  }

  return {
    kind: "account",
    store: toAccountStore({ accountId: session.user.id, login: session.login }),
    author: toCommitAuthor({ ...session.user, gitHubLogin: session.gitHubLogin }),
  };
};

/**
 * The store of the session that reads a page, for a page that is open to everybody: the menu.
 *
 * A session from before ADR-047 has no login, so it has no address for its store. Here it reads
 * the shared store as a visitor does, and is not sent anywhere.
 */
export const readSessionStore = async (): Promise<SessionStore> => toSessionStore(await auth());

/**
 * The store of the session that reads a page. A session from before ADR-047 has no login, so it has
 * no address for its store, and signs in again to get one.
 */
export const requireSessionStore = async (): Promise<SessionStore> => {
  const session = await auth();
  if (session?.user?.id && session.login === undefined) redirect("/sign-in");

  return toSessionStore(session);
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
