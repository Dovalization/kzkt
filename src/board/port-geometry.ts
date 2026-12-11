import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What a port is on the board: how big its dot is, and what it is called.
 *
 * **It used to place them, and it placed them wrongly.** `portAnchors` put every
 * `in` on a card's left edge and every `out` on its right, spread along it — and
 * kept saying so in its own docstring for a whole phase after `resolveEdgeAttachments`
 * started choosing sides from where the other node sits. Nothing drew through it
 * by the end: it survived as a NAME lookup wearing a geometry function's shape,
 * which is how a stale claim goes unnoticed. `edgeAnchorPoint` and `edgeAnchors`,
 * the two callers that did want points from it, were dead in `src` and went with
 * it at Phase 45.
 *
 * What is left is the two things about a port that are still true. Where one
 * SITS is `buildCandidatePorts`' answer now, in `edge-attachments`, alongside every
 * other question about which side an edge meets a card on.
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
