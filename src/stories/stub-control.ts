/**
 * The one knob `.storybook/stubs/auth.ts` reads.
 *
 * Every Server Action starts by asking who is asking, so the session stub is
 * the seam that decides what the rest of the action does — and it is the only
 * one needed to reach the two states a story otherwise cannot render.
 *
 * Resolving to `null`, which is the default, makes an action return
 * `unauthorized()`: a real failure `Result`, so the error branch a component
 * writes is the branch that runs. Never resolving leaves the action in flight,
 * so `useTransition` and `useActionState` sit in `pending` for as long as the
 * story is on screen. Neither is a mock of the component's own behaviour —
 * both are the component doing exactly what it does, against an answer that
 * takes forever or says no.
 *
 * A plain object rather than setters: a story flips the field in `beforeEach`
 * and Storybook runs the returned cleanup, which is the whole lifecycle.
 */
export const stubControl = { sessionNeverResolves: false };

/**
 * `beforeEach` for a story that should sit in its pending state.
 *
 * Returns the cleanup Storybook calls when the story unmounts, so the flag
 * cannot leak into the next one — every story shares one module instance.
 */
export const holdActionsPending = () => {
  stubControl.sessionNeverResolves = true;
  return () => {
    stubControl.sessionNeverResolves = false;
  };
};
