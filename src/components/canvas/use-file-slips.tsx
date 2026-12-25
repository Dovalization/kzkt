"use client";

import { useCallback, useRef, useState } from "react";

import { toast } from "@/components/ui/toast";

import { FileSlipsDialog } from "./file-slips-dialog";
import { buildSlipMessage, setEntryOn, setNearestNameOn } from "./slip-repair";

import type { DesignStore } from "@/design/store";
import type { FileSlip } from "kzkt/design/format/slips";
import type { ReactNode } from "react";

const getSlipKey = ({ keyPath, written }: FileSlip): string => JSON.stringify([keyPath, written]);

/** The message waits to be read, and the design can change meanwhile. */
const NO_LONGER_FITS = {
  title: "This design changed",
  description: "The line from the file does not fit it any more.",
  type: "info" as const,
};

const applyNearestName = (store: DesignStore, slip: FileSlip): void => {
  if (!setNearestNameOn(store, slip)) toast.add(NO_LONGER_FITS);
};

/**
 * Says once what a design file has that nothing reads, and offers what puts it right. The rows stay
 * while they are open, also after a change took their lines out of the file.
 */
export const useFileSlips = (
  store: DesignStore,
): { showSlips: (slips: readonly FileSlip[]) => void; slipsDialog: ReactNode } => {
  const [shown, setShown] = useState<readonly FileSlip[]>([]);
  const said = useRef(new Set<string>());

  const showSlips = useCallback(
    (slips: readonly FileSlip[]) => {
      const isSaid = slips.every((slip) => said.current.has(getSlipKey(slip)));
      if (isSaid) return;
      for (const slip of slips) said.current.add(getSlipKey(slip));

      // After the file is on the board, so that a place has the name that the person sees there.
      queueMicrotask(() => {
        const { title, description, repairLabel } = buildSlipMessage(slips, store.getState());
        const [slip] = slips;
        const isOnePress = repairLabel !== undefined && slip !== undefined;
        toast.add({
          title,
          description,
          type: "warning",
          // It is said once, and the lines go with the next change, so it waits to be read.
          timeout: 0,
          actionProps: isOnePress
            ? {
                children: repairLabel,
                onClick: () => {
                  applyNearestName(store, slip);
                },
              }
            : {
                children: "Show",
                onClick: () => {
                  setShown(slips);
                },
              },
        });
      });
    },
    [store],
  );

  const removeRow = (slip: FileSlip) => {
    setShown((rows) => rows.filter((row) => row !== slip));
  };
  const handleRepair = (slip: FileSlip) => {
    applyNearestName(store, slip);
    removeRow(slip);
  };
  const handleEntryChange = (slip: FileSlip, nodeId: string) => {
    setEntryOn(store, slip, nodeId);
    removeRow(slip);
  };
  const handleClose = () => {
    setShown([]);
  };

  const slipsDialog = shown.length > 0 && (
    <FileSlipsDialog
      slips={shown}
      store={store}
      onRepair={handleRepair}
      onEntryChange={handleEntryChange}
      onClose={handleClose}
    />
  );
  return { showSlips, slipsDialog };
};
