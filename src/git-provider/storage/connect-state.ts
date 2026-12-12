import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { GitProvider, GitProviderHost } from "@/git-provider/identity";

/**
 * The CSRF defence for a connect flow Auth.js is not running.
 *
 * Linking a second provider is not a sign-in — `signIn(provider)` would REPLACE
 * the identity rather than add a connection — so the OAuth round trip is ours,
 * and so is the `state` parameter that makes it safe. **This is not
 * decorative.** A callback accepted without a matching state is an attacker's
 * authorization code being exchanged into somebody else's session: they connect
 * their repositories to your account, and everything you write afterwards goes
 * somewhere they can read.
 *
 * The shape is: a nonce travels to the provider as `state`, and the intent it
 * belongs to travels in a cookie, signed. The provider sees an opaque random
 * string and never learns which host the user is connecting; the browser cannot
 * edit the intent without the signature failing.
 *
 * **Signed rather than merely `httpOnly`**, which is the part worth spelling
 * out, because `httpOnly` looks like it is already enough. It is not: a cookie
 * set by a sibling subdomain arrives on the parent domain looking exactly like
 * ours, so an attacker who controls anything under the deployment's domain can
 * toss a cookie carrying an intent of their choosing. A signature they cannot
 * provider is what makes that fail instead of succeed.
 */

export const CONNECT_COOKIE = "kzkt.connect";

/** Ten minutes: long enough for a consent screen, short enough to be forgotten. */
export const CONNECT_STATE_MAX_AGE_SECONDS = 600;

/** What the round trip is for: which provider, on which host. */
export const ConnectIntent = z.object({ gitProvider: GitProvider, host: GitProviderHost });
export type ConnectIntent = z.infer<typeof ConnectIntent>;

const SignedIntent = ConnectIntent.extend({ nonce: z.string().min(1) });

const sign = (payload: string, secret: string): string =>
  createHmac("sha256", secret).update(payload).digest("base64url");

/**
 * Constant-time, and it takes the length difference out of the comparison
 * rather than returning early on it: `timingSafeEqual` throws on mismatched
 * lengths, and an early return on that throw is a length oracle. Both values
 * here are fixed-length by construction, so the guard is about not crashing.
 */
const equals = (left: string, right: string): boolean => {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  if (leftBytes.length !== rightBytes.length) return false;
  return timingSafeEqual(leftBytes, rightBytes);
};

/** Malformed base64 or malformed JSON is a refusal, not a crash. */
const decodePayload = (payload: string): unknown => {
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
};

export interface MintedConnectState {
  /** Goes to the provider as `state`, and comes back in the callback's query. */
  nonce: string;
  /** Goes into the cookie. Carries the intent, and proves it is ours. */
  cookie: string;
}

/**
 * The nonce is a parameter rather than generated here, which keeps this
 * function pure and therefore testable against a state a test can name. The
 * route supplies `randomUUID()`; nothing else should supply anything else.
 */
export const buildConnectState = (
  intent: ConnectIntent,
  nonce: string,
  secret: string,
): MintedConnectState => {
  const payload = Buffer.from(JSON.stringify({ ...intent, nonce })).toString("base64url");
  return { nonce, cookie: `${payload}.${sign(payload, secret)}` };
};

/**
 * The intent this callback belongs to, or nothing.
 *
 * Every refusal returns the same nothing on purpose. A caller that could tell
 * "signature failed" from "nonce did not match" would be a caller that could
 * report it, and the report is the oracle: an attacker probing the callback
 * learns which half of the defence they have beaten.
 *
 * The provider from the URL is checked against the provider in the cookie, so a
 * callback cannot be replayed onto a different provider's route with a state
 * minted for this one.
 */
export const parseConnectState = ({
  cookie,
  stateNonce,
  gitProvider,
  secret,
}: {
  cookie: string | undefined;
  stateNonce: string | null;
  /** The one the callback route was reached at, checked against the cookie's. */
  gitProvider: string;
  secret: string;
}): ConnectIntent | undefined => {
  if (!cookie || !stateNonce) return undefined;

  const separator = cookie.lastIndexOf(".");
  if (separator <= 0) return undefined;

  const payload = cookie.slice(0, separator);
  if (!equals(cookie.slice(separator + 1), sign(payload, secret))) return undefined;

  const parsed = SignedIntent.safeParse(decodePayload(payload));
  if (!parsed.success) return undefined;
  if (!equals(parsed.data.nonce, stateNonce)) return undefined;
  if (parsed.data.gitProvider !== gitProvider) return undefined;

  return { gitProvider: parsed.data.gitProvider, host: parsed.data.host };
};
