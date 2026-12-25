"use client";

import { useId } from "react";

import { Upload } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/shared/utils/cn";

import type { ChangeEvent, ReactNode, Ref } from "react";

/** The area takes the height that the rest of the page leaves, and no less than 210 px. */
const AREA =
  "flex min-h-[max(13.125rem,calc(100dvh-29.375rem))] flex-col items-center justify-center gap-3 rounded-[10px] border border-dashed border-primary/40 p-6 text-center";

/** Every file ending that an importer reads. */
const ACCEPTED = ".yaml,.yml,.json,.jsonl,.gz";

/** A way to give the page a file, which takes the focus when somebody comes back to the two. */
export type ImportWay = "file" | "paste";

interface FileInputProps {
  onFileChosen: (file: File) => void;
  isFocused?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
}

interface ImportDropAreaProps {
  isFileOver: boolean;
  onFileChosen: (file: File) => void;
  onPasteText: () => void;
  /** What went wrong with the last file, under the buttons. */
  problem: ReactNode;
  focusedWay: ImportWay | undefined;
}

interface PasteAreaProps {
  text: string;
  onTextChange: (text: string) => void;
  onBack: () => void;
  problem: ReactNode;
}

interface ReadingAreaProps {
  name: string;
  /** What the file is, once its content is known. */
  says: string | undefined;
}

/** The browser's own file picker, not drawn: a label or a button stands for it. */
export function FileInput({ onFileChosen, inputRef, id, isFocused = false }: FileInputProps) {
  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    // The same file can be chosen again, after it was changed on disk.
    event.target.value = "";
    if (file) onFileChosen(file);
  };

  return (
    <input
      ref={inputRef}
      id={id}
      type="file"
      autoFocus={isFocused}
      accept={ACCEPTED}
      // Without an id there is no label: the button that opens it takes the focus.
      tabIndex={id === undefined ? -1 : undefined}
      aria-hidden={id === undefined ? true : undefined}
      className="peer sr-only"
      onChange={handleChange}
    />
  );
}

/** Where a file comes in: dropped anywhere on the page, chosen, or its text pasted. */
export function ImportDropArea({
  isFileOver,
  onFileChosen,
  onPasteText,
  problem,
  focusedWay,
}: ImportDropAreaProps) {
  const inputId = useId();

  if (isFileOver) {
    return (
      <div className={cn(AREA, "border-solid border-primary bg-primary/10 ring-3 ring-ring")}>
        <Upload aria-hidden className="size-6 text-primary" />
        <p className="text-base font-semibold">Drop it to import</p>
        <p className="text-sm text-muted-foreground">Anywhere on this page</p>
      </div>
    );
  }

  return (
    <div className={AREA}>
      <Upload aria-hidden className="size-5 text-primary" />
      <p className="text-base font-semibold">Drop a file here, or</p>
      <div className="flex flex-wrap justify-center gap-3">
        <FileInput id={inputId} onFileChosen={onFileChosen} isFocused={focusedWay === "file"} />
        <label
          htmlFor={inputId}
          className={cn(
            buttonVariants(),
            "cursor-pointer peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring",
          )}
        >
          Choose a file
        </label>
        <Button variant="outline" autoFocus={focusedWay === "paste"} onClick={onPasteText}>
          Paste text
        </Button>
      </div>
      <p className="text-xs text-muted-foreground-subtle">
        It is read in this browser, and not sent anywhere.
      </p>
      {problem}
    </div>
  );
}

/** The text of a file, pasted or typed in place of the file. */
export function PasteArea({ text, onTextChange, onBack, problem }: PasteAreaProps) {
  return (
    <div className={cn(AREA, "items-stretch text-left")}>
      <Textarea
        aria-label="Text of the file"
        autoFocus
        className="min-h-40 flex-1 resize-none font-mono"
        placeholder="A manifest set, a trace export or a design file"
        value={text}
        onChange={(event) => {
          onTextChange(event.target.value);
        }}
      />
      {problem}
      <Button variant="outline" onClick={onBack} className="self-start">
        Back
      </Button>
    </div>
  );
}

/** While a file is read, its name and what it is. */
export function ReadingArea({ name, says }: ReadingAreaProps) {
  return (
    <div role="status" className={cn(AREA, "border-solid")}>
      <Spinner className="size-6 text-primary" />
      <p className="text-base font-semibold">Reading {name}</p>
      <p className="text-sm text-muted-foreground">{says}</p>
    </div>
  );
}
