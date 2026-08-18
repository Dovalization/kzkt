/**
 * A stand-in for `@/shared/infra/prisma`, and the one that actually unblocks
 * the canvas stories.
 *
 * `@prisma/adapter-pg` reads `Buffer` at module scope. In a browser that is a
 * `ReferenceError` thrown before any component mounts, so a story that reached
 * a Server Action module — which every canvas provider does — never rendered a
 * frame. Aliasing `server-only` alone does not help: the throw is Prisma's, and
 * it fires whether or not the marker is present.
 *
 * The leaf is stubbed rather than each Server Action module, deliberately.
 * There are seventeen actions across three files and the list grows; there is
 * one database. Stubbing here means a story never has to be taught what a new
 * action is called, and an action that IS reached fails saying why rather than
 * returning a plausible empty result — which is the honest answer, since
 * Storybook has no server to answer it.
 */
export function getPrisma(): never {
  throw new Error(
    "There is no database in Storybook. A story reached a Server Action — mount the component with the props it renders from, or drive it with a stub, rather than through a call that needs Postgres.",
  );
}
