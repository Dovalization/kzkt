import "server-only";

import { z } from "zod";

import {
  buildUpstream,
  createRateLimiter,
  isWithinSizeCap,
  type ProxyRefusal,
} from "@/git-provider/git-proxy";
import { findConnectionByHost } from "@/git-provider/storage/connections";
import { auth } from "@/shared/infra/auth";

/**
 * Git's smart-HTTP, proxied — the one thing standing between this app and real
 * git.
 *
 * **A browser cannot reach the wire protocol.** GitHub and GitLab both serve
 * `info/refs` with no `access-control-*` headers of any kind, measured on
 * public repositories so it is not an authentication artefact
 * (ADR-030). A same-origin proxy is the only route, and this app
 * already has a server in the path of every repository-backed design read.
 *
 * **It speaks Basic, not Bearer.** The same token GitHub accepts as
 * `Authorization: Bearer` on the REST API answers `401 invalid credentials`
 * here; git wants `x-access-token:<token>` over Basic. That one line is most of
 * what a reader needs and is in no documentation either provider publishes.
 *
 * The guards are in `git-provider/git-proxy.ts` where they can be tested, and
 * `tests/git-proxy.test.ts` is longer than they are. A route that forwards a
 * credential to a host named in its own URL earns that.
 */

const Params = z.object({ path: z.array(z.string().min(1)).min(3) });

/**
 * Per session, per minute.
 *
 * A clone is a handful of requests, so this is generous for use and mean for
 * abuse. It is in memory and therefore per instance — a floor rather than a
 * quota, and `git-proxy.ts` says what that costs.
 */
const limiter = createRateLimiter(120, 60_000);

const REFUSAL_STATUS: Record<ProxyRefusal, number> = {
  "bad-path": 400,
  "not-git": 400,
  "not-signed-in": 404,
  "not-connected": 404,
  "too-large": 413,
  "too-many-requests": 429,
};

const refuse = (why: ProxyRefusal) => new Response(why, { status: REFUSAL_STATUS[why] });

const forward = async (request: Request, raw: unknown): Promise<Response> => {
  const parsed = Params.safeParse(raw);
  if (!parsed.success) return refuse("bad-path");

  /*
   * Signed in first, and the session is also the rate-limit key. An unsigned
   * caller gets `not-signed-in` rather than a 401 for the reason the rest of
   * this codebase gives: anything you cannot reach answers the same way as
   * something that is not there.
   */
  const session = await auth();
  if (!session?.user?.id) return refuse("not-signed-in");
  if (!limiter.tryAcquire(session.user.id, Date.now())) return refuse("too-many-requests");

  const hasBody = request.method === "POST";
  if (!isWithinSizeCap(request.headers.get("content-length"), hasBody)) return refuse("too-large");

  const upstream = buildUpstream(parsed.data.path, new URL(request.url).search);
  if (!upstream) return refuse("not-git");

  /*
   * The host allow-list, and it is not a list — it is the connections this
   * session actually holds. A host nobody has connected has no token to
   * forward, which makes the strongest version of the guard also the simplest.
   */
  const connection = await findConnectionByHost(upstream.host);
  if (connection?.credential.status !== "active") return refuse("not-connected");

  const credential = Buffer.from(`x-access-token:${connection.credential.accessToken}`).toString(
    "base64",
  );

  const contentType = request.headers.get("content-type");
  const answer = await fetch(upstream.url, {
    method: request.method,
    headers: {
      Authorization: `Basic ${credential}`,
      "User-Agent": "git/kzkt",
      ...(contentType === null ? {} : { "Content-Type": contentType }),
    },
    // The REQUEST is buffered and the RESPONSE is streamed, which is not an
    // oversight: the size cap above is what makes buffering bounded, and a
    // fetch response is a packfile that should never be held whole here.
    ...(hasBody ? { body: await request.arrayBuffer() } : {}),
    cache: "no-store",
  });

  return new Response(answer.body, {
    status: answer.status,
    headers: {
      "Content-Type": answer.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": "no-store",
    },
  });
};

export async function GET(request: Request, context: { params: Promise<unknown> }) {
  return await forward(request, await context.params);
}

export async function POST(request: Request, context: { params: Promise<unknown> }) {
  return await forward(request, await context.params);
}
