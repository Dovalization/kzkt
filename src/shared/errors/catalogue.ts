import type { AppErrorAction } from "./app-error";

/** What a screen knows about the thing that failed, for the words. */
export interface AppErrorFacts {
  /** "GitHub". Without it, the words speak of the Git provider. */
  gitProviderName?: string | undefined;
  /** The branch that the words name. */
  branch?: string | undefined;
  /** The name that a new design asked for. */
  designName?: string | undefined;
}

interface CatalogueEntry {
  writeReason: (names: Required<AppErrorFacts>) => string;
  writeNextStep: (names: Required<AppErrorFacts>) => string;
  /** At least one, so an error without a way out does not compile. */
  actions: readonly [AppErrorAction, ...AppErrorAction[]];
}

const WAIT = () => "Wait a moment, then try again.";

/** The words and the steps of each error. The key is the code. */
export const CATALOGUE = {
  /** The Git provider answered with a 5xx. */
  "repository-unavailable": {
    writeReason: ({ gitProviderName }) => `${gitProviderName} is not available.`,
    writeNextStep: WAIT,
    actions: ["retry"],
  },
  /** Our server got no answer from the Git provider. */
  "repository-unreachable": {
    writeReason: ({ gitProviderName }) => `${gitProviderName} did not respond.`,
    writeNextStep: WAIT,
    actions: ["retry"],
  },
  /** A request went quiet for longer than `SILENCE_LIMIT_MS`. */
  "repository-silent": {
    writeReason: ({ gitProviderName }) => `${gitProviderName} took too long to respond.`,
    writeNextStep: () => "Check your connection, then try again.",
    actions: ["retry"],
  },
  /** Our own server failed, and the Git provider had no part in it. */
  "server-error": {
    writeReason: () => "The server had a problem.",
    writeNextStep: WAIT,
    actions: ["retry"],
  },
  /** The request did not leave the browser, or no server took it. */
  "no-network": {
    writeReason: () => "There is no connection to the server.",
    writeNextStep: () => "Check your connection, then try again.",
    actions: ["retry"],
  },
  /** A page from before a deployment asked for a part of the app that the deployment removed. */
  "app-updated": {
    writeReason: () => "A new version is available.",
    writeNextStep: () => "Reload the page to use it.",
    actions: ["reload"],
  },
  "too-many-requests": {
    writeReason: () => "There were too many requests in a short time.",
    writeNextStep: () => "Wait a minute, then try again.",
    actions: ["retry"],
  },
  "too-large": {
    writeReason: () => "The change is too large to send.",
    writeNextStep: () => "One push can hold 50 MB.",
    actions: ["open-repository"],
  },
  "signed-out": {
    writeReason: () => "You are signed out.",
    writeNextStep: () => "Sign in, then try again.",
    actions: ["sign-in"],
  },
  /** The session holds no live connection to the Git provider. */
  "not-connected": {
    writeReason: ({ gitProviderName }) => `Your account is not connected to ${gitProviderName}.`,
    writeNextStep: () => "Connect it, then try again.",
    actions: ["reconnect"],
  },
  /** Somebody disconnected it in another tab. */
  "connection-gone": {
    writeReason: () => "This connection is not there any more.",
    writeNextStep: () => "Reload the page to see what is there now.",
    actions: ["reload"],
  },
  "sign-in-connection": {
    writeReason: ({ gitProviderName }) => `You signed in with ${gitProviderName}.`,
    writeNextStep: () => "Sign out to end this connection.",
    actions: ["sign-out"],
  },
  /** The Git provider does not take the credential any more. */
  "connection-refused": {
    writeReason: ({ gitProviderName }) => `${gitProviderName} no longer accepts your connection.`,
    writeNextStep: () => "Reconnect, then try again.",
    actions: ["reconnect"],
  },
  /** A Git provider says the same for a repository that is not there and for one that is not yours. */
  "repository-not-found": {
    writeReason: ({ gitProviderName }) =>
      `${gitProviderName} does not show this repository to you.`,
    writeNextStep: () => "It may have a new name, or your connection may not include it.",
    actions: ["add-repositories", "reconnect"],
  },
  "no-access": {
    writeReason: () => "Your connection cannot write to this repository.",
    writeNextStep: () => "Ask its owner for access, or choose another repository.",
    actions: ["add-repositories", "reconnect"],
  },
  /** Somebody else pushed first. */
  "newer-commits": {
    writeReason: () => "The repository has newer commits.",
    writeNextStep: () => "Try again to start from them.",
    actions: ["retry"],
  },
  /** A design is published to a repository that has a history of its own. */
  "repository-in-use": {
    writeReason: ({ branch }) => `The repository has commits on ${branch} already.`,
    writeNextStep: () => "Choose an empty repository.",
    actions: ["choose-repository"],
  },
  /** A new branch that starts from no commit of the repository. */
  "unrelated-history": {
    writeReason: ({ branch }) => `${branch} has no commit in common with the repository.`,
    writeNextStep: () => "Export the design file to keep it, then open the repository again.",
    actions: ["export-design", "open-repository"],
  },
  /** The branch moved while this browser had work of its own on it. */
  "versions-differ": {
    writeReason: () => "The repository has a version that this browser does not.",
    writeNextStep: () => "Choose which one to keep.",
    actions: ["choose-version"],
  },
  /** The file of a version is there, and this build cannot read it. */
  "version-unreadable": {
    writeReason: ({ branch, gitProviderName }) =>
      `The version of ${branch} on ${gitProviderName} cannot be read.`,
    writeNextStep: () => "Repair the file in the repository, then try again.",
    actions: ["open-on-git-provider", "retry"],
  },
  /** The Git provider took the push and refused the change, as a rule of the branch does. */
  "change-refused": {
    writeReason: ({ gitProviderName }) => `${gitProviderName} refused the change.`,
    writeNextStep: () => "Check the rules of the branch.",
    actions: ["open-on-git-provider"],
  },
  "uncommitted-changes": {
    writeReason: ({ branch }) => `Your changes on ${branch} are not committed.`,
    writeNextStep: () => "Commit them first, then try again.",
    actions: ["commit", "open-repository"],
  },
  "branches-differ": {
    writeReason: ({ branch }) => `You and the repository both have new commits on ${branch}.`,
    writeNextStep: () => "Open a design on that branch and sync first.",
    actions: ["open-repository"],
  },
  "branch-not-switched": {
    writeReason: ({ branch }) => `${branch} was created, but this browser could not switch to it.`,
    writeNextStep: () => "Switch to it now, or later in the list of branches.",
    actions: ["switch-branch"],
  },
  "branch-in-use": {
    writeReason: ({ branch }) => `This browser is on ${branch}.`,
    writeNextStep: () => "Switch to another branch first.",
    actions: ["switch-branch"],
  },
  /** A rename or a move of the design is not finished, and the two cannot run at once. */
  "change-in-progress": {
    writeReason: () => "Another change to where this design is kept is not finished.",
    writeNextStep: WAIT,
    actions: ["retry"],
  },
  /** An object of git is lost, as a browser that refused a write could leave it (ADR-057). */
  "history-incomplete": {
    writeReason: () => "A part of the history is missing in this browser.",
    writeNextStep: () => "Export the design file to keep what is on the board.",
    actions: ["export-design"],
  },
  /** A design file of another version, or one that somebody changed by hand. */
  "file-unreadable": {
    writeReason: () => "This version of the app cannot read the file.",
    writeNextStep: () => "Download it to keep what is in it.",
    actions: ["download"],
  },
  "branch-missing": {
    writeReason: ({ branch }) => `This repository has no branch called ${branch}.`,
    writeNextStep: () => "Open the design from the list of designs.",
    actions: ["open-designs"],
  },
  "file-missing": {
    writeReason: () => "The file of this design is not in this browser.",
    writeNextStep: () => "Reload the page to see what is there now.",
    actions: ["reload"],
  },
  "copy-refused": {
    writeReason: () => "This browser did not allow the copy.",
    writeNextStep: () => "Download the file instead.",
    actions: ["download"],
  },
  "name-taken": {
    writeReason: ({ designName }) => `There is a design called ${designName} already.`,
    writeNextStep: () => "Give this one another name.",
    actions: ["retry"],
  },
  /** The files of a copy are shared by its designs, and a switch of branch writes over all of them. */
  "other-design-uncommitted": {
    writeReason: ({ designName }) => `Your changes to ${designName} are not committed.`,
    writeNextStep: () => "Open that design and commit them, then try again.",
    actions: ["commit", "retry"],
  },
  /** Both sides changed a design that is not the one on the board. */
  "other-design-differs": {
    writeReason: ({ designName }) => `Both sides changed another design, ${designName}.`,
    writeNextStep: () => "Open that design and choose a version, then sync again.",
    actions: ["retry"],
  },
  "open-in-another-tab": {
    writeReason: ({ designName }) => `A design called ${designName} is open in another tab.`,
    writeNextStep: () => "Close it there, then try again.",
    actions: ["retry"],
  },
  /** This tab has left the page of the design, and its last write has not landed. */
  "still-saving": {
    writeReason: ({ designName }) => `The last edits of ${designName} are still being saved.`,
    writeNextStep: () => "Wait a moment, or reload the page, then try again.",
    actions: ["retry", "reload"],
  },
  "storage-full": {
    writeReason: () => "This browser has no space left.",
    writeNextStep: () => "Free some space on this device, then try again.",
    actions: ["retry"],
  },
  "storage-failed": {
    writeReason: () => "This browser could not use its storage.",
    writeNextStep: () => "Reload the page, then try again.",
    actions: ["reload"],
  },
  /** Anything that no reader knows. The person sees its message, and the console has the error. */
  "unexpected-error": {
    writeReason: () => "Something unexpected went wrong.",
    writeNextStep: () => "Try again, or reload the page.",
    actions: ["retry", "reload"],
  },
} as const satisfies Record<string, CatalogueEntry>;

export type AppErrorCode = keyof typeof CATALOGUE;

export interface ErrorWords {
  reason: string;
  nextStep: string;
}

/** The two sentences of a code, with a general word for each name that the caller does not know. */
export const writeErrorWords = (
  code: AppErrorCode,
  {
    gitProviderName = "The Git provider",
    branch = "this branch",
    designName = "that",
  }: AppErrorFacts = {},
): ErrorWords => {
  const { writeReason, writeNextStep }: CatalogueEntry = CATALOGUE[code];
  const names = { gitProviderName, branch, designName };
  return { reason: writeReason(names), nextStep: writeNextStep(names) };
};
