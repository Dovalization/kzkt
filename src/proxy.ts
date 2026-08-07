import { NextResponse } from "next/server";
import NextAuth from "next-auth";

import { isExemptRoute } from "@/proxy-exemptions";
import authConfig from "@/shared/infra/auth.config";

/**
 * Next 16's name for middleware.
 *
 * Built from `auth.config` and **not** from `@/auth` — the latter carries the
 * Prisma adapter, and this runs on the edge runtime where Prisma cannot. axm
 * re-exports from `@/auth` and gets away with it because its adapter is Upstash
 * Redis, which is edge-safe. Copying that here would build clean and fail on
 * deploy.
 *
 * An account is required now (invariant 12, reversed 2026-08-07,
 * `docs/MILESTONE-9.md`) — this is the actual gate, not a cookie refresh with
 * nothing behind it. `auth.config.ts` already throws at import if auth isn't
 * configured, so there is no "unconfigured" case to handle here; every request
 * either has a session or doesn't. See `proxy-exemptions.ts` for which routes
 * skip the gate and why.
 */
const { auth } = NextAuth(authConfig);

export const proxy = auth((request) => {
  if (isExemptRoute(request.nextUrl.pathname)) return NextResponse.next();
  if (request.auth) return NextResponse.next();

  const signInUrl = new URL("/sign-in", request.url);
  signInUrl.searchParams.set("callbackUrl", request.nextUrl.pathname);
  return NextResponse.redirect(signInUrl);
});

export const config = {
  // Skip static assets and the auth routes themselves.
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
