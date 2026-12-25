import { PROJECT_URL } from "@/shared/lib/project";

import { formatHttpStatus } from "./http-status";

import type { AppError } from "./app-error";

interface Report {
  /** What could not be done, as the page says it. */
  title: string;
  error: AppError;
  /** The type of an error that nobody knows, such as "TypeError". */
  errorType: string | undefined;
  /** Next's own number for an error on the server. */
  reference: string | undefined;
  version: string | undefined;
  browser: string;
  /** The page, as `toRoutePattern` gives it. */
  route: string;
}

/** The addresses with a name in them, from the longest. What comes after one of them is a name. */
const NAMED_BELOW = [
  "/designs/local/public",
  "/designs/local",
  "/designs/unsaved",
  "/designs",
  "/scenarios",
];

const FIXED_PAGES: ReadonlySet<string> = new Set([
  "/",
  "/connections",
  "/home",
  "/designs/import",
  "/designs/new",
  "/sign-in",
  ...NAMED_BELOW,
]);

/** The kind of page, with no name of a design, a repository or a person. */
export const toRoutePattern = (pathname: string): string => {
  if (FIXED_PAGES.has(pathname)) return pathname;
  const base = NAMED_BELOW.find((each) => pathname.startsWith(`${each}/`)) ?? "";
  const names = pathname.slice(base.length + 1).split("/");
  return `${base}/${names.map(() => "[name]").join("/")}`;
};

const PLAIN_TYPE = /^[A-Za-z]{1,40}$/;

/**
 * The address of a new public issue, filled in. The person reads it and sends it.
 *
 * Only our own words go in, because the address reaches the other side before the person sends
 * anything. `error.response` can hold a name out of a design, so it stays out.
 */
export const buildReportUrl = ({
  title,
  error,
  errorType = "",
  reference,
  version,
  browser,
  route,
}: Report): string => {
  const lines = [
    "What I did:",
    "",
    "",
    "---",
    `${title}. ${error.reason}`,
    error.status === undefined ? undefined : `Status: ${formatHttpStatus(error.status)}`,
    `Code: ${error.code}`,
    PLAIN_TYPE.test(errorType) ? `Type: ${errorType}` : undefined,
    reference === undefined ? undefined : `Reference: ${reference}`,
    `Page: ${route}`,
    version === undefined ? undefined : `Version: ${version}`,
    `Browser: ${browser}`,
  ].filter((line) => line !== undefined);
  const query = new URLSearchParams({ title: `${title} (${error.code})`, body: lines.join("\n") });

  return `${PROJECT_URL}/issues/new?${query.toString()}`;
};
