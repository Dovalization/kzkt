"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Upload } from "lucide-react";

import { listPublishTargets } from "@/app/designs/actions";
import { pushCommits } from "@/app/designs/repository-actions";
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
import { describeCommitFailure } from "@/git-provider/port";
import { cn } from "@/shared/utils/cn";
import { readPublication, recordPublication } from "@/workspace/storage/publish";

import type { PublishTarget, PublishTargets } from "@/app/designs/actions";
import type { ReactElement } from "react";

/**
 * Giving a design that lives here somewhere to go.
 *
 * **Publishing is a push, and this is where that claim is paid.** There is no
 * upload path of its own: the repository gets an origin and then every commit in
 * it replays through the provider port under the message it was written with. A
 * local design with eleven commits arrives as eleven commits.
 *
 * **The places offered are the ones the installation already grants.** A GitHub
 * App is installed on repositories the user chose, with `contents: write`, on a
 * consent screen that said so — so there is no second permission step, and no
 * repository is created here. `docs/MILESTONE-29.md` settled that KZKT never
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
   * `docs/MILESTONE-38.5.md`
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
    void listPublishTargets().then((answer) => {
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
    const publication = await readPublication(
      workspaceId,
      repositoryId,
      origin,
      target.defaultBranch,
    );
    if (!publication) {
      toast.add({ title: "There is nothing here to publish", type: "error" });
      return;
    }

    const answer = await pushCommits(
      { ...origin, branch: publication.branch },
      publication.commits.map((each) => ({
        localOid: each.oid,
        message: each.message,
        files: each.files,
        deletions: each.deletions,
      })),
      // No parent: nothing of this line has ever been on the remote, so the
      // first commit is git's own initial one.
      undefined,
    );

    if (!answer.success) {
      toast.add({
        title: "That could not be published",
        description: answer.message,
        type: "error",
      });
      return;
    }

    const landed = answer.data.landed.at(-1);
    if (!landed) {
      toast.add({
        title: "Nothing was published",
        description:
          answer.data.kind === "refused"
            ? (describeCommitFailure(answer.data.reason) ??
              "The provider refused the first commit.")
            : undefined,
        type: "error",
      });
      return;
    }

    const isComplete =
      answer.data.kind === "pushed" && answer.data.landed.length === publication.commits.length;

    const published = await recordPublication(
      workspaceId,
      repositoryId,
      publication,
      landed,
      isComplete,
    );

    if (!published.discarded) {
      /*
       * Some of it arrived and some did not, so the local copy stays: it holds
       * the commits that are here and nowhere else, and it now has a remote to
       * send them to. An ordinary push finishes the job.
       */
      toast.add({
        title: `Partly published to ${target.projectPath}`,
        description: "The rest is still here. Push again to send it.",
        type: "error",
      });
      return;
    }

    // The design is an ordinary design in an ordinary repository now, and its
    // working copy is built the way every other one is — from the remote.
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
   * something that was never wrong — the conflation `docs/MILESTONE-32.md`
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
