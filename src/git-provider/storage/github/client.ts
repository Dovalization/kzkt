import "server-only";

import { isRateLimited, retryAfterMs, toBudget } from "@/git-provider/rate-limit";

import type { RateBudget } from "@/git-provider/rate-limit";

/**
 * The first outbound HTTP client in this codebase, and it is the first for a
 * reason worth stating: everything before it either talked to Postgres through
 * Prisma or sent one email. **So conditional requests, rate-limit accounting and
 * the 403-means-two-things trap all arrive here at once**, and they arrive in
 * one module so the adapter above can be about GitHub's shapes rather than
 * about HTTP.
 *
 * `server-only` is load-bearing rather than decorative: this holds a credential,
 * and the way one reaches a browser is never on purpose. `check-code-style.ts`
 * lists it in `SERVER_ONLY_MODULES`, so the marker cannot be dropped by
 * accident.
 */

/**
 * What a call produced, including the two non-answers that are not failures.
 *
 * **`data` is `unknown` and stays that way.** A generic `get<T>` reading like a
 * typed client was the first draft, and its `as T` was a lie the type system
 * could not catch: nothing had parsed the body. The adapter above owns every
 * Zod schema, so this module carries HTTP and interprets nothing — which is
 * also what `check-code-style.ts`'s ZD001 asks for, and it caught the draft.
 */
export type GitHubResult<T> =
  | { outcome: "ok"; data: T; etag: string | undefined; budget: RateBudget | undefined }
  | { outcome: "not-modified"; budget: RateBudget | undefined }
  | { outcome: "not-found" }
  | { outcome: "rate-limited"; retryAfterMs: number }
  | { outcome: "failed"; status: number; message: string };

export interface GitHubClient {
  get(path: string, options?: { etag?: string | undefined }): Promise<GitHubResult<unknown>>;
  /**
   * A write. **Every call is one of the 500 an hour** GitHub allows for
   * content-generating requests — see `docs/MILESTONE-31.md`, where the cadence
   * arithmetic is per request rather than per commit because an atomic
   * three-file commit is three of these.
   */
  /**
   * `body` is optional because `DELETE` carries none — GitHub rejects a
   * `Content-Type: application/json` with no body on some endpoints, so the
   * header goes with it.
   */
  send(
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<GitHubResult<unknown>>;
  /**
   * Follows `Link: rel="next"` to the end. Every page is a fresh request.
   *
   * `itemsOf` is required rather than optional, and that is the parse: a
   * default of `body as T[]` would be one page of unvalidated data per call.
   */
  getAll<T>(path: string, itemsOf: (body: unknown) => T[]): Promise<GitHubResult<T[]>>;
}

/**
 * Everything the API needs to answer as somebody.
 *
 * `apiBaseUrl` rather than a host, because `endpoints` already resolved
 * GitHub's one asymmetry: the hosted service puts its API on `api.github.com`
 * and every Enterprise Server puts it on `/api/v3`.
 */
export interface GitHubClientOptions {
  apiBaseUrl: string;
  accessToken: string;
  now?: (() => number) | undefined;
}

/**
 * `2022-11-28` is GitHub's current REST version and is pinned deliberately.
 * Unpinned, the API is free to change under a deployment that has not been
 * touched in a year, which is the failure mode a version header exists to
 * prevent.
 */
const API_VERSION = "2022-11-28";

/** GitHub asks for one and rate-limits harder without it. */
const USER_AGENT = "kzkt";

const toNextPage = (link: string | null): string | undefined => {
  if (!link) return undefined;

  // `Link: <url>; rel="next", <url>; rel="last"`. Parsed rather than regexed
  // over the whole header, because `rel="next"` can appear in any position.
  const next = link
    .split(",")
    .map((part) => part.trim())
    .find((part) => /;\s*rel="next"/.test(part));

  return next?.match(/^<([^>]+)>/)?.[1];
};

export function createGitHubClient(options: GitHubClientOptions): GitHubClient {
  const now = options.now ?? Date.now;
  const base = options.apiBaseUrl.replace(/\/$/, "");

  const request = async (url: string, etag: string | undefined): Promise<GitHubResult<unknown>> => {
    const answer = await fetch(url, {
      headers: {
        Authorization: `Bearer ${options.accessToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": API_VERSION,
        "User-Agent": USER_AGENT,
        ...(etag === undefined ? {} : { "If-None-Match": etag }),
      },
      // Next caches `fetch` by default in a Server Component, and a cached
      // conditional request is a conditional request that never happens — the
      // etag would be answered from a store that cannot know the file changed.
      cache: "no-store",
    });

    // Before any other reading of the response: a 403 is a permission problem
    // OR an exhausted budget, and treating the second as the first tells
    // somebody to fix their installation when they should wait.
    if (isRateLimited(answer.status, answer.headers, now())) {
      return { outcome: "rate-limited", retryAfterMs: retryAfterMs(answer.headers, now()) ?? 0 };
    }

    const budget = toBudget(answer.headers);

    // The whole point of sending an etag. This response body is empty and this
    // request did not count against the limit.
    if (answer.status === 304) return { outcome: "not-modified", budget };
    if (answer.status === 404) return { outcome: "not-found" };

    if (!answer.ok) {
      return { outcome: "failed", status: answer.status, message: answer.statusText };
    }

    return {
      outcome: "ok",
      data: await answer.json(),
      etag: answer.headers.get("etag") ?? undefined,
      budget,
    };
  };

  const get = (path: string, forRequest?: { etag?: string | undefined }) =>
    request(path.startsWith("http") ? path : `${base}${path}`, forRequest?.etag);

  return {
    get,

    async send(method, path, body) {
      const answer = await fetch(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${options.accessToken}`,
          Accept: "application/vnd.github+json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          "X-GitHub-Api-Version": API_VERSION,
          "User-Agent": USER_AGENT,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
      });

      if (isRateLimited(answer.status, answer.headers, now())) {
        return { outcome: "rate-limited", retryAfterMs: retryAfterMs(answer.headers, now()) ?? 0 };
      }
      if (answer.status === 404) return { outcome: "not-found" };

      if (!answer.ok) {
        /*
         * The message rather than the status alone, because on a write the two
         * are not interchangeable: a 422 from a ref update is "somebody else
         * committed" and a 422 from a tree is a malformed request, and only the
         * body says which. Read as text so a non-JSON error page cannot throw
         * on a path that is already failing.
         */
        return {
          outcome: "failed",
          status: answer.status,
          message: (await answer.text().catch(() => "")) || answer.statusText,
        };
      }

      return {
        outcome: "ok",
        data: await answer.json(),
        etag: undefined,
        budget: toBudget(answer.headers),
      };
    },

    async getAll<T>(path: string, itemsOf: (body: unknown) => T[]): Promise<GitHubResult<T[]>> {
      const collected: T[] = [];
      // A page is a URL, not a number: GitHub's `Link` header is authoritative
      // about what comes next and a `?page=` counter guesses at it.
      const pages = new Set<string>();

      const walk = async (url: string): Promise<GitHubResult<T[]>> => {
        // A provider that returned a `next` pointing at a page already seen
        // would otherwise be an infinite loop in a request handler.
        if (pages.has(url))
          return { outcome: "ok", data: collected, etag: undefined, budget: undefined };
        pages.add(url);

        const answer = await fetch(url, {
          headers: {
            Authorization: `Bearer ${options.accessToken}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": API_VERSION,
            "User-Agent": USER_AGENT,
          },
          cache: "no-store",
        });

        if (isRateLimited(answer.status, answer.headers, now())) {
          return {
            outcome: "rate-limited",
            retryAfterMs: retryAfterMs(answer.headers, now()) ?? 0,
          };
        }
        if (answer.status === 404) return { outcome: "not-found" };
        if (!answer.ok) {
          return { outcome: "failed", status: answer.status, message: answer.statusText };
        }

        collected.push(...itemsOf(await answer.json()));

        const next = toNextPage(answer.headers.get("link"));
        if (next) return walk(next);

        return {
          outcome: "ok",
          data: collected,
          etag: undefined,
          budget: toBudget(answer.headers),
        };
      };

      return walk(path.startsWith("http") ? path : `${base}${path}`);
    },
  };
}
