"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";

import { FileText } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { List, ListRow, RowTitle } from "@/components/ui/list-row";
import { listUnsavedDesigns } from "@/design/storage/unsaved";

/** Another tab's writes never reach this one's `sessionStorage`, so there is nothing to hear. */
const subscribeToNothing = (): (() => void) => () => undefined;

/** The tab's keys, joined: a stable value that changes when a design is added or removed. */
const keysOfTab = (): string =>
  Array.from({ length: window.sessionStorage.length }, (_, index) =>
    window.sessionStorage.key(index),
  ).join("\n");

export function UnsavedDesignList() {
  const keys = useSyncExternalStore(subscribeToNothing, keysOfTab, () => undefined);
  const designs = useMemo(
    () => (keys === undefined ? undefined : listUnsavedDesigns(window.sessionStorage)),
    [keys],
  );

  if (designs === undefined) return null;

  if (designs.length === 0) {
    const newDesignHref = sceneHref.newDesign();
    return (
      <p className="text-sm text-muted-foreground">
        This tab keeps no designs.{" "}
        <Link href={newDesignHref} className="underline underline-offset-4">
          Start a new design
        </Link>
      </p>
    );
  }

  return (
    <List>
      {designs.map(({ name, title }) => {
        const href = sceneHref.unsavedDesign(name);
        const shownTitle = title ?? name;
        return (
          <ListRow
            key={name}
            href={href}
            icon={<FileText aria-hidden className="size-4" />}
            title={<RowTitle>{shownTitle}</RowTitle>}
            secondary={<span className="font-mono text-xs text-muted-foreground">{name}</span>}
          />
        );
      })}
    </List>
  );
}
