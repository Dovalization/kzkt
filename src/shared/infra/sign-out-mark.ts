import { z } from "zod";

import type { NextAuthConfig } from "next-auth";

type JwtCallback = NonNullable<NonNullable<NextAuthConfig["callbacks"]>["jwt"]>;

/** A cookie store of Next, for a request, a render or an action. */
interface CookieReader {
  get: (name: string) => { value: string } | undefined;
}

const DAY_S = 24 * 60 * 60;

/** How long a session lives after its last use. Auth.js's own default, stated for the mark below. */
export const SESSION_MAX_AGE_S = 30 * DAY_S;

/** When this browser last signed out, on the server's clock in milliseconds. */
export const SIGN_OUT_MARK = "kzkt.signed-out-at";

/** Longer than a session that an answer sets just after the sign-out. */
export const SIGN_OUT_MARK_MAX_AGE_S = SESSION_MAX_AGE_S + DAY_S;

/** The claim of the session token that says when the account signed in. */
export const SIGNED_IN_AT = "signedInAtMs";

const SignOutMark = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int());

export const readSignOutMark = (cookies: CookieReader): number | undefined => {
  const parsed = SignOutMark.safeParse(cookies.get(SIGN_OUT_MARK)?.value);
  return parsed.success ? parsed.data : undefined;
};

/**
 * Whether a session began before the last sign-out of this browser. Auth.js writes the session
 * cookie again on each answer, so an answer that is on its way during a sign-out puts the ended
 * session back. It cannot take the mark away.
 *
 * A session from before this claim existed counts as ended once there is a mark.
 */
export const isEndedSession = (
  signedInAtMs: unknown,
  signedOutAtMs: number | undefined,
): boolean => {
  if (signedOutAtMs === undefined) return false;
  return typeof signedInAtMs !== "number" || signedInAtMs <= signedOutAtMs;
};

/** Always after the mark, so two servers whose clocks differ cannot refuse a new sign-in. */
const toSignInTime = (nowMs: number, signedOutAtMs: number | undefined): number =>
  signedOutAtMs === undefined ? nowMs : Math.max(nowMs, signedOutAtMs + 1);

/** Never before the session that it ends, for the same reason. */
export const toSignOutTime = (nowMs: number, signedInAtMs: unknown): number =>
  typeof signedInAtMs === "number" ? Math.max(nowMs, signedInAtMs) : nowMs;

/**
 * A `jwt` callback that answers `null` for an ended session, on which Auth.js reads no session and
 * removes the cookie. `account` is present only on the sign-in.
 */
export const withSignOutMark =
  (jwt: JwtCallback, signedOutAtMs: number | undefined): JwtCallback =>
  async (input) => {
    if (!input.account) {
      return isEndedSession(input.token[SIGNED_IN_AT], signedOutAtMs) ? null : await jwt(input);
    }

    const token = await jwt(input);
    if (token) token[SIGNED_IN_AT] = toSignInTime(Date.now(), signedOutAtMs);
    return token;
  };
