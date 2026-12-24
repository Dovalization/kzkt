import { GitProviderHost } from "./identity";

/** Why the proxy said no. Named, because three of these are not errors. */
export type ProxyRefusal =
  | "bad-path"
  | "not-signed-in"
  | "not-connected"
  | "too-large"
  | "too-many-requests"
  | "not-git"
  /** The Git provider gave no answer to the proxy. */
  | "no-answer";

/** An answer of the Git provider has this header, and one that the proxy or the server makes has none. */
export const ANSWERED_BY_HEADER = "x-answered-by";
export const GIT_PROVIDER_ANSWER = "git-provider";

/**
 * The largest request body the proxy will forward.
 *
 * A push sends a packfile, so this is not a formality — it is the difference
 * between "you cannot push a repository this big" and "you can use this route
 * to exhaust the server". 50 MB is far past the ~0.44 KB per commit a designs
 * repository costs (`docs/evidence/real-git.md`) and far short of anything worth
 * an attacker's time.
 */
export const MAX_BODY_BYTES = 50 * 1024 * 1024;

/**
 * The only two things a git client asks for over HTTP.
 *
 * **An allow-list of PATHS as well as hosts**, because "forward anything under
 * this host" is still a relay: it would proxy the REST API, the web UI and
 * anything else GitHub serves, authenticated as the user. Git's smart-HTTP is
 * two endpoints, so naming them costs nothing and closes that.
 */
const GIT_ENDPOINTS = ["info/refs", "git-upload-pack", "git-receive-pack"];

/** Where the proxy forwards to, and the host as a connection names it, port included. */
export interface Upstream {
  url: URL;
  host: string;
}

/**
 * The upstream, or `undefined` if the path is not one this may forward.
 *
 * **Every rejection here is a hole that would otherwise be open.** A segment of
 * `..` climbs out of the repository; a segment containing `/` or a scheme
 * smuggles a second URL past the host check; an endpoint that is not git's
 * turns this into a general-purpose authenticated proxy for the whole host.
 */
/** What one segment of a repository path on GitHub or GitLab can hold, and git's endpoints too. */
const REPOSITORY_PATH_SEGMENT = /^[A-Za-z0-9_.-]+$/;

export const buildUpstream = (
  segments: readonly string[],
  search: string,
): Upstream | undefined => {
  if (segments.length < 3) return undefined;

  const [host, ...rest] = segments;
  if (host === undefined) return undefined;

  // A host is a hostname with an optional port, not a URL and not a path, and it is the shape a
  // connection was stored under. A parse that changes more than case is refused, not trusted.
  const parsedHost = GitProviderHost.safeParse(host);
  if (!parsedHost.success || parsedHost.data !== host.toLowerCase()) return undefined;

  const isRepositoryPath = rest.every(
    (segment) => segment !== "." && segment !== ".." && REPOSITORY_PATH_SEGMENT.test(segment),
  );
  if (!isRepositoryPath) return undefined;

  /*
   * `info/refs` is TWO segments and the other two are one, so the tail has to
   * be read at both lengths. Reading only the last one passed `heads/refs` and
   * failed `info/refs` — caught by the test rather than by review.
   */
  const tail = rest.slice(-2).join("/") === "info/refs" ? "info/refs" : (rest.at(-1) ?? "");
  if (!GIT_ENDPOINTS.includes(tail)) return undefined;

  /*
   * And what is LEFT has to name a repository — at least an owner and a name.
   *
   * Found by probing the live route, not by the tests above: a browser
   * normalises `owner/../info/refs` to `info/refs` before it is ever sent, so
   * the `..` guard never saw it and `github.com/info/refs` passed every other
   * check. It reached GitHub, which rejected it — the blast radius was one
   * endpoint on a connected host rather than anything worse, but the token
   * went somewhere nobody meant it to go.
   */
  const repositorySegments = rest.length - tail.split("/").length;
  if (repositorySegments < 2) return undefined;

  // The URL parser reads the joined path again, so what goes out is compared with what was checked.
  const checkedPath = `/${rest.join("/")}`;
  const url = new URL(`https://${parsedHost.data}${checkedPath}`);
  const isExactlyChecked =
    url.pathname === checkedPath && url.hash === "" && url.username === "" && url.password === "";
  if (!isExactlyChecked) return undefined;
  url.search = search;
  return { url, host: parsedHost.data };
};

/**
 * A length is digits and nothing else. `Number` reads an empty header as 0,
 * and also takes `1e3` and `0x10`, none of which the HTTP parser stops at.
 */
const DECLARED_LENGTH = /^\d+$/;

export const isWithinSizeCap = (contentLength: string | null, hasBody: boolean): boolean => {
  if (contentLength === null) return !hasBody;
  if (!DECLARED_LENGTH.test(contentLength)) return false;

  return Number(contentLength) <= MAX_BODY_BYTES;
};

/** The types of git's smart HTTP protocol. A client compares the exact one before it reads an answer. */
const GIT_ANSWER_TYPE = /^application\/x-git-(?:upload|receive)-pack-(?:advertisement|result)$/;

/**
 * The type that an answer of the Git provider goes out with: git's own, and plain text for all else.
 *
 * The answer comes from this app's origin, so a browser must never read it as a page of the app.
 */
export const toAnswerType = (upstreamType: string | null): string => {
  const [type = ""] = (upstreamType ?? "").split(";");
  const name = type.trim().toLowerCase();
  return GIT_ANSWER_TYPE.test(name) ? name : "text/plain; charset=utf-8";
};

export interface RateLimiter {
  /** Whether this caller may make another request now. Records it if so. */
  tryAcquire: (key: string, nowMs: number) => boolean;
}

/**
 * A fixed-window limiter, per caller.
 *
 * In memory, and therefore per instance — which is honest for one server and
 * wrong for several. It is a floor, not a quota system, and the moment this
 * runs anywhere multi-instance it needs a shared store.
 */
export const createRateLimiter = (requestLimit: number, windowMs: number): RateLimiter => {
  const seen = new Map<string, { count: number; windowEndsAtMs: number }>();

  return {
    tryAcquire: (key, nowMs) => {
      const window = seen.get(key);

      if (window === undefined || nowMs >= window.windowEndsAtMs) {
        seen.set(key, { count: 1, windowEndsAtMs: nowMs + windowMs });

        // Swept on write rather than on a timer: a timer is ambient state the
        // tests would have to control, and the map only grows when somebody is
        // using it.
        for (const [each, held] of seen) if (nowMs >= held.windowEndsAtMs) seen.delete(each);

        return true;
      }

      if (window.count >= requestLimit) return false;

      window.count += 1;
      return true;
    },
  };
};
