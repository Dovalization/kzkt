"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { Upload } from "lucide-react";

import { fetchPublishTargets } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { useReturnAddress } from "@/components/git-provider/connection-link";
import { ConnectionStep, STEP_LINK_CLASS } from "@/components/git-provider/connection-step";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { writePublishReturn } from "@/components/workspace/publish-return";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { announceIfUnauthorized } from "@/workspace/storage/unauthorized";
import { publishTo } from "@/workspace/storage/workspace";

import type { ConnectionPlace, PublishTarget, PublishTargets } from "@/app/designs/actions";
import type { ReactElement } from "react";

interface PublishDialogProps {
  workspaceId: string;
  repositoryId: string;
  /** The design's identity, so the new route can open the same one. */
  design: string;
  trigger?: ReactElement;
  /** Opens at once, for a person who comes back from a step that this dialog sent them to. */
  isInitiallyOpen?: boolean | undefined;
}

/** What the picker has, or has not yet, or could not get. */
type Targets =
  | { kind: "unopened" }
  | { kind: "loading" }
  | { kind: "loaded"; listing: PublishTargets }
  /** Nobody is signed in, so there is no connection to ask. */
  | { kind: "signed-out" }
  | { kind: "failed"; reason: string };

interface TargetListProps {
  targets: Targets;
  publishing: string | undefined;
  onPublish: (target: PublishTarget) => void;
  /** A link here leaves the app, and the person comes back to this dialog. */
  onLeave: () => void;
}

export function PublishDialog({
  workspaceId,
  repositoryId,
  design,
  trigger,
  isInitiallyOpen = false,
}: PublishDialogProps) {
  const router = useRouter();
  const [targets, setTargets] = useState<Targets>({
    kind: isInitiallyOpen ? "loading" : "unopened",
  });
  const [publishing, setPublishing] = useState<string | undefined>(undefined);

  const [isOpen, setIsOpen] = useState(isInitiallyOpen);
  const returnTo = useReturnAddress();

  const loadTargets = () => {
    void fetchPublishTargets().then((answer) => {
      if (!answer.success) announceIfUnauthorized(answer.statusCode);
      if (answer.success) setTargets({ kind: "loaded", listing: answer.data });
      else if (answer.statusCode === 401) setTargets({ kind: "signed-out" });
      else setTargets({ kind: "failed", reason: answer.message });
    });
  };

  /** Asked for when the dialog opens, not before: it is a provider round trip. */
  const onOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open || targets.kind !== "unopened") return;

    setTargets({ kind: "loading" });
    loadTargets();
  };

  // Once, on the mount that opens the dialog. No event opens it, so no handler asks.
  useEffect(() => {
    if (isInitiallyOpen) loadTargets();
  }, [isInitiallyOpen]);

  const publish = (target: PublishTarget) => {
    setPublishing(target.projectPath);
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
      await publishTo(workspaceId, repositoryId, origin, target.defaultBranch);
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
      toast.add({
        title: "That could not be published",
        description: error instanceof Error ? error.message : undefined,
        type: "error",
      });
      return;
    }

    // The design is an ordinary design in an ordinary repository now, and its
    // working copy is built the way every other one is — cloned, when opened.
    router.push(sceneHref.repositoryDesign(target.host, target.projectPath, design));
  };

  const hasTargets =
    targets.kind === "loaded" &&
    targets.listing.kind === "listed" &&
    targets.listing.targets.length > 0;
  const onLeave = () => {
    writePublishReturn(returnTo);
  };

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

      <DialogContent className="flex max-h-[70vh] flex-col gap-4">
        <DialogHeader>
          <DialogTitle>Publish this design</DialogTitle>
          <DialogDescription>
            Every commit here is sent, in order, under the message it was written with.
            {hasTargets &&
              " These are the repositories KZKT was installed on — nothing new is created."}
          </DialogDescription>
        </DialogHeader>

        <TargetList
          targets={targets}
          publishing={publishing}
          onPublish={publish}
          onLeave={onLeave}
        />
      </DialogContent>
    </Dialog>
  );
}

/** One provider's name, or your Git provider where there is none to name or more than one. */
const toProviderNames = (places: readonly ConnectionPlace[]): string => {
  const names = [...new Set(places.map(({ gitProvider }) => GIT_PROVIDER_NAME[gitProvider]))];
  return names.length === 1 && names[0] !== undefined ? names[0] : "your Git provider";
};

function TargetList({ targets, publishing, onPublish, onLeave }: TargetListProps) {
  const returnTo = useReturnAddress();

  if (targets.kind === "loading" || targets.kind === "unopened") {
    return (
      <p className="flex items-center gap-2 py-6 text-sm leading-relaxed text-muted-foreground">
        <Spinner aria-hidden className="size-4" />
        Asking your Git provider…
      </p>
    );
  }

  if (targets.kind === "signed-out") {
    const signInHref = sceneHref.signIn(returnTo);
    return (
      <div className="flex flex-col items-start gap-3 py-6">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Sign in to publish this design. It stays in this browser.
        </p>
        <a href={signInHref} className={STEP_LINK_CLASS} onClick={onLeave}>
          Sign in
        </a>
      </div>
    );
  }

  if (targets.kind === "failed") {
    return <p className="py-6 text-sm leading-relaxed text-destructive">{targets.reason}</p>;
  }

  if (targets.listing.kind === "unconnected") {
    if (targets.listing.connectable.length === 0) {
      return (
        <p className="py-6 text-sm leading-relaxed text-muted-foreground">
          This deployment has no Git provider. Designs stay in this browser.
        </p>
      );
    }
    const connectSteps = targets.listing.connectable.map((place) => ({
      ...place,
      kind: "connect" as const,
      label: `Connect ${GIT_PROVIDER_NAME[place.gitProvider]}`,
    }));
    return (
      <ConnectionStep steps={connectSteps} onLeave={onLeave}>
        Connect a Git provider to publish this design. It stays in this browser until then.
      </ConnectionStep>
    );
  }

  if (targets.listing.kind === "unauthorized") {
    const reconnectSteps = targets.listing.refused.map((place) => ({
      ...place,
      kind: "connect" as const,
      label: `Reconnect ${GIT_PROVIDER_NAME[place.gitProvider]}`,
    }));
    return (
      <ConnectionStep steps={reconnectSteps} onLeave={onLeave}>
        {toProviderNames(targets.listing.refused)} refused this connection, so KZKT cannot list your
        repositories. Reconnect to use it again. Your design stays in this browser.
      </ConnectionStep>
    );
  }

  if (targets.listing.kind === "unavailable") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        Your Git provider could not answer just now. Nothing has been sent.
      </p>
    );
  }

  if (targets.listing.targets.length === 0) {
    const { choosable } = targets.listing;
    const choiceSteps = choosable.map((place) => ({
      ...place,
      kind: "choose-repositories" as const,
      label: "Choose repositories",
    }));
    return (
      <ConnectionStep steps={choiceSteps} onLeave={onLeave}>
        KZKT has no repository to write to yet. Choose which ones it may use on{" "}
        {toProviderNames(choosable)}.
      </ConnectionStep>
    );
  }

  return (
    <ul className="flex flex-col overflow-y-auto">
      {targets.listing.targets.map((target) => (
        <li
          key={`${target.host}/${target.projectPath}`}
          className="flex items-center justify-between gap-4 border-b border-border py-2 last:border-b-0"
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
