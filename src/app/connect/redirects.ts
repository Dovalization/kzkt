import { NextResponse } from "next/server";

import { sceneHref } from "@/app/scenes";
import {
  CONNECT_NOTICE_COOKIE,
  CONNECT_NOTICE_MAX_AGE_MS,
  REQUEST_SENT_NOTICE,
} from "@/git-provider/connect-notice";
import {
  buildReturnCookie,
  CONNECT_RETURN_COOKIE,
  CONNECT_RETURN_MAX_AGE_MS,
} from "@/git-provider/storage/connect-state";
import { env } from "@/shared/infra/env";

import type { GitProvider } from "@/git-provider/identity";
import type { NextRequest } from "next/server";

/**
 * The two URLs both halves of the connect flow have to agree on.
 *
 * Beside the routes rather than in them because a `route.ts` may export nothing
 * but HTTP handlers and Next's own config keys — an exported helper there is a
 * build error, not a style question.
 */

/**
 * The redirect URI, absolute because OAuth requires it and because the provider
 * compares it byte for byte against what was registered. Derived from the
 * request's own origin so a preview deployment does not send users to
 * production.
 */
export const callbackUrl = (request: NextRequest, gitProvider: GitProvider): string =>
  new URL(`/connect/${gitProvider}/callback`, request.nextUrl.origin).toString();

/**
 * Every way the flow can refuse.
 *
 * A union rather than free strings, and it is load-bearing: the routes mint
 * these and the page holds the copy, so a slug spelled one way here and another
 * way there is a refusal that shows the user nothing at all. That happened
 * once, between `unknown-gitProvider` and `unknown-provider`, and it is
 * invisible at runtime — the page just renders no message.
 *
 * `Record<ConnectFailure, string>` on the page side is what turns it into a
 * compile error, the same trick `Tone` uses in `shared/lib/colours.ts`.
 */
export type ConnectFailure = "state" | "declined" | "exchange" | "unknown-provider" | "bad-host";

/**
 * Every refusal lands on the same page, which is the one that can act on it.
 *
 * The reason is a short slug rather than a message: it goes in a URL a user can
 * edit, so the copy belongs to the page and this is only which copy to show.
 */
export const connectionsWith = (request: NextRequest, reason: ConnectFailure): NextResponse => {
  const destination = new URL(sceneHref.connections(), request.nextUrl.origin);
  destination.searchParams.set("error", reason);
  return NextResponse.redirect(destination);
};

/** An address of this app, as the absolute one that a redirect needs. */
export const buildRedirect = (request: NextRequest, address: string): NextResponse =>
  NextResponse.redirect(new URL(address, request.nextUrl.origin));

/**
 * To the page where a person chooses repositories, with the way back in a cookie. With no way back
 * the cookie goes, or one from an earlier trip would decide where this one ends.
 */
export const buildRepositoryChoiceRedirect = (
  installUrl: string,
  returnTo: string | undefined,
): NextResponse => {
  const answer = NextResponse.redirect(installUrl);
  if (returnTo === undefined) return forgetReturn(answer);

  answer.cookies.set(CONNECT_RETURN_COOKIE, buildReturnCookie(returnTo, env.AUTH_SECRET ?? ""), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/connect",
    maxAge: CONNECT_RETURN_MAX_AGE_MS / 1000,
  });
  return answer;
};

/** Leaves the notice for the page to show. That page reads it, so it is not `httpOnly`. */
export const withRequestNotice = (answer: NextResponse): NextResponse => {
  answer.cookies.set(CONNECT_NOTICE_COOKIE, REQUEST_SENT_NOTICE, {
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: CONNECT_NOTICE_MAX_AGE_MS / 1000,
  });
  return answer;
};

export const forgetReturn = (answer: NextResponse): NextResponse => {
  // Path-matched: a cookie set at `/connect` is not deleted by a bare name.
  answer.cookies.delete({ name: CONNECT_RETURN_COOKIE, path: "/connect" });
  return answer;
};
