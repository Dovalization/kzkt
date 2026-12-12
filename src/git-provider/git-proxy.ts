/**
 * The guards on git's smart-HTTP proxy, as functions that can be tested.
 *
 * **The proxy is the one route in this app that forwards a credential to a host
 * named in its own URL**, which is an open relay until each of these exists.
 * They live here rather than inline in the route handler for exactly that
 * reason: a guard nobody can write a failing test for is a comment.
 *
 * The route composes them; this file knows nothing about sessions, tokens or
 * `fetch`. Phase 39.5, Step 0.
 */

import { GitProviderHost } from "./identity";

/** Why the proxy said no. Named, because three of these are not errors. */
export type ProxyRefusal =
  "bad-path" | "not-signed-in" | "not-connected" | "too-large" | "too-many-requests" | "not-git";

/**
 * The largest request body the proxy will forward.
 *
 * A push sends a packfile, so this is not a formality — it is the difference
 * between "you cannot push a repository this big" and "you can use this route
 * to exhaust the server". 50 MB is far past the ~0.44 KB per commit a designs
 * repository costs (ADR-030) and far short of anything worth an
 * attacker's time.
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

  if (rest.some((segment) => segment === "." || segment === ".." || segment.includes("/"))) {
    return undefined;
  }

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

  const url = new URL(`https://${parsedHost.data}/${rest.join("/")}`);
  url.search = search;
  return { url, host: parsedHost.data };
};

/**
 * Whether a body is small enough to forward.
 *
 * **A body that declares no length is refused rather than trusted.** The cap is
 * only enforceable because `Content-Length` is: once a length is declared, the
 * HTTP parser itself stops reading there, so a client cannot declare a hundred
 * bytes and send fifty megabytes. A chunked body declares nothing, and reading
 * it to find out how big it is IS the exhaustion this guard exists to prevent.
 *
 * The cost is that a git client which chunks its push cannot use this proxy.
 * There is one client — `isomorphic-git`, sending a `Uint8Array`, which `fetch`
 * always gives a length — so the restriction is real and currently free.
 *
 * A length is digits and nothing else. `Number` reads an empty header as 0,
 * and also takes `1e3` and `0x10`, none of which the HTTP parser stops at.
 */
const DECLARED_LENGTH = /^\d+$/;

export const isWithinSizeCap = (contentLength: string | null, hasBody: boolean): boolean => {
  if (contentLength === null) return !hasBody;
  if (!DECLARED_LENGTH.test(contentLength)) return false;

  return Number(contentLength) <= MAX_BODY_BYTES;
};

export interface RateLimiter {
  /** Whether this caller may make another request now. Records it if so. */
  tryAcquire: (key: string, nowMs: number) => boolean;
}

/**
 * A fixed-window limiter, per caller.
 *
 * **This is the app's only chance to see a wall coming.** Git's smart-HTTP
 * carries no `X-RateLimit-*` where the REST API carries four
 * (ADR-030), so GitHub's secondary limits are met rather than
 * watched. Limiting ourselves first means the wall we hit is one we chose.
 *
 * In memory, and therefore per instance — which is honest for one server and
 * wrong for several. It is a floor, not a quota system, and the moment this
 * runs anywhere multi-instance it needs a shared store. Said here rather than
 * discovered.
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
