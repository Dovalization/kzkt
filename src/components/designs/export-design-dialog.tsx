"use client";

import { useEffect, useRef, useState } from "react";

import { Copy, Download, FileCode } from "lucide-react";

import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { toast, toNamedMessage } from "@/components/ui/toast";

import type { ReactElement } from "react";

type FileRead = { kind: "reading" } | { kind: "read"; text: string } | { kind: "unreadable" };

interface ExportDesignDialogProps {
  /** What the download is called, `<name>.design.yaml`. */
  fileName: string;
  /**
   * The file's text, read when the dialog opens rather than when its trigger renders: the designs
   * list draws a trigger per design, and reading every file to draw a list is the cost this avoids.
   */
  readText: () => Promise<string | undefined>;
  /** What opens it. `DialogTrigger` renders this element rather than wrapping it. */
  trigger: ReactElement;
}

/**
 * A design as the file it is, to copy or to download.
 *
 * Both, because the two ends want different things: a file goes to a folder or a repository, and
 * the text goes into a message, an issue, or the import form of another browser. The text is on
 * screen as well, so what is handed over is seen first.
 */
export function ExportDesignDialog({ fileName, readText, trigger }: ExportDesignDialogProps) {
  const [read, setRead] = useState<FileRead>({ kind: "reading" });
  const designFileRef = useRef<HTMLTextAreaElement>(null);
  const [isCopyRefused, setIsCopyRefused] = useState(false);

  const onOpenChange = (isOpen: boolean) => {
    if (!isOpen) return;
    setIsCopyRefused(false);
    setRead({ kind: "reading" });
    void readText().then((text) => {
      setRead(text === undefined ? { kind: "unreadable" } : { kind: "read", text });
    });
  };

  const text = read.kind === "read" ? read.text : undefined;
  const isReady = text !== undefined;

  // The dialog focuses the text box before the file arrives, and a value set on a focused box puts
  // the caret, and the view, at its end.
  useEffect(() => {
    const designFile = designFileRef.current;
    if (!designFile || text === undefined) return;
    designFile.setSelectionRange(0, 0);
    designFile.scrollTop = 0;
  }, [text]);
  const placeholder =
    read.kind === "unreadable" ? "This design could not be read." : "Reading the file…";

  const onDownload = () => {
    if (text === undefined) return;
    saveAsFile(text, fileName);
  };

  const onCopy = () => {
    if (text === undefined) return;
    void navigator.clipboard.writeText(text).then(
      () => {
        setIsCopyRefused(false);
        toast.add({
          ...toNamedMessage({ action: "Copied", name: fileName, thing: "the file" }),
          type: "success",
        });
      },
      () => {
        setIsCopyRefused(true);
      },
    );
  };

  return (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader
          icon={<FileCode aria-hidden />}
          tone={isCopyRefused || read.kind === "unreadable" ? "destructive" : "neutral"}
        >
          <DialogTitle>Export {fileName}</DialogTitle>
        </DialogHeader>
        <DialogDescription>
          Copy the text, or download the file. The import form takes either.
        </DialogDescription>

        <Textarea
          ref={designFileRef}
          readOnly
          aria-label="Design file"
          className="h-72 font-mono text-xs"
          placeholder={placeholder}
          value={text ?? ""}
        />

        {isCopyRefused && (
          <p role="alert" className="text-sm text-destructive">
            Could not copy. Download the file instead.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" disabled={!isReady} onClick={onCopy}>
            <Copy aria-hidden />
            Copy
          </Button>
          <Button disabled={!isReady} onClick={onDownload}>
            <Download aria-hidden />
            Download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
