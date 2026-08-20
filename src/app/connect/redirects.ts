import { NextResponse } from "next/server";

import { sceneHref } from "@/app/scenes";

import type { GitProvider } from "@/shared/infra/git-provider-identity";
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
