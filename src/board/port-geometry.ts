import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What a port is on the board: how big its dot is, and what it is called.
 */

/**
 * Smaller than it was, because two ports on one edge have to clear each other.
 * At the old radius of 11 their discs overlapped.
 */
export const DOT_RADIUS = 8;

/**
 * The port name a new edge out of this node should carry.
 *
 * There is only ever one — every component in the registry declares exactly one
 * port per direction — so this is a lookup with a single answer rather than a
 * choice. It exists because the DOCUMENT records which port an edge leaves by,
 * and the drag that creates one has to name it.
 *
 * `undefined` for a component that declares no `out` at all, which the four
 * datastores do. An edge out of one is change-data-capture or replication and
 * has to be drawable: `ports` ranks the insertion menu, it does not gate the
 * geometry. Invariant 7.
 */
export const getOutPortName = (component: ComponentDefinition | undefined): string | undefined =>
  component?.ports.out?.[0]?.key;
