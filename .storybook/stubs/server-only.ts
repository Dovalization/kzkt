/**
 * A no-op stand-in for the `server-only` marker package.
 *
 * The same alias `tests/stubs/server-only.ts` installs, for the same reason and
 * with the same limits: `server-only` resolves to a module that throws unless
 * the bundler asks for the `react-server` condition, which is what makes it a
 * build error in the app and unimportable anywhere else. Storybook builds for
 * the browser, so it gets the throwing entry.
 *
 * This does not weaken the guarantee. The marker's job is to fail the NEXT
 * build, which it still does — and BD002 in `scripts/check-code-style.ts`
 * asserts the import is there to fail with.
 */
export {};
