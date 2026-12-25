"use client";

import { useEffect, useState } from "react";

import { toDesignPath } from "kzkt/design/format/discover";

import { readCardContent } from "@/components/menu/card-content";
import { toOpenedKey } from "@/components/workspace/use-recent-designs";
import { readFileChangedAtMs } from "@/workspace/storage/history";
import { readFile } from "@/workspace/storage/working-tree";

import type { CardContent } from "@/components/menu/card-content";
import type { OpenedDesign } from "@/components/workspace/use-recent-designs";

export interface ContinueCardContent extends CardContent {
  changedAtMs: number | undefined;
  /** When this was read, which the words for a change count from. */
  readAtMs: number;
}

const readCard = async (opened: OpenedDesign): Promise<ContinueCardContent> => {
  const { workspaceId } = opened.store;
  const repositoryId = opened.repository.repository.id;
  const path = toDesignPath(opened.design);
  const text = await readFile(workspaceId, repositoryId, path).catch(() => undefined);
  const [content, changedAtMs] = await Promise.all([
    readCardContent(text, opened.design),
    readFileChangedAtMs(workspaceId, repositoryId, path, text ?? "").catch(() => undefined),
  ]);

  return { ...content, changedAtMs, readAtMs: Date.now() };
};

/**
 * What each design listed shows, by `toOpenedKey`, as it is read. It reads only the designs
 * listed, after the first paint. A design that has not been read yet has no entry.
 */
export const useContinueCards = (designs: OpenedDesign[]): Record<string, ContinueCardContent> => {
  const [cards, setCards] = useState<Record<string, ContinueCardContent>>({});

  useEffect(() => {
    const mounted = { isCurrent: true };

    void Promise.all(
      designs.map(async (opened) => [toOpenedKey(opened), await readCard(opened)] as const),
    ).then((entries) => {
      if (mounted.isCurrent) setCards(Object.fromEntries(entries));
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [designs]);

  return cards;
};
