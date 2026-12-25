import { formatHttpStatus, getHttpStatusText } from "./http-status";

import type { AppError } from "./app-error";

interface ErrorDetails {
  /** What could not be done, as the screen says it. */
  title: string;
  error: AppError;
  /** The short sha of the deployment, which a development build does not have. */
  version: string | undefined;
  browser: string;
}

/** The one line under a message: the status with its text, or else what was said. Nothing to add, no line. */
export const describeErrorDetail = ({ status, response }: AppError): string | undefined =>
  status === undefined ? response : formatHttpStatus(status);

export interface ErrorCard {
  title: string;
  /** The number of the status. */
  figure?: string;
  text?: string | undefined;
}

/** The type of an error and its message, as `toAppError` joins them. */
const TYPE_AND_MESSAGE = /^([A-Z]\w*(?:Error|Exception)): (.+)$/;

/** What was really said, for the card of a whole page. Nothing to add, no card. */
export const describeErrorCard = ({ code, status, response }: AppError): ErrorCard | undefined => {
  if (status !== undefined) {
    const title = getHttpStatusText(status) ?? "Status";
    return { title, figure: status.toString(), text: response };
  }
  if (response === undefined) return undefined;
  if (code === "server-error") return { title: "Server error", text: response };
  if (code === "file-unreadable") return { title: "The file", text: response };

  const [, type, message] = TYPE_AND_MESSAGE.exec(response) ?? [];
  return type === undefined ? { title: "Details", text: response } : { title: type, text: message };
};

/**
 * The text of "Copy details". It has the whole of `response`, and the message shows one line of it: a
 * person reads the copy before they send it. Only an `AppError` comes in, so it is clean already.
 */
export const buildErrorDetails = ({ title, error, version, browser }: ErrorDetails): string => {
  const detail = describeErrorDetail(error);
  const response = error.response === detail ? undefined : error.response;
  return [
    title,
    `${error.reason} ${error.nextStep}`,
    "",
    detail,
    response,
    `Code: ${error.code}`,
    version === undefined ? undefined : `Version: ${version}`,
    `Browser: ${browser}`,
  ]
    .filter((line) => line !== undefined)
    .join("\n");
};
