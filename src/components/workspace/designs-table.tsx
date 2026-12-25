"use client";

import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { FailureMessage } from "@/components/ui/failure-message";
import { NodeIcon } from "@/components/ui/icons";
import { Noted } from "@/components/ui/noted";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { useDesignHref } from "@/components/workspace/design-href";
import { FailureAction } from "@/components/workspace/failure-action";
import { showFailure } from "@/components/workspace/show-failure";
import { StoreName } from "@/components/workspace/store-icon";
import { useStoreDesigns } from "@/components/workspace/use-store-designs";
import { DesignExport, ForgetRepository } from "@/components/workspace/workspace-list";
import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { describeChangedAt, formatChangedAt } from "@/shared/lib/dates";
import { plural } from "@/shared/lib/format";
import { removeRecentDesigns } from "@/workspace/storage/recent";
import { removeRepository } from "@/workspace/storage/workspace";
import { announceWorkspaceChanged } from "@/workspace/storage/workspace-changed";

import type { StoreDesignRow } from "@/components/workspace/use-store-designs";
import type { LocalStore } from "@/workspace/local-store";
import type { ReactNode } from "react";

interface DesignsTableProps {
  stores: LocalStore[];
  /** False on a store's own page, whose title already names the store. */
  showsStoreHeadings?: boolean;
}

interface StoreRowsProps {
  store: LocalStore;
  showsStoreHeading: boolean;
}

interface DesignRowProps {
  store: LocalStore;
  row: Extract<StoreDesignRow, { kind: "design" }>;
  readAtMs: number;
  onForget: (id: string, name: string) => void;
}

interface SealedRowProps {
  row: Extract<StoreDesignRow, { kind: "sealed" }>;
  onForget: (id: string, name: string) => void;
}

interface MessageRowProps {
  children: ReactNode;
}

const COLUMN_COUNT = 4;
const MISSING_FIGURE = "—";

/** The designs of each store, under one header row, newest first in each store. */
export function DesignsTable({ stores, showsStoreHeadings = true }: DesignsTableProps) {
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <thead>
        <tr className="border-b border-border text-left text-xs text-muted-foreground">
          <th scope="col" className="py-2 pl-3 font-normal">
            Title
          </th>
          <th scope="col" className="w-36 py-2 font-normal">
            Edited
          </th>
          <th scope="col" className="w-24 py-2 font-normal">
            <span className="sr-only">Nodes</span>
          </th>
          <th scope="col" className="w-24 py-2">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      {stores.map((store) => (
        <StoreRows key={store.workspaceId} store={store} showsStoreHeading={showsStoreHeadings} />
      ))}
    </table>
  );
}

function StoreRows({ store, showsStoreHeading }: StoreRowsProps) {
  const listing = useStoreDesigns(store.workspaceId);
  const storeHref = sceneHref.localStore(store.addressSegment);

  const forget = (id: string, name: string) => {
    const handleFailure = (error: unknown) => {
      const title = { action: "Could not remove", name, thing: "the design" };
      showFailure({ title, error: readCaughtError(error) });
    };

    void removeRepository(store.workspaceId, id)
      .then((isGone) => {
        if (!isGone) throw new AppFailure("storage-failed");

        // A repository that has left this browser is not somewhere anybody was recently.
        removeRecentDesigns(store.workspaceId, id);
        announceWorkspaceChanged();
      })
      .catch(handleFailure);
  };

  // The list reads the store again each time that it is told of a change.
  const tryAgain = (
    <Button variant="outline" size="sm" onClick={announceWorkspaceChanged}>
      Try again
    </Button>
  );

  return (
    <tbody>
      {showsStoreHeading && (
        <tr className="border-b border-border">
          <th scope="rowgroup" colSpan={COLUMN_COUNT} className="pt-6 pb-2 text-left">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Link href={storeHref} className="underline-offset-4 hover:underline">
                <StoreName store={store} iconClassName="size-4" />
              </Link>
            </h2>
          </th>
        </tr>
      )}
      {listing.kind === "reading" && (
        <MessageRow>
          <DesignListSkeleton label="Reading this browser’s storage" />
        </MessageRow>
      )}
      {listing.kind === "failed" && (
        <MessageRow>
          <FailureMessage
            title="Could not list the designs"
            error={listing.error}
            action={<FailureAction error={listing.error} controls={{ retry: tryAgain }} />}
          />
        </MessageRow>
      )}
      {listing.kind === "read" && listing.rows.length === 0 && (
        <MessageRow>
          <p className="text-muted-foreground">No designs here yet.</p>
        </MessageRow>
      )}
      {listing.kind === "read" &&
        listing.rows.map((row) =>
          row.kind === "design" ? (
            <DesignRow
              key={`${row.repository.repository.id}:${row.design}`}
              store={store}
              row={row}
              readAtMs={listing.readAtMs}
              onForget={forget}
            />
          ) : (
            <SealedRow key={row.repository.repository.id} row={row} onForget={forget} />
          ),
        )}
    </tbody>
  );
}

function DesignRow({ store, row, readAtMs, onForget }: DesignRowProps) {
  const href = useDesignHref(row.repository, row.design, store);
  const editedNote =
    row.editedAtMs === undefined ? undefined : describeChangedAt(row.editedAtMs, readAtMs);
  const editedAt =
    row.editedAtMs === undefined ? (
      MISSING_FIGURE
    ) : (
      <Noted note={editedNote}>{formatChangedAt(row.editedAtMs, readAtMs)}</Noted>
    );
  const nodeCount =
    row.nodeCount === undefined ? (
      MISSING_FIGURE
    ) : (
      <span className="flex items-center gap-1.5">
        <NodeIcon aria-hidden className="size-3.5 shrink-0" />
        {plural(row.nodeCount, "node", "nodes")}
      </span>
    );

  const forget = (id: string) => {
    onForget(id, row.title);
  };

  return (
    <tr className="border-b border-border transition-colors hover:bg-accent/40">
      <td className="py-3 pr-4 pl-3">
        <Link href={href} className="block truncate font-medium underline-offset-4 hover:underline">
          {row.title}
        </Link>
      </td>
      <td className="py-3 text-muted-foreground tabular-nums">{editedAt}</td>
      <td className="py-3 text-muted-foreground tabular-nums">{nodeCount}</td>
      <td className="py-3 pr-2">
        <span className="flex justify-end gap-0.5">
          <DesignExport repository={row.repository} design={row.design} store={store} />
          <ForgetRepository repository={row.repository} onForget={forget} />
        </span>
      </td>
    </tr>
  );
}

function SealedRow({ row, onForget }: SealedRowProps) {
  const forget = (id: string) => {
    onForget(id, row.repository.repository.name);
  };

  return (
    <tr className="border-b border-border">
      <td className="py-3 pr-4 pl-3">
        <span className="flex items-baseline gap-3">
          <span className="truncate font-mono">{row.repository.repository.name}</span>
          <span className="shrink-0 text-muted-foreground">Sealed with an earlier key</span>
        </span>
      </td>
      <td className="py-3 font-mono text-muted-foreground">{MISSING_FIGURE}</td>
      <td className="py-3 font-mono text-muted-foreground">{MISSING_FIGURE}</td>
      <td className="py-3 pr-2">
        <span className="flex justify-end">
          <ForgetRepository repository={row.repository} onForget={forget} />
        </span>
      </td>
    </tr>
  );
}

function MessageRow({ children }: MessageRowProps) {
  return (
    <tr className="border-b border-border">
      <td colSpan={COLUMN_COUNT} className="px-3 py-4">
        {children}
      </td>
    </tr>
  );
}
