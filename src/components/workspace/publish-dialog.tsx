"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { CloudUpload, Upload } from "lucide-react";

import { fetchPublishTargets } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { COMMIT_ACTION, openGitPanel } from "@/components/canvas/git-panel-request";
import { ConnectionLink, useReturnAddress } from "@/components/git-provider/connection-link";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogNote,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FailureMessage } from "@/components/ui/failure-message";
import { FieldLabel } from "@/components/ui/field-label";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { FailureAction } from "@/components/workspace/failure-action";
import { findListingError, toPublishObstacle } from "@/components/workspace/publish-obstacle";
import { writePublishReturn } from "@/components/workspace/publish-return";
import { showFailure } from "@/components/workspace/show-failure";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { cn } from "@/shared/utils/cn";
import { announceIfSignedOut } from "@/workspace/storage/unauthorized";
import { publishTo } from "@/workspace/storage/workspace";

import type { PublishTarget } from "@/app/designs/actions";
import type { PublishStep, Targets } from "@/components/workspace/publish-obstacle";
import type { Repository } from "@/git-provider/repository";
import type { AppError } from "@/shared/errors/app-error";
import type { ReactElement } from "react";

const PUBLISH_FAILED = "Could not publish the design";

const LISTED_DESCRIPTION =
  "Every commit here is sent, in order, under the message it was written with. These are the repositories KZKT was installed on — nothing new is created.";

interface PublishDialogProps {
  workspaceId: string;
  repositoryId: string;
  /** The design's identity, so the new route can open the same one. */
  design: string;
  trigger?: ReactElement;
  /** Opens at once, for a person who comes back from a step that this dialog sent them to. */
  isInitiallyOpen?: boolean | undefined;
  /** What asks for the repositories. A story hands its own, because it has no server. */
  fetchTargets?: typeof fetchPublishTargets;
}

interface TargetListProps {
  labelId: string;
  targets: readonly PublishTarget[];
  publishing: string | undefined;
  onPublish: (target: PublishTarget) => void;
}

interface PublishStepsProps {
  steps: readonly PublishStep[];
  /** A link here leaves the app, and the person comes back to this dialog. */
  onLeave: () => void;
}

const readTargets = async (fetchTargets: typeof fetchPublishTargets): Promise<Targets> => {
  try {
    const answer = await fetchTargets();
    if (answer.success) return { kind: "loaded", listing: answer.data };
    announceIfSignedOut(answer.error);
    return answer.error.code === "signed-out"
      ? { kind: "signed-out" }
      : { kind: "failed", error: answer.error };
  } catch (error) {
    return { kind: "failed", error: readCaughtError(error) };
  }
};

export function PublishDialog({
  workspaceId,
  repositoryId,
  design,
  trigger,
  isInitiallyOpen = false,
  fetchTargets = fetchPublishTargets,
}: PublishDialogProps) {
  const router = useRouter();
  const [targets, setTargets] = useState<Targets>({
    kind: isInitiallyOpen ? "loading" : "unopened",
  });
  const [publishing, setPublishing] = useState<string | undefined>(undefined);
  const repositoryLabelId = useId();
  const [failure, setFailure] = useState<{ error: AppError; repository: Repository }>();

  const [isOpen, setIsOpen] = useState(isInitiallyOpen);
  const isOpenRef = useRef(isInitiallyOpen);
  const returnTo = useReturnAddress();

  const askAgain = () => {
    setTargets({ kind: "loading" });
    void readTargets(fetchTargets).then(setTargets);
  };

  /** Asked for when the dialog opens, not before: it is a provider round trip. */
  const onOpenChange = (open: boolean) => {
    setIsOpen(open);
    isOpenRef.current = open;
    if (open) setFailure(undefined);
    if (open && targets.kind === "unopened") askAgain();
  };

  // Once, on the mount that opens the dialog. No event opens it, so no handler asks.
  useEffect(() => {
    if (isInitiallyOpen) void readTargets(fetchTargets).then(setTargets);
  }, [isInitiallyOpen, fetchTargets]);

  const publish = (target: PublishTarget) => {
    setPublishing(target.projectPath);
    setFailure(undefined);
    void run(target).finally(() => {
      setPublishing(undefined);
    });
  };

  const run = async (target: PublishTarget) => {
    const origin = {
      gitProvider: target.gitProvider,
      host: target.host,
      projectPath: target.projectPath,
    };

    try {
      const { branch, keptBranches } = await publishTo(
        workspaceId,
        repositoryId,
        origin,
        target.defaultBranch,
      );
      if (keptBranches.length > 0) {
        toast.add({
          type: "success",
          title: `Published ${branch}`,
          description: `The copy in this browser stays, because it has commits on ${keptBranches.join(", ")} that were not sent.`,
        });
      }
    } catch (error) {
      /*
       * One exchange, so there is no partial state to describe. The replay this
       * replaced could land four commits of eleven and leave the rest here,
       * which needed a second toast, a rule about when discarding was safe, and
       * a `discarded` flag on the answer. A packfile lands or it does not.
       *
       * The likeliest failure is a repository that already has commits on this
       * branch, which git refuses as a non-fast-forward and says so.
       */
      const caught = readCaughtError(error, {
        gitProviderName: GIT_PROVIDER_NAME[origin.gitProvider],
      });
      setFailure({ error: caught, repository: origin });
      // A dialog that was closed in the meantime cannot show it.
      if (!isOpenRef.current) {
        showFailure({
          title: PUBLISH_FAILED,
          error: caught,
          repository: origin,
          steps: { commit: COMMIT_ACTION },
        });
      }
      return;
    }

    // The design is an ordinary design in an ordinary repository now, and its
    // working copy is built the way every other one is — cloned, when opened.
    router.push(sceneHref.repositoryDesign(target.host, target.projectPath, design));
  };

  const isWaiting = targets.kind === "loading" || targets.kind === "unopened";
  const obstacle = toPublishObstacle(targets);
  const listingError = findListingError(targets);
  const isAnswered = !isWaiting && !listingError;
  const listed =
    targets.kind === "loaded" && targets.listing.kind === "listed" ? targets.listing.targets : [];
  const onLeave = () => {
    writePublishReturn(returnTo);
  };
  // The commit form is in the panel that this window stands over.
  const handleCommit = () => {
    onOpenChange(false);
    openGitPanel();
  };
  const commitControl = (
    <Button variant="outline" size="sm" onClick={handleCommit}>
      Commit
    </Button>
  );

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      {trigger ? (
        <DialogTrigger render={trigger} />
      ) : (
        <DialogTrigger render={<Button size="sm" variant="outline" />}>
          <Upload aria-hidden data-icon="inline-start" />
          Publish to a repository
        </DialogTrigger>
      )}

      <DialogContent className="flex max-h-[70vh] flex-col gap-4 sm:max-w-md">
        <DialogHeader icon={<CloudUpload aria-hidden />}>
          <DialogTitle>Publish this design</DialogTitle>
        </DialogHeader>
        {isWaiting && (
          // As tall as the shortest answer with a button, so that the answer does not move the dialog.
          <DialogDescription className="flex min-h-19 items-start gap-2">
            <Spinner aria-hidden className="mt-0.5 size-4" />
            Asking your Git provider…
          </DialogDescription>
        )}
        {listingError && (
          <FailureMessage
            title="Could not list your repositories"
            error={listingError}
            action={
              <Button variant="outline" size="sm" onClick={askAgain}>
                Try again
              </Button>
            }
          />
        )}
        {isAnswered && obstacle && <DialogDescription>{obstacle.sentence}</DialogDescription>}

        {obstacle && obstacle.steps.length > 0 && (
          <PublishSteps steps={obstacle.steps} onLeave={onLeave} />
        )}
        {failure && (
          <FailureMessage
            title={PUBLISH_FAILED}
            error={failure.error}
            action={
              <FailureAction {...failure} controls={{ commit: commitControl }} onLeave={onLeave} />
            }
          />
        )}
        {listed.length > 0 && (
          <div className="flex min-h-0 flex-col gap-1.5">
            <FieldLabel id={repositoryLabelId}>Repository</FieldLabel>
            <TargetList
              labelId={repositoryLabelId}
              targets={listed}
              publishing={publishing}
              onPublish={publish}
            />
          </div>
        )}
        {isAnswered && !obstacle && (
          <DialogNote>
            <DialogDescription className="text-xs text-muted-foreground">
              {LISTED_DESCRIPTION}
            </DialogDescription>
          </DialogNote>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The links that clear an obstacle. The first one is the one to take, so it is the primary one. */
function PublishSteps({ steps, onLeave }: PublishStepsProps) {
  const returnTo = useReturnAddress();
  const signInHref = sceneHref.signIn(returnTo);

  return (
    <div className="flex flex-wrap gap-2">
      {steps.map((step, index) => {
        const className = cn(
          buttonVariants({ variant: index === 0 ? "default" : "outline", size: "sm" }),
        );
        return step.kind === "sign-in" ? (
          <a key={step.kind} href={signInHref} className={className} onClick={onLeave}>
            {step.label}
          </a>
        ) : (
          <ConnectionLink
            key={`${step.kind}:${step.host}`}
            action={step}
            className={className}
            onClick={onLeave}
          >
            {step.label}
          </ConnectionLink>
        );
      })}
    </div>
  );
}

function TargetList({ labelId, targets, publishing, onPublish }: TargetListProps) {
  return (
    <ul
      aria-labelledby={labelId}
      className="flex flex-col divide-y divide-border overflow-y-auto rounded-md border border-border"
    >
      {targets.map((target) => (
        <li
          key={`${target.host}/${target.projectPath}`}
          className="flex items-center justify-between gap-4 px-3 py-2"
        >
          <span className="flex flex-col">
            <span className="font-mono text-sm">{target.projectPath}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {target.host} · {target.defaultBranch}
              {target.isPrivate ? " · private" : ""}
            </span>
          </span>
          <Button
            size="sm"
            variant="outline"
            isPending={publishing === target.projectPath}
            pendingLabel="Publishing…"
            onClick={() => {
              onPublish(target);
            }}
          >
            Publish
          </Button>
        </li>
      ))}
    </ul>
  );
}
