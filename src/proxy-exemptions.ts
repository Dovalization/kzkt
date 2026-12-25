/**
 * The public surface, which is expected to GROW.
 *
 * `/` is the start page: it runs an example and shows what breaks first — a
 * shop window, and the one page worth showing somebody who has not signed in.
 * `/home` is the menu, which lists the ways in and what is in this browser.
 *
 * The next one is already decided and unbuilt: a share link has to work for a
 * recipient with no account — viewing is public and FORKING is the action that
 * needs a session (ADR-026). Marketing and docs pages would join it.
 *
 * So this is a list that grows, and the rule it encodes is not "two special
 * cases" — it is **the app's own work needs an account; describing that work
 * does not**. A route being cheap to render signed out is not the test; a
 * route being about the product rather than about your designs is.
 *
 * The link preview's picture is here by that same rule rather than as an
 * exception to it: the image describes the product, and a crawler has no
 * session to describe it to. The tab icon and the home-screen icon are here for
 * the same reason, and so is the wordmark every header draws. `/favicon.ico` never reaches the gate at all. It is worth a line because the failure is silent
 * — gated, `/opengraph-image.jpg` answers a crawler with a 307 to `/sign-in`
 * while every tag pointing at it stays perfectly well-formed, so the metadata
 * looks right in the HTML, in review and in every test, and the card renders
 * blank in the one place it exists to work.
 * The evidence is in the scope-discover note.
 *
 * Exact matches rather than prefixes: `"/"` among the prefixes below would read
 * as exempting everything, and only work by the accident that nothing starts
 * `"//"`.
 */
const PUBLIC_PATHS = new Set([
  "/",
  "/home",
  "/opengraph-image.jpg",
  "/icon.svg",
  "/apple-icon.png",
  "/brand/kzkt-wordmark-on-dark.svg",
  "/designs/new",
  "/designs/import",
  "/designs/unsaved",
  "/designs/local/public",
  "/scenarios",
]);

/** What a design in the shared store may be called: words, joined by single hyphens. */
export const DESIGN_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const UNSAVED_DESIGN_PREFIX = "/designs/unsaved/";

const SHARED_DESIGN_PREFIX = "/designs/local/public/";

/** What a scenario id may look like: words of lower-case letters and digits, joined by single dots or hyphens. */
export const SCENARIO_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;

const SCENARIO_PREFIX = "/scenarios/";

const EXEMPT_PREFIXES = ["/sign-in"];

/**
 * Routes `proxy.ts` lets through with no session.
 *
 * Kept in its own dependency-free file rather than inline in `proxy.ts` so
 * `tests/app/proxy-exemptions.test.ts` can exercise it directly — importing
 * `proxy.ts` itself pulls in `NextAuth(authConfig)`, and `auth.config.ts`
 * throws if the real auth env vars aren't set, which would couple a
 * string-matching test to whatever happens to be in the local `.env`.
 *
 * The start page at `/`, the menu at `/home`, the picture a link preview shows, the header's wordmark, `/sign-in` so the gate's own
 * redirect has somewhere to land, a visitor's design (`/designs/new`, `/designs/import`), the
 * shared store in this browser (`/designs/local/public` and one name below it, ADR-047), the old
 * `/designs/unsaved` addresses that redirect to it, and the scenarios, `/scenarios` and one id
 * below it.
 */
export function isExemptRoute(pathname: string): boolean {
  const isUnsavedDesign =
    pathname.startsWith(UNSAVED_DESIGN_PREFIX) &&
    DESIGN_NAME.test(pathname.slice(UNSAVED_DESIGN_PREFIX.length));
  const isSharedDesign =
    pathname.startsWith(SHARED_DESIGN_PREFIX) &&
    DESIGN_NAME.test(pathname.slice(SHARED_DESIGN_PREFIX.length));
  const isScenario =
    pathname.startsWith(SCENARIO_PREFIX) &&
    SCENARIO_ID.test(pathname.slice(SCENARIO_PREFIX.length));

  return (
    PUBLIC_PATHS.has(pathname) ||
    isUnsavedDesign ||
    isSharedDesign ||
    isScenario ||
    EXEMPT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  );
}

/**
 * The shape of each route in `src/app` that is not an API route, and of each rewrite. Matched without regard to case, so
 * that a spelling the router might also accept never counts as unknown.
 * `tests/app/proxy.test.ts` lists the routes on disk and fails on one that has no shape here.
 */
const ROUTE_SHAPES: readonly RegExp[] = [
  /^\/$/i,
  /^\/home$/i,
  /^\/connections$/i,
  /^\/connect\/[^/]+(?:\/(?:callback|installed|repositories))?$/i,
  /^\/designs(?:\/[^/]+)*$/i,
  /^\/scenarios(?:\/[^/]+)?$/i,
  /^\/sign-in$/i,
  /^\/storybook$/i,
];

/** The path as the router reads it, or nothing where it cannot be decoded. */
const toRoutePath = (pathname: string): string | undefined => {
  try {
    const decoded = decodeURIComponent(pathname).replace(/\/{2,}/g, "/");
    return decoded.length > 1 ? decoded.replace(/\/$/, "") : decoded;
  } catch {
    return undefined;
  }
};

/**
 * Whether a route of the app, or a file, answers this path. An address that is neither gets the
 * "not found" page, and no sign-in.
 *
 * It fails closed: a path that does not decode counts as known, and so does any path whose last part
 * names a file, such as the rest of `public/` and the icons.
 */
export function isKnownRoute(pathname: string): boolean {
  const routePath = toRoutePath(pathname);
  if (routePath === undefined) return true;

  const lastPart = routePath.slice(routePath.lastIndexOf("/") + 1);
  return lastPart.includes(".") || ROUTE_SHAPES.some((shape) => shape.test(routePath));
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
