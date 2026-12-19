/** Where Auth.js answers a session read. The proxy does not run on it. */
export const SESSION_READ_PATH = "/api/auth/session";

/**
 * Whether a call of the session may spend a refresh token.
 *
 * A Git provider rotates the refresh token on use, so a refresh whose new cookie does not reach the
 * browser leaves it holding a used token. Only the session endpoint writes the cookie back. A
 * Server Component, a Server Action and a route handler read the session with `auth()`, which
 * Auth.js calls with no request and whose new cookie it drops. ADR-051.
 */
export const canRefreshInRequest = (request: Request | undefined): boolean =>
  request !== undefined && new URL(request.url).pathname === SESSION_READ_PATH;
