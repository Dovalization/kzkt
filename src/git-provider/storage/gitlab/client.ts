import "server-only";

import { getRetryAfterMs, isRateLimited } from "@/git-provider/rate-limit";

/**
 * GitLab's REST API, over HTTP, for the one thing the port asks of it.
 *
 * **A second file rather than a shared one, deliberately.** It is nearly its
 * GitHub twin — Bearer auth, `Link: rel="next"` pagination, the same loop guard
 * and the same three outcomes — and the difference is two request headers. The
 * house rule is to duplicate at two and extract at three (`CLAUDE.md`, the rule
 * of three), and the reason applies here rather than being ceremony: what looks
 * like configuration today is a guess about which parts are genuinely shared,
 * and one provider's quirk landing in a common module is how the common module
 * grows a `if (provider === …)`. **A third provider is when these merge**, and
 * the shape they merge into will be obvious by then.
 *
 * `server-only` for the reason GitHub's carries it: this holds a credential,
 * and the way one reaches a browser is never on purpose.
 */

/** The same three GitHub's client answers with, for the same reasons. */
export type GitLabResult<T> =
  | { outcome: "ok"; data: T }
  | { outcome: "too-many-requests"; retryAfterMs: number }
  | { outcome: "failed"; httpStatusCode: number; message: string }
  /** A page answered, and its body did not match the schema of `itemsOf`. */
  | { outcome: "unreadable" };

export interface GitLabClient {
  /** Follows `Link: rel="next"` to the end. Every page is a fresh request. */
  fetchAllPages<T>(
    apiPath: string,
    itemsOf: (body: unknown) => T[] | undefined,
  ): Promise<GitLabResult<T[]>>;
}

export interface GitLabClientOptions {
  /** Already resolved by `buildEndpoints` — `https://<host>/api/v4` on every instance. */
  apiBaseUrl: string;
  accessToken: string;
  getNowMs?: (() => number) | undefined;
}

const toNextPage = (link: string | null): string | undefined => {
  if (!link) return undefined;

  return link
    .split(",")
    .map((part) => part.trim())
    .find((part) => /;\s*rel="next"/.test(part))
    ?.match(/^<([^>]+)>/)?.[1];
};

export function createGitLabClient(options: GitLabClientOptions): GitLabClient {
  const getNowMs = options.getNowMs ?? Date.now;
  const base = options.apiBaseUrl.replace(/\/$/, "");

  return {
    async fetchAllPages<T>(
      apiPath: string,
      itemsOf: (body: unknown) => T[] | undefined,
    ): Promise<GitLabResult<T[]>> {
      const collected: T[] = [];
      const pages = new Set<string>();

      const walk = async (url: string): Promise<GitLabResult<T[]>> => {
        if (pages.has(url)) return { outcome: "ok", data: collected };
        pages.add(url);

        const answer = await fetch(url, {
          // No API-version header and no vendor `Accept`: GitLab versions its
          // API in the path, which `buildEndpoints` already put there as `/api/v4`.
          headers: { Authorization: `Bearer ${options.accessToken}` },
          cache: "no-store",
        });

        /*
         * The same check GitHub's client runs first, reaching GitLab through a
         * different header. `toBudget` reads `x-ratelimit-*`, which is GitHub's
         * spelling — GitLab uses the un-prefixed `RateLimit-*` draft names, so
         * that path finds nothing. What it does send on a 429 is `Retry-After`,
         * which `getRetryAfterMs` reads first and which is the more actionable of
         * the two anyway.
         *
         * A GitLab 403 is a scope problem rather than a quota one, and falls
         * through to `failed` — which is correct, and is what the adapter maps
         * to "the provider could not answer".
         */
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
