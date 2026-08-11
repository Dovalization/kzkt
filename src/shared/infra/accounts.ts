import "server-only";

import { getPrisma } from "@/shared/infra/prisma";

/**
 * Account lookups outside the session itself — `auth.ts`'s `currentUser`
 * answers "who is signed in", this answers questions about *other*
 * accounts. `User` is Auth.js's own table (see the top comment in
 * `prisma/schema.prisma`), so this stays a thin, narrowly-scoped wrapper
 * rather than a general repository — one query added when a real caller
 * needed it, not a CRUD surface built ahead of one.
 *
 * Deliberately its own file rather than living in `auth.ts` alongside
 * `currentUser`: `tests/vitest.config.ts` aliases `@/shared/infra/auth` to
 * `tests/stubs/auth.ts` in every test project, because importing the real
 * module pulls in `next-auth`, which resolves `next/server` through an
 * export condition only Next's bundler sets up. A plain Prisma query like
 * this one needs to run for real against `tests/db/accounts.db.test.ts`'s
 * database, not return whatever the session stub says — putting it in
 * `auth.ts` silently made it untestable, which is exactly what happened the
 * one time it lived there.
 *
 * v1 only ever finds an *existing* account (`User.email` is `@unique`);
 * there is no pending-invite mechanism for someone who hasn't signed in yet
 * (flagged as an open decision in the plan that introduced the first
 * caller, design collaborator invites).
 */
export interface AccountByEmail {
  id: string;
  name: string | null;
  image: string | null;
}

/**
 * `name` and `image` ride along with the id because the one caller —
 * `inviteCollaborator` — draws the invited person into a list the moment the
 * action returns. Without them the new row shows an email and initials until
 * something reloads the page, which is a worse answer than the query already
 * had in hand.
 */
export async function findUserByEmail(email: string): Promise<AccountByEmail | null> {
  return getPrisma().user.findUnique({
    where: { email },
    select: { id: true, name: true, image: true },
  });
}
