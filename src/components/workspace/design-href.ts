"use client";

import { useSyncExternalStore } from "react";

import { toDesignPath } from "kzkt/design/format/discover";

import { sceneHref } from "@/app/scenes";
import { readRememberedBranch } from "@/workspace/storage/last-branch";

import type { LocalStore } from "@/workspace/local-store";
import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * Where a design opens, including the branch it was last open on.
 *
 * **Extracted because two lists send you to the same place.** A design link in
 * a repository row and a design row under Recent have to land identically —
 * anything else and the same design has two addresses depending on which list
 * you clicked.
 *
 * The remembered branch rides on the LINK, not on what a bare URL means.
 * Omitting `?branch=` is the default branch, always and for everyone —
 * otherwise the same address opens two different designs for two people and
 * tells both it is the default. So the memory changes where this SENDS you
 * rather than how the destination reads its own address, and the URL you arrive
 * at says out loud which branch you got. Phase 38
 */

/**
 * A subscription to nothing.
 *
 * The remembered branch is written by another PAGE — the canvas — so it cannot
 * change while a list is on screen, and there is no event to listen for. Module
 * scope keeps the reference stable, which is what stops `useSyncExternalStore`
 * resubscribing on every render.
 */
const subscribeToNothing = () => () => {};

export const useDesignHref = (
  repository: WorkspaceRepository,
  design: string,
  store: LocalStore,
): string => {
  /*
   * `useSyncExternalStore` rather than an effect, because `localStorage` does
   * not exist on the server and a href that differed between the two renders is
   * a hydration mismatch. Its third argument is the server snapshot — the plain
   * link, which is correct until the browser can say otherwise — and it is the
   * one hook that expresses "this value has a different answer on each side"
   * without a `setState` in an effect.
   */
  const remembered = useSyncExternalStore(
    subscribeToNothing,
    () =>
      readRememberedBranch({
        workspaceId: store.workspaceId,
        repositoryId: repository.repository.id,
        designPath: toDesignPath(design),
      }),
    () => undefined,
  );

  const { origin } = repository;
  const path = origin
    ? sceneHref.repositoryDesign(origin.host, origin.projectPath, design)
    : sceneHref.localDesign(store.addressSegment, design);

  return remembered === undefined ? path : `${path}?branch=${encodeURIComponent(remembered)}`;
};
