/**
 * What the connect flow says on the page that a person comes back to. A cookie carries it, because
 * a redirect has no other way to say something, and an address with it would say it again.
 */
export const CONNECT_NOTICE_COOKIE = "kzkt.connect-notice";
export const REQUEST_SENT_NOTICE = "request-sent";

/** Long enough for the page to load. A page that never loads leaves no notice for a later visit. */
export const CONNECT_NOTICE_MAX_AGE_MS = 60_000;
