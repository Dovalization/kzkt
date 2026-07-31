import NextAuth from "next-auth";

import authConfig from "@/auth.config";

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

export const proxy = auth;

export const config = {
  // Skip static assets and the auth routes themselves; refreshing a cookie on
  // the callback that sets it is wasted work.
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
