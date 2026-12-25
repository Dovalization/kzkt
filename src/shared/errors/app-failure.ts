import { type AppErrorCode, type AppErrorFacts, writeErrorWords } from "./catalogue";

/**
 * A step that this app refuses, or that it knows to have failed. It is thrown by its code, and the
 * message is the words of the catalogue, for a screen that still shows a message as it is.
 */
export class AppFailure extends Error {
  override name = "AppFailure";
  readonly code: AppErrorCode;
  readonly facts: AppErrorFacts;
  /** What was found, for the line under the words, such as the place of a slip in a file. */
  readonly said: string | undefined;

  constructor(code: AppErrorCode, facts: AppErrorFacts = {}, said?: string) {
    const { reason, nextStep } = writeErrorWords(code, facts);
    super(`${reason} ${nextStep}`);
    this.code = code;
    this.facts = facts;
    this.said = said;
  }
}
