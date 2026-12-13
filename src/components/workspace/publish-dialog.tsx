"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Upload } from "lucide-react";

import { fetchPublishTargets } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { cn } from "@/shared/utils/cn";
import { announceIfUnauthorized } from "@/workspace/storage/unauthorized";
import { publishTo } from "@/workspace/storage/workspace";

import type { PublishTarget, PublishTargets } from "@/app/designs/actions";
import type { ReactElement } from "react";

/**
 * Giving a design that lives here somewhere to go.
 *
 * **Publishing is a push, and this is where that claim is paid.** There is no
 * upload path of its own: the repository gets an origin, and then it is pushed.
 * A local design with eleven commits arrives as eleven commits, at the same
 * eleven shas it has here.
 *
 * **The places offered are the ones the installation already grants.** A GitHub
 * App is installed on repositories the user chose, with `contents: write`, on a
 * consent screen that said so — so there is no second permission step, and no
 * repository is created here. Phase 29 settled that KZKT never
 * creates one: it costs `administration: write`, which reads as "can create and
 * delete your repositories" on the prompt an App was chosen to avoid.
 */

interface PublishDialogProps {
  workspaceId: string;
  repositoryId: string;
  /** The design's identity, so the new route can open the same one. */
  design: string;
  /**
   * The control that opens it, when a caller has one that says it better.
   *
   * The status bar states `No remote` and publishing is what answers it, so the
   * mark and the fix are one item there rather than a fact beside a button
   * repeating it. Defaults to a labelled button for every other caller.
   * Phase 38.5
   */
  trigger?: ReactElement;
}

/** What the picker has, or has not yet, or could not get. */
type Targets =
  | { kind: "unopened" }
  | { kind: "loading" }
  | { kind: "loaded"; listing: PublishTargets }
  | { kind: "failed"; reason: string };

interface TargetListProps {
  targets: Targets;
  publishing: string | undefined;
  onPublish: (target: PublishTarget) => void;
}

export function PublishDialog({ workspaceId, repositoryId, design, trigger }: PublishDialogProps) {
  const router = useRouter();
  const [targets, setTargets] = useState<Targets>({ kind: "unopened" });
  const [publishing, setPublishing] = useState<string | undefined>(undefined);

  /** Asked for when the dialog opens, not before: it is a provider round trip. */
  const onOpenChange = (open: boolean) => {
    if (!open || targets.kind !== "unopened") return;

    setTargets({ kind: "loading" });
    void fetchPublishTargets().then((answer) => {
      if (!answer.success) announceIfUnauthorized(answer.statusCode);
      setTargets(
        answer.success
          ? { kind: "loaded", listing: answer.data }
          : { kind: "failed", reason: answer.message },
      );
    });
  };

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

  return (
    <Dialog onOpenChange={onOpenChange}>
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
            Every commit here is sent, in order, under the message it was written with. These are
            the repositories KZKT was installed on — nothing new is created.
          </DialogDescription>
        </DialogHeader>

        <TargetList targets={targets} publishing={publishing} onPublish={publish} />
      </DialogContent>
    </Dialog>
  );
}

function TargetList({ targets, publishing, onPublish }: TargetListProps) {
  if (targets.kind === "loading" || targets.kind === "unopened") {
    return (
      <p className="flex items-center gap-2 py-6 text-sm leading-relaxed text-muted-foreground">
        <Spinner aria-hidden className="size-4" />
        Asking your Git provider…
      </p>
    );
  }

  if (targets.kind === "failed") {
    return <p className="py-6 text-sm leading-relaxed text-destructive">{targets.reason}</p>;
  }

  /*
   * A refused credential is NOT an ungranted installation, and saying so is the
   * whole reason the answer has three arms. Telling somebody to choose
   * repositories while the connection itself is rejected sends them to fix
   * something that was never wrong — the conflation Phase 32
   * records being removed from `listRepositories`, and that this surface
   * reintroduced until it was used.
   */
  if (targets.listing.kind === "unauthorized") {
    return (
      <div className="flex flex-col items-start gap-3 py-6">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Your Git provider rejected this connection, so KZKT cannot see anywhere to publish to.
          Signing in again replaces it — granting repository access will not help while the
          connection itself is refused.
        </p>
        {/*
          Straight at the fix rather than at the page that offers it, and a
          plain anchor rather than a `Link` for the reason `repository-list.tsx`
          uses one: this is an auth flow and wants a real navigation.

          Nothing is lost by leaving. The design is committed to a repository in
          this browser, which is what makes a working copy a working copy.
        */}
        <a href="/sign-in" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          Sign in again
        </a>
      </div>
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
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        KZKT is not installed on any repository yet. Choosing which repositories it may write to
        happens on your Git provider.
      </p>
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
