import { NextResponse } from "next/server";
import NextAuth from "next-auth";

import authConfig from "@/shared/infra/auth.config";
import { getEnv } from "@/shared/infra/env";

/**
 * Next 16's name for middleware.
 *
 * Built from `auth.config` and **not** from `@/auth` — the latter carries the
 * Prisma adapter, and this runs on the edge runtime where Prisma cannot. axm
 * re-exports from `@/auth` and gets away with it because its adapter is Upstash
 * Redis, which is edge-safe. Copying that here would build clean and fail on
 * deploy.
 *
 * What this actually does is narrow: it refreshes the session cookie. It
 * protects nothing, because nothing here is behind a login — the canvas is
 * meant to work signed out. Authorization in Phase C is per-action, scoped by
 * `session.user.id` inside each server action, which is the check that matters
 * and the one middleware cannot make.
 */
const { auth } = NextAuth(authConfig);
const { AUTH_SECRET } = getEnv();

/**
 * Guarded on `AUTH_SECRET` for the same reason `sessionStatus` is, and on that
 * variable because it is the one Auth.js throws `MissingSecret` about. Here the
 * throw lands on EVERY request — this runs before the route does. The pages
 * themselves were already guarded, so an unconfigured clone still answered
 * correctly; what it also did was log a stack trace per request on the path
 * invariant 12 promises works.
 *
 * Skipping the middleware outright rather than catching the throw: with no OAuth
 * app there is no session cookie in existence, so there is nothing to refresh
 * and this has no work to do. `NextResponse.next()` is that said out loud.
 */
export const proxy = AUTH_SECRET ? auth : () => NextResponse.next();

export const config = {
  // Skip static assets and the auth routes themselves; refreshing a cookie on
  // the callback that sets it is wasted work.
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
