"use client";

import { useId } from "react";
import { useRouter } from "next/navigation";

import { File, FolderGit2 } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { ConnectionLink } from "@/components/git-provider/connection-link";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogNote,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field-label";
import { GhostBoard } from "@/components/ui/ghost-board";
import { GitProviderMark } from "@/components/ui/git-provider-mark";

import type { ConnectionAction } from "@/components/git-provider/connection-link";
import type { GitProvider } from "@/git-provider/identity";
import type { ReactNode } from "react";

/** What the address names: a design, or a repository. */
export interface AccessSubject {
  kind: "design" | "repository";
  /** The design's name, or the repository's path. */
  name: string;
  /** Under the name: the repository's path for a design, its host for a repository. */
  detail: string;
}

interface AccessWindowProps {
  /** One or two words with the Git provider's name: "Connect GitHub". */
  title: string;
  gitProvider: GitProvider;
  subject: AccessSubject;
  /** The step that may let the person in, in one word. Absent where the Git provider has no page for it. */
  step?: (ConnectionAction & { label: string }) | undefined;
  /** The one note, at the foot. */
  note?: ReactNode;
  /** A line under the box, for what this browser holds of the subject. */
  children?: ReactNode;
}

const SUBJECT_LABEL: Record<AccessSubject["kind"], string> = {
  design: "Design",
  repository: "Repository",
};

/**
 * A window over an empty board, for an address that this person can open after one step.
 * X, Cancel and Escape go to the start page, because there is nothing behind the window to go back to.
 */
export function AccessWindow({
  title,
  gitProvider,
  subject,
  step,
  note,
  children,
}: AccessWindowProps) {
  const router = useRouter();
  const subjectLabelId = useId();
  const startHref = sceneHref.menu();
  const SubjectIcon = subject.kind === "design" ? File : FolderGit2;
  const mainClassName = buttonVariants();

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) router.push(startHref);
  };

  return (
    <>
      <GhostBoard />
      <Dialog open onOpenChange={handleOpenChange}>
        <DialogContent overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none">
          <DialogHeader icon={<GitProviderMark gitProvider={gitProvider} />}>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <FieldLabel id={subjectLabelId}>{SUBJECT_LABEL[subject.kind]}</FieldLabel>
            <div
              aria-labelledby={subjectLabelId}
              role="group"
              className="flex items-center gap-3 rounded-md border border-border px-3.5 py-2.5"
            >
              <SubjectIcon aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">{subject.name}</span>
                <span className="truncate text-sm text-muted-foreground">{subject.detail}</span>
              </span>
            </div>
            {children}
          </div>

          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            {step && (
              <ConnectionLink action={step} className={mainClassName}>
                {step.label}
              </ConnectionLink>
            )}
          </DialogFooter>
          {note !== undefined && <DialogNote>{note}</DialogNote>}
        </DialogContent>
      </Dialog>
    </>
  );
}
