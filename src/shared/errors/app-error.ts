import type { AppErrorCode } from "./catalogue";

/**
 * The step that an error offers. It is a name and not a function, so an error is plain data that a
 * server can send. The screen gives each name its handler, and draws none for a step it cannot do.
 */
export type AppErrorAction =
  | "retry"
  | "reload"
  | "sign-in"
  | "sign-out"
  | "reconnect"
  | "add-repositories"
  | "choose-repository"
  | "choose-version"
  | "commit"
  | "switch-branch"
  | "download"
  | "export-design"
  | "open-designs"
  | "open-repository"
  | "open-on-git-provider";

/**
 * What a person is told about something that failed, the same in a window, in a message and on a page.
 *
 * It never holds the error that was thrown: that is for the console, and an `AppError` can cross from
 * the server to the browser.
 */
export interface AppError {
  /** Our own name for it, which stays the same when the words change. */
  code: AppErrorCode;
  /** What happened, as a sentence. */
  reason: string;
  /** What to do about it, as a sentence. */
  nextStep: string;
  actions: readonly [AppErrorAction, ...AppErrorAction[]];
  /** The HTTP status, only where the Git provider gave one. */
  status?: number;
  /** What the other side said, or the message of the thrown error, after `toCleanText`. */
  response?: string;
}
