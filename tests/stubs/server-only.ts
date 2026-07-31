/**
 * A no-op stand-in for the `server-only` marker package.
 *
 * `server-only` ships a module that throws unless resolved under the
 * `react-server` export condition. That is exactly what makes it useful in the
 * app — importing a server module from a Client Component becomes a build
 * error — and exactly what makes it unimportable in Vitest, which resolves the
 * default condition.
 *
 * Aliased in rather than fixed with `resolve.conditions`: forcing conditions
 * globally changed how `pg` resolved its own CommonJS internals and broke it
 * with `Class extends value [object Module]`. The blast radius of an alias is
 * one package.
 *
 * This does not weaken the guarantee. The marker's job is to fail the *Next
 * build*, which it still does — see BD002 in the style checker, which asserts
 * the import is present in the first place.
 */
export {};
