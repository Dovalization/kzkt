import { z } from "zod";

/** What the two variables are called, so the test and the caller cannot drift. */
export interface DevSignInEnvironment {
  NODE_ENV: "development" | "test" | "production";
  DEV_SIGN_IN?: string | undefined;
}

export const devSignInEnabled = (environment: DevSignInEnvironment): boolean =>
  environment.NODE_ENV === "development" && environment.DEV_SIGN_IN === "1";

/**
 * The address to sign in as.
 *
 * Trimmed and lowercased, because the whole point is arriving back at the SAME
 * account you used last time — and `Alice@Example.test` reaching a different
 * row from `alice@example.test` would make two sessions that look like one
 * person and are not, which is exactly the confusion this exists to remove.
 */
export const DeveloperEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("That does not look like an email address."));

/** A name to show, derived rather than asked for — nobody is testing names. */
export const toDeveloperName = (email: string): string => email.split("@")[0] ?? email;
