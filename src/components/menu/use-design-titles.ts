"use client";

import { useEffect, useState } from "react";

import { toDesignPath } from "kzkt/design/format/discover";

import { toDesignTitle } from "@/components/menu/design-title";
import { toOpenedKey } from "@/components/workspace/use-recent-designs";
import { readFile } from "@/workspace/storage/working-tree";

import type { OpenedDesign } from "@/components/workspace/use-recent-designs";

/**
 * The title of each design listed, by `toOpenedKey`, as it is read.
 *
 * It reads only the files listed, after the first paint. Until a title arrives, a design has no
 * entry, and the caller shows the file's name. A file that cannot be read keeps the name.
 */
export const useDesignTitles = (designs: OpenedDesign[]): Record<string, string> => {
  const [titles, setTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    const mounted = { isCurrent: true };

    void Promise.all(
      designs.map(async (opened) => {
        const text = await readFile(
          opened.store.workspaceId,
          opened.repository.repository.id,
          toDesignPath(opened.design),
        ).catch(() => undefined);
        return [toOpenedKey(opened), await toDesignTitle(text, opened.design)] as const;
      }),
    ).then((entries) => {
      if (mounted.isCurrent) setTitles(Object.fromEntries(entries));
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [designs]);

  return titles;
};
