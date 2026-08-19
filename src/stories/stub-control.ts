/**
 * The one knob `.storybook/stubs/auth.ts` reads.
 *
 * Every Server Action starts by asking who is asking, so the session stub is
 * the seam that decides what the rest of the action does — and it is the only
 * one needed to reach the two states a story otherwise cannot render.
 *
 * Answering `null`, which is the default, makes an action return
 * `unauthorized()`: a real failure `Result`, so the error branch a component
 * wrote is the branch that runs. Holding the answer leaves the action in
 * flight, so `useTransition` and `useActionState` sit in `pending` for as long
 * as the story needs. Neither is a mock of the component's own behaviour —
 * both are the component doing exactly what it does, against an answer that
 * says no or has not come yet.
 */
const state = {
  isHeld: false,
  /** Resolves whatever call is currently waiting. Replaced on each hold. */
  release: () => {},
};

export const stubControl = {
  get sessionNeverResolves(): boolean {
    return state.isHeld;
  },
  set sessionNeverResolves(isHeld: boolean) {
    state.isHeld = isHeld;
    if (!isHeld) releaseHeldCalls();
  },
};

/**
 * What the stubs await.
 *
 * The held promise RESOLVES on release rather than never settling, and that is
 * the whole reason this is a module rather than a boolean. A promise that never
 * settles leaves React's transition pending forever, and Storybook renders the
 * stories in a file into one root — so a story that ended while still holding
 * would queue every later story's transition behind its own, and they would
 * fail somewhere else entirely.
 */
export const waitWhileHeld = async (): Promise<void> => {
  if (!state.isHeld) return;
  await new Promise<void>((resolve) => {
    state.release = resolve;
  });
};

/** Lets go of whatever is waiting, without changing whether the knob is on. */
export const releaseHeldCalls = (): void => {
  const { release } = state;
  state.release = () => {};
  release();
};

/**
 * `beforeEach` for a story that should sit in its pending state.
 *
 * Returns the cleanup Storybook calls when the story unmounts, which both turns
 * the knob off and lets the waiting call finish.
 */
export const holdActionsPending = () => {
  state.isHeld = true;
  return () => {
    state.isHeld = false;
    releaseHeldCalls();
  };
};
