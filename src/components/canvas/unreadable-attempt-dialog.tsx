"use client";

import { toDesignPath } from "kzkt/design/format/discover";
import { Download, TriangleExclamationPoint } from "lucide-react";

import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface UnreadableAttemptDialogProps {
  scenarioId: string;
  /** The stored bytes, as they are. */
  text: string;
  reason: string;
  onStartAgain: () => void;
}

/**
 * Saved work on a scenario that this build cannot read. It stays open until the person starts
 * again, so the starter never replaces the file before they can download it.
 */
export function UnreadableAttemptDialog({
  scenarioId,
  text,
  reason,
  onStartAgain,
}: UnreadableAttemptDialogProps) {
  const fileName = toDesignPath(scenarioId);

  const onDownload = () => {
    saveAsFile(text, fileName);
  };

  return (
    <Dialog open>
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogHeader icon={<TriangleExclamationPoint aria-hidden />} tone="warning">
          <DialogTitle>Your saved work on this scenario could not be read</DialogTitle>
        </DialogHeader>
        <DialogDescription className="font-mono text-xs break-words">{reason}</DialogDescription>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Download the file to keep it. Start again deletes the saved file and opens the
          scenario&rsquo;s starter.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onDownload}>
            <Download />
            Download the file
          </Button>
          <Button onClick={onStartAgain}>Start again</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
