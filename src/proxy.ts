import { NextResponse } from "next/server";
import NextAuth from "next-auth";

import { toSignInReturn } from "@/git-provider/connect-return";
import { isApiRoute, isExemptRoute, isKnownRoute } from "@/proxy-exemptions";
import authConfig from "@/shared/infra/auth.config";
import { readSignOutMark, withSignOutMark } from "@/shared/infra/sign-out-mark";

import type { NextFetchEvent, NextRequest } from "next/server";
import type { NextAuthConfig, NextAuthRequest } from "next-auth";

/** With the event, Auth.js reads this as a middleware and not as a route. */
type Gate = (request: NextAuthRequest, event: NextFetchEvent) => NextResponse;

/**
 * An address that no route answers, and none can, because the underscore makes a folder private. Next
 * answers it with `not-found.tsx` and 404, and the browser keeps the address that it asked for.
 * `/_not-found`, the route of that page, answers 200 on Vercel and 404 with `next start`.
 */
const NOT_FOUND_PATH = "/_no-page";

/**
 * Next 16's name for middleware.
 *
 * Built from `@/shared/infra/auth.config` and **not** from
 * `@/shared/infra/auth` — the latter carries the Git provider refresh, which
 * reaches the network on a schedule this must not, and the developer sign-in,
 * which must be absent from a production build. Importing it here would build
 * clean and fail on deploy.
 *
 * An account is required now (invariant 12, reversed 2026-08-07,
 * Phase 9) — this is the actual gate, not a cookie refresh with
 * nothing behind it. `auth.config.ts` already throws at import if auth isn't
 * configured, so there is no "unconfigured" case to handle here; every request
 * either has a session or doesn't. See `proxy-exemptions.ts` for which routes
 * skip the gate and why.
 */
const requireSession: Gate = (request) => {
  const { pathname, search } = request.nextUrl;
  if (isExemptRoute(pathname)) return NextResponse.next();
  if (request.auth) return NextResponse.next();

  /**
   * An API route is refused, not redirected.
   *
   * A redirect to `/sign-in` is a browser-navigation affordance and means
   * nothing to a caller that is not navigating. Found by a WebSocket client
   * that could not follow a 307 to an HTML page: the upgrade hung with no
   * status and no log line, which reads as a broken route rather than a missing
   * session. That socket is gone; the rule holds for any API caller.
   *
   * The gate itself is unchanged. Every API route still requires an account
   * (invariant 12); only the shape of the refusal differs, and it differs
   * because the caller can act on a 401 and cannot act on a redirect.
   */
  if (isApiRoute(pathname)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  // Never `next()`: a page that is missing from the list is then not found, and not open.
  if (!isKnownRoute(pathname)) {
    return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
  }

  const signInUrl = new URL("/sign-in", request.url);
  signInUrl.searchParams.set("callbackUrl", toSignInReturn(pathname, search));
  return NextResponse.redirect(signInUrl);
};

/** The config of one request, which knows when this browser signed out. */
const toRequestConfig = (request: NextRequest): NextAuthConfig => ({
  ...authConfig,
  callbacks: {
    jwt: withSignOutMark(({ token }) => token, readSignOutMark(request.cookies)),
  },
});

const answerRequest = (request: NextRequest, event: NextFetchEvent) =>
  NextAuth(toRequestConfig(request)).auth(requireSession)(request, event);

export const proxy = answerRequest;

export const config = {
  // Skip static assets and the auth routes themselves.
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
