import "server-only";

import { getRetryAfterMs, isRateLimited } from "@/git-provider/rate-limit";

/**
 * The first outbound HTTP client in this codebase, and it is the first for a
 * reason worth stating: everything before it either talked to Postgres through
 * Prisma or sent one email. So the 403-means-two-things trap arrives here
 * rather than in the adapter, which gets to be about GitHub's shapes.
 *
 * **One method, because Phase 39.5 left one.** It had `get`, `send` and
 * conditional requests, and all three served the seven port methods that phase
 * deleted — a commit is a packfile over git's own protocol now, not a REST
 * write against a budget of 500 an hour. Nothing outside this file has read an
 * etag, a `not-modified`, a `not-found` or a `RateBudget` since; the adapter
 * branches on `ok` and on a 401, and that is the whole of it.
 *
 * What survives is the paginated read, which is what listing repositories is.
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
  | { outcome: "ok"; data: T }
  | { outcome: "too-many-requests"; retryAfterMs: number }
  | { outcome: "failed"; httpStatusCode: number; message: string }
  /** A page answered, and its body did not match the schema of `itemsOf`. */
  | { outcome: "unreadable" };

export interface GitHubClient {
  /**
   * Follows `Link: rel="next"` to the end. Every page is a fresh request.
   *
   * `itemsOf` is required rather than optional, and that is the parse: a
   * default of `body as T[]` would be one page of unvalidated data per call.
   */
  fetchAllPages<T>(
    apiPath: string,
    itemsOf: (body: unknown) => T[] | undefined,
  ): Promise<GitHubResult<T[]>>;
}

/**
 * Everything the API needs to answer as somebody.
 *
 * `apiBaseUrl` rather than a host, because `buildEndpoints` already resolved
 * GitHub's one asymmetry: the hosted service puts its API on `api.github.com`
 * and every Enterprise Server puts it on `/api/v3`.
 */
export interface GitHubClientOptions {
  apiBaseUrl: string;
  accessToken: string;
  getNowMs?: (() => number) | undefined;
}

/**
 * `2022-11-28` is GitHub's current REST version and is fixed deliberately.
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
  const getNowMs = options.getNowMs ?? Date.now;
  const base = options.apiBaseUrl.replace(/\/$/, "");

  return {
    async fetchAllPages<T>(
      apiPath: string,
      itemsOf: (body: unknown) => T[] | undefined,
    ): Promise<GitHubResult<T[]>> {
      const collected: T[] = [];
      // A page is a URL, not a number: GitHub's `Link` header is authoritative
      // about what comes next and a `?page=` counter guesses at it.
      const pages = new Set<string>();

      const walk = async (url: string): Promise<GitHubResult<T[]>> => {
        // A provider that returned a `next` pointing at a page already seen
        // would otherwise be an infinite loop in a request handler.
        if (pages.has(url)) return { outcome: "ok", data: collected };
        pages.add(url);

        const answer = await fetch(url, {
          headers: {
            Authorization: `Bearer ${options.accessToken}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": API_VERSION,
            "User-Agent": USER_AGENT,
          },
          // Next caches `fetch` by default in a Server Component, and a listing
          // answered from that cache is a listing that cannot notice a
          // repository was granted or revoked.
          cache: "no-store",
        });

        // Before any other reading of the response: a 403 is a permission
        // problem OR an exhausted budget, and treating the second as the first
        // tells somebody to fix their installation when they should wait.
        if (isRateLimited(answer.status, answer.headers, getNowMs())) {
          return {
            outcome: "too-many-requests",
            retryAfterMs: getRetryAfterMs(answer.headers, getNowMs()) ?? 0,
          };
        }
        if (!answer.ok) {
          return { outcome: "failed", httpStatusCode: answer.status, message: answer.statusText };
        }

        const items = itemsOf(await answer.json());
        if (items === undefined) return { outcome: "unreadable" };
        collected.push(...items);

        const next = toNextPage(answer.headers.get("link"));
        return next ? walk(next) : { outcome: "ok", data: collected };
      };

      return walk(apiPath.startsWith("http") ? apiPath : `${base}${apiPath}`);
    },
  };
}
