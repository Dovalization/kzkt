"use client";

import { Download } from "lucide-react";

import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";

import type { ReactNode } from "react";

interface UnreadableFileProps {
  /** The sentence that says what could not be read. */
  title: string;
  reason: string;
  /** What the download is called, `<name>.design.yaml`. */
  fileName: string;
  /** The stored bytes, as they are: the download hands over what this build could not read. */
  text: string;
  /** Actions after the download, such as starting again. */
  children?: ReactNode;
}

/** A design file that this build cannot read: the reason, and the file to download. */
export function UnreadableFile({ title, reason, fileName, text, children }: UnreadableFileProps) {
  const onDownload = () => {
    saveAsFile(text, fileName);
  };

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <h1 className="text-base font-semibold">{title}</h1>
      <p className="max-w-prose font-mono text-xs leading-relaxed break-words text-muted-foreground">
        {reason}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onDownload}>
          <Download />
          Download the file
        </Button>
        {children}
      </div>
    </div>
  );
}
