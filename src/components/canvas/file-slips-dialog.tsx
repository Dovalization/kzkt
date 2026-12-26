"use client";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { FileText } from "lucide-react";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { components } from "./registry";
import { buildSlipRepair, formatSlipLine, getSlipPlace } from "./slip-repair";

import type { DesignStore, DesignStoreState } from "@/design/store";
import type { FileSlip } from "kzkt/design/format/slips";

interface FileSlipsDialogProps {
  slips: readonly FileSlip[];
  store: DesignStore;
  onRepair: (slip: FileSlip) => void;
  onEntryChange: (slip: FileSlip, nodeId: string) => void;
  onClose: () => void;
}

interface SlipRowProps extends Pick<FileSlipsDialogProps, "onRepair" | "onEntryChange"> {
  slip: FileSlip;
  board: Pick<DesignStoreState, "design" | "workload">;
}

interface EntrySelectProps extends Pick<SlipRowProps, "slip" | "board" | "onEntryChange"> {
  /** Names the request class for a screen reader. */
  place: string;
}

/** What a design file says and nothing reads, one row for each, with what puts it right. */
export function FileSlipsDialog({
  slips,
  store,
  onRepair,
  onEntryChange,
  onClose,
}: FileSlipsDialogProps) {
  const design = useStore(store, (state) => state.design);
  const workload = useStore(store, (state) => state.workload);
  const board = { design, workload };
  const rows = slips.map((slip) => ({ key: slip.keyPath.join("/"), slip }));
  const hasUnreadKey = slips.some(({ kind }) => kind === "unread-key");
  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) onClose();
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader icon={<FileText aria-hidden />}>
          <DialogTitle>Check the design file</DialogTitle>
        </DialogHeader>
        <DialogDescription>
          {hasUnreadKey
            ? "These lines have no effect. Your next change to the design removes them from the file."
            : "Requests enter at a node that is not in the design."}
        </DialogDescription>
        <ul className="flex flex-col gap-4">
          {rows.map(({ key, slip }) => (
            <SlipRow
              key={key}
              slip={slip}
              board={board}
              onRepair={onRepair}
              onEntryChange={onEntryChange}
            />
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One slip with what puts it right. The import preview lists the slips of a file with it too. */
export function SlipRow({ slip, board, onRepair, onEntryChange }: SlipRowProps) {
  const place = getSlipPlace(slip, board);
  const { nearestName } = slip;
  const canRepair = buildSlipRepair(slip, board) !== undefined;
  const handleRepair = () => {
    onRepair(slip);
  };

  return (
    <li className="flex items-center justify-between gap-4">
      <div className="min-w-0 text-sm">
        <p className="font-medium wrap-anywhere">{place}</p>
        <code className="font-mono wrap-anywhere">{formatSlipLine(slip)}</code>
        {nearestName !== undefined && slip.kind === "unread-key" && (
          <p className="text-muted-foreground">
            Did you mean <code className="font-mono text-foreground">{nearestName}</code>?
          </p>
        )}
      </div>
      {slip.kind === "unknown-entry" ? (
        <EntrySelect slip={slip} board={board} place={place} onEntryChange={onEntryChange} />
      ) : (
        canRepair && (
          <Button variant="outline" size="sm" className="shrink-0" onClick={handleRepair}>
            Use {nearestName}
          </Button>
        )
      )}
    </li>
  );
}

export function EntrySelect({ slip, board, place, onEntryChange }: EntrySelectProps) {
  const names = Object.fromEntries(
    board.design.nodes.map(({ id }) => [id, getNodeDisplayName(id, board.design, components)]),
  );
  const handleChange = (nodeId: unknown) => {
    onEntryChange(slip, String(nodeId));
  };

  return (
    <Select items={names} value={null} onValueChange={handleChange}>
      <SelectTrigger aria-label={`Entry point of ${place}`} className="w-48 shrink-0">
        <SelectValue placeholder="Choose the entry point" />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(names).map(([id, name]) => (
          <SelectItem key={id} value={id} label={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
