const EXEMPT_PREFIXES = ["/sign-in", "/scenarios"];

/**
 * Routes `proxy.ts` lets through with no session.
 *
 * Kept in its own dependency-free file rather than inline in `proxy.ts` so
 * `tests/proxy-exemptions.test.ts` can exercise it directly — importing
 * `proxy.ts` itself pulls in `NextAuth(authConfig)`, and `auth.config.ts`
 * throws if the real auth env vars aren't set, which would couple a
 * string-matching test to whatever happens to be in the local `.env`.
 *
 * Both exemptions are confirmed decisions in `docs/MILESTONE-9.md`, not
 * leftovers of the signed-out mode invariant 12 removed: `/sign-in` so the
 * gate's own redirect has somewhere to land, `/scenarios` because a scenario
 * preview is meant to run stateless and unauthenticated by design.
 */
export function isExemptRoute(pathname: string): boolean {
  return EXEMPT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
