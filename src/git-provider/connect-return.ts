import { z } from "zod";

import { LocalPath } from "@/shared/utils/local-path";

/** Any origin does: it only shows whether the address leaves the one that it started from. */
const BASE = "https://kzkt.invalid";
const MAX_LENGTH = 2000;

/**
 * Where a connection may return to: an address of this app, its query included.
 *
 * The path keeps the strict rule of `LocalPath`, because it decides which site the browser goes to.
 * The query cannot, so an encoded slash is allowed there: a branch such as `feat/x` has one. The
 * browser's own parser resolves the path first, or `/designs/../connect/github` would send the
 * person through the flow again.
 */
export const ReturnAddress = z
  .string()
  .max(MAX_LENGTH)
  .refine((value) => !/[\s\\\p{Cc}]/u.test(value))
  .refine((value) => LocalPath.safeParse(value.split(/[?#]/, 1)[0]).success)
  .transform((value, context) => {
    const address = new URL(value, BASE);
    const isConnectFlow = /^\/connect(?:\/|$)/.test(address.pathname);
    const isOnThisSite = address.origin === BASE && LocalPath.safeParse(address.pathname).success;
    if (!isOnThisSite || isConnectFlow) {
      context.addIssue({ code: "custom", message: "not an address to return to" });
      return z.NEVER;
    }
    return `${address.pathname}${address.search}`;
  });

/** The address, or nothing for one that is missing or not allowed. */
export const toReturnAddress = (value: string | null | undefined): string | undefined =>
  ReturnAddress.safeParse(value).data;

/**
 * Where a sign-in may return to: each of the two rules. The strict one is for a page of the connect
 * flow, where a person whose session ended half-way signs in and goes on.
 */
export const SignInReturn = z.union([LocalPath, ReturnAddress]);

/**
 * Where a sign-in goes back to, for a request that needed one. An address that the rule refuses
 * keeps its path and loses its query: a page of the connect flow has a one-time code in it.
 */
export const toSignInReturn = (pathname: string, search: string): string =>
  toReturnAddress(`${pathname}${search}`) ?? pathname;

/**
 * Where the last sign-in would have gone, from the address that Auth.js keeps. Only its path and
 * query count, so what comes out is on this site whatever the value says.
 */
export const parseKeptAddress = (kept: string | undefined): string | undefined => {
  if (kept === undefined || !URL.canParse(kept)) return undefined;
  const { pathname, search } = new URL(kept);
  return toReturnAddress(`${pathname}${search}`);
};
