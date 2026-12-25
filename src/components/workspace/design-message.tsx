"use client";

import { Download } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";
import { PageLink, PageMessage } from "@/components/ui/page-message";
import { FailureAction } from "@/components/workspace/failure-action";
import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";

import type { ChainFault } from "@/components/ui/broken-chain";
import type { Repository } from "@/git-provider/repository";
import type { AppError } from "@/shared/errors/app-error";
import type { AppErrorCode } from "@/shared/errors/catalogue";
import type { ReactNode } from "react";

interface DesignMessageProps {
  title: string;
  fault: ChainFault;
  error?: AppError;
  /** The step that helps, after "Home". */
  action: ReactNode;
  children: ReactNode;
}

interface DesignNotOpenedProps {
  design: string;
  error: AppError;
  /** Where the design is, where it is not in this browser alone. */
  repository?: Repository | undefined;
  /** The list that has the design. */
  designsHref: string;
  onRetry: () => void;
}

interface UnreadableDesignProps {
  /** The file as a person knows it, with its repository where it has one. */
  name: string;
  /** What the download is called, `<name>.design.yaml`. */
  fileName: string;
  /** The stored text, as it is: the download hands over what this build could not read. */
  text: string;
  reason: string;
}

/** The whole page where a board would be. */
export function DesignMessage({ title, fault, error, action, children }: DesignMessageProps) {
  const homeHref = sceneHref.menu();
  const actions = (
    <>
      <PageLink href={homeHref}>Home</PageLink>
      {action}
    </>
  );

  return (
    <main className="flex h-full flex-col items-center justify-center overflow-y-auto">
      <PageMessage title={title} fault={fault} actions={actions} {...(error && { error })}>
        {children}
      </PageMessage>
    </main>
  );
}

/** What failed between this browser and the repository. Anything else failed in this browser. */
const CODES_ON_THE_WAY: ReadonlySet<AppErrorCode> = new Set([
  "repository-unavailable",
  "repository-unreachable",
  "repository-silent",
  "server-error",
  "no-network",
  "too-many-requests",
  "signed-out",
  "not-connected",
  "connection-refused",
  "repository-not-found",
  "no-access",
]);

/** A design that is there, or can be, and did not open. */
export function DesignNotOpened({
  design,
  error,
  repository,
  designsHref,
  onRetry,
}: DesignNotOpenedProps) {
  const isOnTheWay = CODES_ON_THE_WAY.has(error.code);
  // The reason is a sentence, and a title has no full stop.
  const title = isOnTheWay ? error.reason.replace(/\.$/, "") : "Could not open the design";
  const controls = {
    retry: <Button onClick={onRetry}>Try again</Button>,
    "open-designs": (
      <PageLink href={designsHref} isMain>
        All designs
      </PageLink>
    ),
  };
  const action = (
    <FailureAction error={error} repository={repository} controls={controls} isMainAction />
  );

  return (
    <DesignMessage title={title} fault={isOnTheWay ? "edge" : "node"} error={error} action={action}>
      <p>
        {isOnTheWay ? (
          <>
            <b>{design}</b> could not be opened.
          </>
        ) : (
          error.reason
        )}
      </p>
      <p>{error.nextStep}</p>
    </DesignMessage>
  );
}

/** A design file that this build cannot read. It is there, so it can be downloaded. */
export function UnreadableDesign({ name, fileName, text, reason }: UnreadableDesignProps) {
  const error: AppError = { ...toAppError(new AppFailure("file-unreadable")), response: reason };
  const handleDownload = () => {
    saveAsFile(text, fileName);
  };
  const action = (
    <Button onClick={handleDownload}>
      <Download aria-hidden />
      Download the file
    </Button>
  );

  return (
    <DesignMessage title="Could not read the design" fault="node" error={error} action={action}>
      <p>
        This version of the app cannot read <b>{name}</b>.
      </p>
      <p>{error.nextStep}</p>
    </DesignMessage>
  );
}
