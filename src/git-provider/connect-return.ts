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
