/**
 * The public surface, which is expected to GROW.
 *
 * `/` is the menu: it names the product, counts what is in the registry and
 * lists the ways in — a shop window, and the one page worth showing somebody
 * who has not signed in.
 *
 * The next one is already decided and unbuilt: a share link has to work for a
 * recipient with no account, because decoding a `ShareBundle` is a pure
 * client-side operation with no database read — viewing is public and FORKING
 * is the action that needs a session (`CLAUDE.md`, resolved 2026-08-07).
 * Marketing and docs pages would join it.
 *
 * So this is a list that grows, and the rule it encodes is not "two special
 * cases" — it is **the app's own work needs an account; describing that work
 * does not**. A route being cheap to render signed out is not the test; a
 * route being about the product rather than about your designs is.
 *
 * Exact matches rather than prefixes: `"/"` among the prefixes below would read
 * as exempting everything, and only work by the accident that nothing starts
 * `"//"`.
 */
const PUBLIC_PAGES = new Set(["/"]);

const EXEMPT_PREFIXES = ["/sign-in"];

/**
 * Routes `proxy.ts` lets through with no session.
 *
 * Kept in its own dependency-free file rather than inline in `proxy.ts` so
 * `tests/proxy-exemptions.test.ts` can exercise it directly — importing
 * `proxy.ts` itself pulls in `NextAuth(authConfig)`, and `auth.config.ts`
 * throws if the real auth env vars aren't set, which would couple a
 * string-matching test to whatever happens to be in the local `.env`.
 *
 * Two, and only one of them is a feature: the menu at `/`, and `/sign-in` so
 * the gate's own redirect has somewhere to land.
 *
 * `/scenarios` was a third, and it went in Phase 26 — a scenario preview was
 * meant to run stateless and unauthenticated by design (`docs/MILESTONE-9.md`
 * step 4), and that reversed. **An account is required for everything the app
 * DOES; what is public is the menu that describes it.** `ROADMAP.md`,
 * "Reopened once, on the record", has the argument.
 */
export function isExemptRoute(pathname: string): boolean {
  return (
    PUBLIC_PAGES.has(pathname) ||
    EXEMPT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  );
}

/**
 * Whether a path is an API route, for deciding the SHAPE of a refusal rather
 * than whether to refuse — see `proxy.ts`.
 *
 * Here rather than inline for the same reason `isExemptRoute` is: this file is
 * dependency-free, so a test can exercise the string matching without pulling
 * in `NextAuth(authConfig)`, which throws when the auth env vars are absent.
 */
export function isApiRoute(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}
