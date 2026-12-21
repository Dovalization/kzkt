"use client";

import { type KeyboardEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Plus } from "lucide-react";

import { fetchPublishTargets } from "@/app/designs/actions";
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
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { usePersistentStorage } from "@/components/workspace/use-persistent-storage";
import { toDesignPathFromTitle } from "@/git-provider/design-path";
import { toStoreTitle } from "@/workspace/local-store";
import { createDesignWithoutRemote } from "@/workspace/storage/design-without-remote";
import { createDesignInRepository } from "@/workspace/storage/new-design";
import { announceIfUnauthorized } from "@/workspace/storage/unauthorized";

import { StoreIcon, StoreName } from "./store-icon";

import type { PublishTarget, PublishTargets } from "@/app/designs/actions";
import type { LocalStore } from "@/workspace/local-store";
import type { ReactNode } from "react";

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
 * pay for it. `fetchPublishTargets` is the call `PublishDialog` already makes,
 * for the reason that one gives: what you can WRITE to is not what you can read.
 */

interface NewDesignProps {
  store: LocalStore;
  author: { name: string; email: string };
  /** Injected in tests and stories. `usePersistentStorage` has the reasoning. */
  storage?: Pick<StorageManager, "persist" | "persisted">;
  /** Injected in stories, which have no server to list repositories. */
  fetchTargets?: typeof fetchPublishTargets;
}

interface DestinationOptionProps {
  isSelected: boolean;
  tabIndex: number;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  /** What choosing this one means, said on the option rather than under it. */
  detail: string;
}

/**
 * The one destination that needs no provider.
 *
 * The empty string, so it is what a fresh `useState` already holds — a sentinel
 * that has to be assigned would be a second thing to keep in step with the
 * default.
 */
const THIS_BROWSER = "";

/**
 * A repository, as one option's value.
 *
 * A space separates them because neither half can contain one: a host is a
 * hostname and a project path is path segments.
 */
const toValue = (target: PublishTarget): string => `${target.host} ${target.projectPath}`;

export function NewDesign({
  store,
  author,
  storage,
  fetchTargets = fetchPublishTargets,
}: NewDesignProps) {
  const { workspaceId } = store;
  const storeTitle = toStoreTitle(store);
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

    void fetchTargets().then((answer) => {
      if (!answer.success) announceIfUnauthorized(answer.statusCode);
      setTargets(answer.success ? answer.data : { kind: "unavailable" });
    });
  };

  const listed = targets?.kind === "listed" ? targets.targets : [];
  const chosen = listed.find((target) => toValue(target) === destination);
  // With no connection the listing fails, so "unavailable" is the usual answer for nothing listed.
  const shouldOfferConnection =
    targets !== undefined && targets.kind !== "unauthorized" && listed.length === 0;
  const browserDetail =
    persistentStorage !== "denied"
      ? "No repository behind it. Nothing else has a copy until you publish it."
      : listed.length > 0
        ? "This browser can clear designs that are kept only here. Choose a repository below, or publish it later."
        : "This browser can clear designs that are kept only here.";

  const create = () => {
    setIsCreating(true);

    const started = chosen
      ? createDesignInRepository({
          workspaceId,
          origin: {
            gitProvider: chosen.gitProvider,
            host: chosen.host,
            projectPath: chosen.projectPath,
          },
          branch: chosen.defaultBranch,
          designPath: toDesignPathFromTitle(title),
          title,
          author,
        }).then(({ design }) => sceneHref.repositoryDesign(chosen.host, chosen.projectPath, design))
      : createDesignWithoutRemote(workspaceId, {
          title,
          author,
          createId: () => crypto.randomUUID(),
        }).then(({ design }) => sceneHref.localDesign(store.addressSegment, design));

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

  /**
   * Arrow keys move within the group, the way a radio group is meant to.
   *
   * The same roving shape `import-form.tsx` uses: Tab reaches the group once,
   * landing on the chosen option, and the arrows choose. A list of destinations
   * that cost a Tab each would be several stops on the way past a question with
   * one answer.
   */
  const onDestinationKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : undefined;
    if (step === undefined) return;

    event.preventDefault();

    const values = [THIS_BROWSER, ...listed.map(toValue)];
    const destinationIndex = values.indexOf(destination);
    const next = values[(destinationIndex + step + values.length) % values.length];
    if (next === undefined) return;

    setDestination(next);
    event.currentTarget
      .querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [values.indexOf(next)]?.focus();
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
          <label className="flex flex-col gap-1.5 text-sm">
            Title
            <Input
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
              autoFocus
              onKeyDown={onKeyDown}
            />
          </label>

          {listed.length === 0 ? (
            <div className="flex flex-col gap-1 text-sm">
              <p className="flex items-center gap-2">
                <span className="text-muted-foreground">Kept in</span>
                <StoreName store={store} iconClassName="size-4" />
              </p>
              <p className="leading-snug text-muted-foreground">{browserDetail}</p>
            </div>
          ) : (
            // A row per destination, each with its consequence under it, so the trade is visible
            // while choosing. Rows rather than pills, because the list is as long as somebody's
            // repositories.
            <div
              role="radiogroup"
              aria-label="Where it goes"
              onKeyDown={onDestinationKeyDown}
              className="flex max-h-64 flex-col gap-1 overflow-y-auto"
            >
              <DestinationOption
                isSelected={chosen === undefined}
                tabIndex={chosen === undefined ? 0 : -1}
                onSelect={() => {
                  setDestination(THIS_BROWSER);
                }}
                icon={<StoreIcon store={store} className="size-4" />}
                title={storeTitle}
                detail={browserDetail}
              />

              {listed.map((target) => (
                <DestinationOption
                  key={toValue(target)}
                  isSelected={chosen !== undefined && toValue(chosen) === toValue(target)}
                  tabIndex={chosen !== undefined && toValue(chosen) === toValue(target) ? 0 : -1}
                  onSelect={() => {
                    setDestination(toValue(target));
                  }}
                  icon={<GitProviderMark gitProvider={target.gitProvider} className="size-4" />}
                  title={`${target.host}/${target.projectPath}`}
                  // The path only once there is a name to derive it from. An
                  // empty title slugifies to the placeholder word twice over,
                  // which is a filename nothing will actually land under.
                  detail={
                    title.trim() === ""
                      ? `Committed to ${target.defaultBranch}, and pushed.`
                      : `Committed to ${target.defaultBranch} as ${toDesignPathFromTitle(title)}, and pushed.`
                  }
                />
              ))}
            </div>
          )}

          {shouldOfferConnection && (
            <p className="text-sm leading-snug text-muted-foreground">
              No repository is listed.{" "}
              <Link href={sceneHref.connections()} className="text-foreground underline">
                Connect one
              </Link>{" "}
              to keep the design outside this browser.
            </p>
          )}

          {targets?.kind === "unauthorized" && (
            <p className="text-sm leading-snug text-muted-foreground">
              No repository could be listed — the connection was refused. Signing in again is what
              fixes that.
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

/**
 * One place a design could go.
 *
 * A row rather than a pill, and the same anatomy the page's lists use — a mark,
 * a name, a line under it — so a repository reads the same here as it does
 * where it is listed.
 */
function DestinationOption({
  isSelected,
  tabIndex,
  onSelect,
  icon,
  title,
  detail,
}: DestinationOptionProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      tabIndex={tabIndex}
      onClick={onSelect}
      className="focus-ring flex items-start gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-accent/30"
    >
      <span
        aria-hidden
        className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-muted-foreground"
      >
        {isSelected && <span className="size-2 rounded-full bg-foreground" />}
      </span>
      <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm">{title}</span>
        <span className="text-sm leading-snug text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}
