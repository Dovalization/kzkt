import { AppFailure } from "./app-failure";
import { type AppErrorCode, type AppErrorFacts, CATALOGUE, writeErrorWords } from "./catalogue";
import { toCleanText } from "./clean-text";

import type { AppError } from "./app-error";

const HTTP_ERROR = "HttpError";

/** What our git proxy says itself, in the body of its answer. The status is ours then, and not shown. */
const PROXY_REFUSALS: ReadonlyMap<string, AppErrorCode> = new Map([
  ["not-signed-in", "signed-out"],
  ["not-connected", "not-connected"],
  ["too-large", "too-large"],
  ["too-many-requests", "too-many-requests"],
  ["no-answer", "repository-unreachable"],
]);

const CODE_OF_STATUS: ReadonlyMap<number, AppErrorCode> = new Map([
  [401, "connection-refused"],
  [403, "no-access"],
  [404, "repository-not-found"],
  [429, "too-many-requests"],
]);

/** What the reader of a design file throws, with words of our own about the file. */
const FILE_ERRORS: ReadonlySet<string> = new Set(["FormatError", "UnsupportedVersionError"]);

/** How Chrome, Firefox, Safari and Node say that a request had no answer. */
const NO_ANSWER_MESSAGE =
  /^(?:failed to fetch|network ?error|load failed|fetch failed|the network connection was lost)/i;

/** `isomorphic-git` names what it did not find: an object here, and a branch or a path otherwise. */
const GIT_OBJECT_NAME = /^[0-9a-f]{40}$/;

/**
 * How Turbopack, webpack and the browsers say that a part of the app did not load. A page from
 * before a deployment asks for a file that the deployment removed.
 */
const MISSING_PART_MESSAGE =
  /^(?:failed to load chunk |loading (?:css )?chunk .+ failed|failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed)/i;

/** What a Git provider says where the branch moved while the push was on its way. */
const MOVED_BRANCH = /fast-forward|fetch first|failed to update ref/i;

interface ForeignError {
  name: string;
  code: string;
  message: string;
  data: Record<string, unknown>;
}

interface Reading {
  code: AppErrorCode;
  status?: number | undefined;
  said?: string | undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const toText = (value: unknown): string => (typeof value === "string" ? value : "");

const readForeignError = (error: unknown): ForeignError => {
  const fields = isRecord(error) ? error : {};
  return {
    name: toText(fields.name),
    code: toText(fields.code),
    message: typeof error === "string" ? error : toText(fields.message),
    data: isRecord(fields.data) ? fields.data : {},
  };
};

const readHttpError = ({ data }: ForeignError): Reading => {
  const status = typeof data.statusCode === "number" ? data.statusCode : undefined;
  const said = toText(data.response);
  const refusal = PROXY_REFUSALS.get(said.trim());
  if (refusal !== undefined) return { code: refusal };
  if (data.isFromGitProvider !== true) return { code: "server-error", status, said };

  const isDown = status !== undefined && status >= 500;
  const code = isDown ? "repository-unavailable" : CODE_OF_STATUS.get(status ?? 0);
  return { code: code ?? "unexpected-error", status, said };
};

const readPushError = ({ data }: ForeignError): Reading => {
  const details = toText(data.prettyDetails);
  if (MOVED_BRANCH.test(details)) return { code: "newer-commits" };
  // Git gives "- refs/heads/main: what the Git provider said" for each branch.
  return { code: "change-refused", said: details.replace(/^\s*-\s*/, "") };
};

/** What the browser's storage throws: a `DOMException`, or the code of a file system over it. */
const readStorageError = (error: unknown, foreign: ForeignError): Reading | undefined => {
  const isFull = foreign.name === "QuotaExceededError" || foreign.code === "ENOSPC";
  if (isFull) return { code: "storage-full" };

  const isDatabaseError =
    typeof DOMException !== "undefined" &&
    error instanceof DOMException &&
    foreign.name !== "NotAllowedError";
  const isFileSystemError = /^E[A-Z]+$/.test(foreign.code);
  return isDatabaseError || isFileSystemError
    ? { code: "storage-failed", said: foreign.message }
    : undefined;
};

const read = (error: unknown): Reading => {
  const foreign = readForeignError(error);
  const { name, code, message } = foreign;

  if (code === HTTP_ERROR) return readHttpError(foreign);
  if (code === "PushRejectedError") return { code: "newer-commits" };
  if (code === "GitPushError") return readPushError(foreign);
  if (code === "NotFoundError" && GIT_OBJECT_NAME.test(toText(foreign.data.what))) {
    return { code: "history-incomplete", said: message };
  }
  if (FILE_ERRORS.has(name)) return { code: "file-unreadable", said: message };
  if (name === "RepositorySilentError") return { code: "repository-silent" };
  // Before the network test: Chrome's message for a missing module starts as no answer does.
  if (name === "ChunkLoadError" || MISSING_PART_MESSAGE.test(message))
    return { code: "app-updated" };
  if (name === "TypeError" && NO_ANSWER_MESSAGE.test(message)) return { code: "no-network" };

  const storage = readStorageError(error, foreign);
  if (storage) return storage;

  const type = name === "" || name === "Error" ? "" : `${name}: `;
  return { code: "unexpected-error", said: message === "" ? name : `${type}${message}` };
};

const build = ({ code, status, said }: Reading, facts: AppErrorFacts): AppError => {
  const response = said === undefined ? undefined : toCleanText(said);

  return {
    code,
    ...writeErrorWords(code, facts),
    actions: CATALOGUE[code].actions,
    ...(status !== undefined && { status }),
    ...(response !== undefined && { response }),
  };
};

/**
 * Whatever was thrown, as the one object that the screens show. This is the only place that reads the
 * shape of an error that is not ours. What it does not know is an `unexpected-error` with its message.
 */
export const toAppError = (error: unknown, facts: AppErrorFacts = {}): AppError =>
  error instanceof AppFailure
    ? build({ code: error.code, said: error.said }, { ...facts, ...error.facts })
    : build(read(error), facts);

/** `toAppError` for a screen that caught the error. The console keeps what was thrown. */
export const readCaughtError = (error: unknown, facts?: AppErrorFacts): AppError => {
  if (!(error instanceof AppFailure)) console.error(error);
  return toAppError(error, facts);
};
