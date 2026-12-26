"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

import { useStore } from "zustand";

import { toast } from "@/components/ui/toast";

import { FileSlipsDialog } from "./file-slips-dialog";
import {
  buildSlipMessage,
  isSameBoard,
  isSlipOpen,
  setEntryOn,
  setNearestNameOn,
} from "./slip-repair";

import type { DesignStore, DesignStoreState } from "@/design/store";
import type { FileSlip } from "kzkt/design/format/slips";
import type { ReactNode } from "react";

type Board = Pick<DesignStoreState, "design" | "workload">;

/** The lines of the file as it was last read, with the board that had them. */
interface ReadFile {
  slips: readonly FileSlip[];
  board: Board;
}

interface FileSlipsValue {
  store: DesignStore;
  file: ReadFile | undefined;
}

/** What the Issues panel lists about the file, and what puts a line right. */
export interface FileLines {
  slips: readonly FileSlip[];
  board: Board;
  /** Whether the file still holds the lines: nothing changed on the board since it was read. */
  isAsRead: boolean;
  onRepair: (slip: FileSlip) => void;
  onEntryChange: (slip: FileSlip, nodeId: string) => void;
}

const FileSlipsContext = createContext<FileSlipsValue | null>(null);

interface FileSlipsProviderProps {
  value: FileSlipsValue;
  children: ReactNode;
}

export function FileSlipsProvider({ value, children }: FileSlipsProviderProps) {
  return <FileSlipsContext value={value}>{children}</FileSlipsContext>;
}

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

export const useFileLines = (): FileLines => {
  const value = useContext(FileSlipsContext);
  if (!value) throw new Error("useFileLines must be called inside <DesignProvider>");
  const { store, file } = value;
  const design = useStore(store, (state) => state.design);
  const workload = useStore(store, (state) => state.workload);
  const board = { design, workload };

  return {
    board,
    isAsRead: file !== undefined && isSameBoard(board, file.board),
    slips: file ? file.slips.filter((slip) => isSlipOpen(slip, board, file.board)) : [],
    onRepair: (slip) => {
      applyNearestName(store, slip);
    },
    onEntryChange: (slip, nodeId) => {
      setEntryOn(store, slip, nodeId);
    },
  };
};

/**
 * Says once what a design file has that nothing reads, and offers what puts it right. The rows stay
 * while they are open, also after a change took their lines out of the file.
 */
export const useFileSlips = (
  store: DesignStore,
): {
  showSlips: (slips: readonly FileSlip[]) => void;
  slipsDialog: ReactNode;
  fileSlips: FileSlipsValue;
} => {
  const [shown, setShown] = useState<readonly FileSlip[]>([]);
  const [file, setFile] = useState<ReadFile>();
  const fileSlips = useMemo(() => ({ store, file }), [store, file]);
  const said = useRef(new Set<string>());

  const showSlips = useCallback(
    (slips: readonly FileSlip[]) => {
      // After the file is on the board, so that the lines are kept with the board that has them.
      queueMicrotask(() => {
        const { design, workload } = store.getState();
        setFile({ slips, board: { design, workload } });
      });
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
  return { showSlips, slipsDialog, fileSlips };
};
