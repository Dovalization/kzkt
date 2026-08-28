"use client";

import { type KeyboardEvent, useState } from "react";
import { useRouter } from "next/navigation";

import { Plus, TriangleAlert } from "lucide-react";

import { listPublishTargets } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { usePersistentStorage } from "@/components/workspace/use-persistent-storage";
import { designPathForTitle } from "@/git-provider/design-path";
import { TEXT_TONE } from "@/shared/lib/colours";
import { createDesignInRepository } from "@/workspace/storage/new-design";
import { createScratchDesign } from "@/workspace/storage/scratch";

import type { PublishTarget, PublishTargets } from "@/app/designs/actions";

/**
 * One way to start a design, wherever it is going.
 *
 * **Two buttons became one question.** Making a design in a repository lived on
 * the repository's page and making one in this browser lived on the designs
 * page, so which you could reach depended on where you had already navigated —
 * and the choice between them was expressed as "which page are you on" rather
 * than as a thing to decide. It is a field now, beside the name.
 *
 * **The destinations load when the dialog opens**, not with the page. It is a
 * provider call per connection, and somebody who never presses this should not
 * pay for it. `listPublishTargets` is the call `PublishDialog` already makes,
 * for the reason that one gives: what you can WRITE to is not what you can read.
 */

interface NewDesignProps {
  workspaceId: string;
  /**
   * Who the first commit says wrote it.
   *
   * The same value a remote-backed design carries, and for the same reason:
   * Phase 29 settled that a commit says the USER wrote it, and a local commit
   * has no token to act under — so the identity travels as a value read from
   * the session on the server.
   */
  author: { name: string; email: string };
  /** Injected in tests and stories. `usePersistentStorage` has the reasoning. */
  storage?: Pick<StorageManager, "persist" | "persisted">;
}

/**
 * The one destination that needs no provider.
 *
 * The empty string, so it is the value a fresh `select` already holds — a
 * sentinel that has to be assigned would be a second thing to keep in step with
 * the default.
 */
const THIS_BROWSER = "";

/**
 * A repository, as one option's value.
 *
 * A space separates them because neither half can contain one: a host is a
 * hostname and a project path is path segments.
 */
const toValue = (target: PublishTarget): string => `${target.host} ${target.projectPath}`;

export function NewDesign({ workspaceId, author, storage }: NewDesignProps) {
  const router = useRouter();
  const persistentStorage = usePersistentStorage(storage);

  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [destination, setDestination] = useState<string>(THIS_BROWSER);
  const [targets, setTargets] = useState<PublishTargets | undefined>(undefined);
  const [isCreating, setIsCreating] = useState(false);

  const onOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open || targets !== undefined) return;

    void listPublishTargets().then((answer) => {
      setTargets(answer.success ? answer.data : { kind: "unavailable" });
    });
  };

  const listed = targets?.kind === "listed" ? targets.targets : [];
  const chosen = listed.find((target) => toValue(target) === destination);

  const create = () => {
    setIsCreating(true);

    const started = chosen
      ? createDesignInRepository(
          workspaceId,
          { gitProvider: chosen.gitProvider, host: chosen.host, projectPath: chosen.projectPath },
          chosen.defaultBranch,
          designPathForTitle(title),
          title,
          author,
        ).then(({ design }) => sceneHref.repositoryDesign(chosen.host, chosen.projectPath, design))
      : createScratchDesign(workspaceId, { title, author, id: () => crypto.randomUUID() }).then(
          ({ repositoryId, design }) => sceneHref.localDesign(repositoryId, design),
        );

    void started
      .then((href) => {
        router.push(href);
      })
      .catch((error: unknown) => {
        toast.add({
          title: "That design could not be created",
          description: error instanceof Error ? error.message : undefined,
          type: "error",
        });
        setIsCreating(false);
      });
  };

  /** Enter names it, the way it does in every other single-field control here. */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") create();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <Plus aria-hidden data-icon="inline-start" />
        New design
      </DialogTrigger>

      <DialogContent className="flex flex-col gap-4">
        <DialogHeader>
          <DialogTitle>New design</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            aria-label="Design name"
            placeholder="Checkout write path"
            autoFocus
            onKeyDown={onKeyDown}
          />

          <label className="flex items-center gap-2">
            <span className="shrink-0 text-sm text-muted-foreground">In</span>
            <select
              value={destination}
              onChange={(event) => {
                setDestination(event.target.value);
              }}
              className="focus-ring h-9 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-3 text-base md:text-sm"
            >
              <option value={THIS_BROWSER}>This browser</option>
              {listed.map((target) => (
                <option key={toValue(target)} value={toValue(target)}>
                  {target.host}/{target.projectPath}
                </option>
              ))}
            </select>
          </label>

          {/*
            What lands where, once the destination is known. A repository gets a
            path and a branch, both of which turn up in somebody else's diff;
            this browser gets neither, and gets a warning instead.
          */}
          {chosen ? (
            <p className="text-sm leading-snug text-muted-foreground">
              Committed to <span className="font-mono">{chosen.defaultBranch}</span> as{" "}
              <span className="font-mono">{designPathForTitle(title)}</span>, and pushed.
            </p>
          ) : (
            <p className="text-sm leading-snug text-muted-foreground">
              Kept in this browser, with no repository behind it. Nothing else has a copy until you
              publish it — and clearing this browser&rsquo;s storage takes it with it.
            </p>
          )}

          {targets?.kind === "unauthorized" && (
            <p className="text-sm leading-snug text-muted-foreground">
              No repository could be listed — the connection was refused. Signing in again is what
              fixes that.
            </p>
          )}

          {/*
            Only on a denial, and only for the destination it is true of.
            `undefined` is the answer still in flight and `granted` is the
            browser having agreed not to evict under space pressure — neither is
            something to warn about. What the grant does NOT cover is said where
            it is true rather than here: Safari deletes script-writable storage
            after seven days of disuse whatever the permission says.
          */}
          {!chosen && persistentStorage === "denied" && (
            <p
              className={`flex items-start gap-2 text-sm leading-snug ${TEXT_TONE["status-saturated"]}`}
            >
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                This browser will not promise to keep it. It refused the storage permission, so it
                may clear this design when it needs the space. Choose a repository to have a copy
                anywhere else.
              </span>
            </p>
          )}
        </div>

        <DialogFooter>
          <Button onClick={create} isPending={isCreating} pendingLabel="Creating…">
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
