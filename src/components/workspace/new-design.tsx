"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { FilePlus, Plus } from "lucide-react";

import { fetchPublishTargets } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { BranchName } from "@/components/ui/branch-name";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FailureMessage } from "@/components/ui/failure-message";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { Input } from "@/components/ui/input";
import { DescriptionField } from "@/components/workspace/description-field";
import { FailureAction } from "@/components/workspace/failure-action";
import { showFailure } from "@/components/workspace/show-failure";
import { usePersistentStorage } from "@/components/workspace/use-persistent-storage";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { toDesignPathFromTitle } from "@/git-provider/design-path";
import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";
import { UNAVAILABLE_PLACE_TEXT } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";
import { toStoreTitle } from "@/workspace/local-store";
import { createDesignWithoutRemote } from "@/workspace/storage/design-without-remote";
import { createDesignInRepository } from "@/workspace/storage/new-design";
import { announceIfSignedOut } from "@/workspace/storage/unauthorized";

import { StoreIcon } from "./store-icon";

import type { ConnectionPlace, PublishTarget, PublishTargets } from "@/app/designs/actions";
import type { GitProvider } from "@/git-provider/identity";
import type { Repository } from "@/git-provider/repository";
import type { AppError } from "@/shared/errors/app-error";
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

interface RefusedConnectionNoticeProps {
  connection: ConnectionPlace;
}

/** A Git provider this deployment can connect, and whether this account has. */
interface GitProviderOffer {
  gitProvider: GitProvider;
  isConnected: boolean;
  /** Where to get a repository this account can write to, once it is connected. */
  repositoryChoiceUrl?: string | undefined;
}

interface NewDesignProps {
  store: LocalStore;
  author: { name: string; email: string };
  gitProviders: readonly GitProviderOffer[];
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
  detail: ReactNode;
}

interface UnavailablePlaceProps {
  gitProvider: GitProvider;
  detail?: string;
  action?: { label: string; accessibleName: string; href: string } | undefined;
}

type RepositoryRow =
  | { kind: "target"; target: PublishTarget; value: string }
  | { kind: "unconnected"; gitProvider: GitProvider }
  | { kind: "nothing-to-write"; gitProvider: GitProvider; action: UnavailablePlaceProps["action"] };

/** GitHub grants repositories through its app; GitLab grants what a project role allows. */
const NOTHING_TO_WRITE: Record<GitProvider, { detail: string; action: string }> = {
  github: { detail: "No repository to write to yet", action: "Add repositories" },
  gitlab: { detail: "No project to write to yet", action: "Create a project" },
};

/**
 * The one destination that needs no provider.
 *
 * The empty string, so it is what a fresh `useState` already holds — a sentinel
 * that has to be assigned would be a second thing to keep in step with the
 * default.
 */
const THIS_BROWSER = "";

const CREATE_FAILED = "Could not create the design";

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
  gitProviders,
  storage,
  fetchTargets = fetchPublishTargets,
}: NewDesignProps) {
  const { workspaceId } = store;
  const storeTitle = toStoreTitle(store);
  const router = useRouter();
  const persistentStorage = usePersistentStorage(storage);

  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [destination, setDestination] = useState<string>(THIS_BROWSER);
  const [targets, setTargets] = useState<PublishTargets | undefined>(undefined);
  /** Why the repositories are not in the list. */
  const [listingError, setListingError] = useState<AppError>();
  const [isCreating, setIsCreating] = useState(false);
  const [failure, setFailure] = useState<{
    error: AppError;
    repository?: Repository | undefined;
  }>();
  /** A fault of the field, which stands under it and not above the buttons. */
  const isNameTaken = failure?.error.code === "name-taken";
  const isHereRef = useRef(true);
  const titleErrorId = useId();

  useEffect(() => {
    isHereRef.current = true;
    return () => {
      isHereRef.current = false;
    };
  }, []);

  /** Nothing is kept of a question that failed, so the next opening asks again. */
  const askForTargets = () => {
    setListingError(undefined);
    void fetchTargets()
      .then((answer) => {
        if (answer.success && answer.data.kind !== "unavailable") {
          setTargets(answer.data);
          return;
        }
        const error = answer.success
          ? toAppError(new AppFailure("repository-unavailable"))
          : answer.error;
        announceIfSignedOut(error);
        setListingError(error);
      })
      .catch((error: unknown) => {
        setListingError(readCaughtError(error));
      });
  };

  /** The window stays for as long as the design is being made. */
  const onOpenChange = (open: boolean) => {
    if (isCreating) return;
    setIsOpen(open);
    if (open) setFailure(undefined);
    if (open && targets === undefined) askForTargets();
  };

  const listed = targets?.kind === "listed" ? targets.targets : [];
  const chosen = listed.find((target) => toValue(target) === destination);
  const isNothingConnected = gitProviders.every((offer) => !offer.isConnected);
  const offeredGitProviders = new Set<string>(gitProviders.map((offer) => offer.gitProvider));
  const repositoryRows: RepositoryRow[] = [
    ...gitProviders.flatMap((offer): RepositoryRow[] => {
      if (!offer.isConnected) return [{ kind: "unconnected", gitProvider: offer.gitProvider }];

      const offerTargets = listed.filter((target) => target.gitProvider === offer.gitProvider);
      if (targets?.kind === "listed" && offerTargets.length === 0) {
        return [
          {
            kind: "nothing-to-write",
            gitProvider: offer.gitProvider,
            action: toRepositoryChoice(offer),
          },
        ];
      }
      return offerTargets.map((target) => ({ kind: "target", target, value: toValue(target) }));
    }),
    ...listed
      .filter((target) => !offeredGitProviders.has(target.gitProvider))
      .map((target): RepositoryRow => ({ kind: "target", target, value: toValue(target) })),
  ];
  const repositoryValues = repositoryRows.flatMap((row) =>
    row.kind === "target" ? [row.value] : [],
  );
  const browserDetail =
    persistentStorage !== "denied"
      ? "No repository behind it. Nothing else has a copy until you publish it."
      : listed.length > 0
        ? "This browser can clear designs that are kept only here. Choose a repository below, or publish it later."
        : "This browser can clear designs that are kept only here.";

  const create = () => {
    // Enter comes here too, and a second press must not start a second design.
    if (isCreating) return;
    setIsCreating(true);
    setFailure(undefined);

    const repository = chosen && {
      gitProvider: chosen.gitProvider,
      host: chosen.host,
      projectPath: chosen.projectPath,
    };
    const started = repository
      ? createDesignInRepository({
          workspaceId,
          origin: repository,
          branch: chosen.defaultBranch,
          designPath: toDesignPathFromTitle(title),
          title,
          description,
          author,
        }).then(({ design }) => sceneHref.repositoryDesign(chosen.host, chosen.projectPath, design))
      : createDesignWithoutRemote(workspaceId, {
          title,
          description,
          author,
          createId: () => crypto.randomUUID(),
        }).then(({ design }) => sceneHref.localDesign(store.addressSegment, design));

    void started
      .then((href) => {
        // A person who left the page meanwhile is not moved to the design.
        if (isHereRef.current) router.push(href);
      })
      .catch((error: unknown) => {
        const caught = readCaughtError(error, {
          gitProviderName: repository && GIT_PROVIDER_NAME[repository.gitProvider],
        });
        setFailure({ error: caught, repository });
        setIsCreating(false);
        // A page that was left has no window to show it in.
        if (!isHereRef.current) {
          showFailure({ title: CREATE_FAILED, error: caught, repository });
        }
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

    const values = [THIS_BROWSER, ...repositoryValues];
    const destinationIndex = values.indexOf(destination);
    const next = values[(destinationIndex + step + values.length) % values.length];
    if (next === undefined) return;

    setDestination(next);
    event.currentTarget
      .querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [values.indexOf(next)]?.focus();
  };

  // Somebody with no connection has no repositories to miss.
  const shownListingError = isNothingConnected ? undefined : listingError;
  const askAgain = (
    <Button variant="outline" size="sm" onClick={askForTargets}>
      Try again
    </Button>
  );

  const failureAction = failure && (
    <FailureAction error={failure.error} repository={failure.repository} />
  );

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <Plus aria-hidden data-icon="inline-start" />
        New design
      </DialogTrigger>

      <DialogContent className="flex flex-col gap-4" isCloseDisabled={isCreating}>
        <DialogHeader icon={<FilePlus aria-hidden />}>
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
              readOnly={isCreating}
              aria-disabled={isCreating}
              className="aria-disabled:opacity-50"
              aria-invalid={isNameTaken}
              aria-describedby={isNameTaken ? titleErrorId : undefined}
              onKeyDown={onKeyDown}
            />
          </label>
          {failure && isNameTaken && (
            <p id={titleErrorId} role="alert" className="text-sm text-destructive">
              {failure.error.reason} {failure.error.nextStep}
            </p>
          )}

          <DescriptionField
            value={description}
            isReadOnly={isCreating}
            onValueChange={setDescription}
          />

          <div
            role="radiogroup"
            aria-label="Where it goes"
            inert={isCreating}
            onKeyDown={onDestinationKeyDown}
            className="flex flex-col gap-4 inert:opacity-50"
          >
            <div className="flex flex-col gap-1.5 text-sm">
              <span>In this browser</span>
              <div className="overflow-hidden rounded-md border border-border">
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
              </div>
            </div>

            {repositoryRows.length > 0 && (
              <div className="flex flex-col gap-1.5 text-sm">
                <span>In a repository</span>
                {isNothingConnected && (
                  <p className="text-xs text-muted-foreground">
                    Connect one to keep designs outside this browser.
                  </p>
                )}
                <div className="flex max-h-64 flex-col divide-y divide-border overflow-y-auto rounded-md border border-border">
                  {repositoryRows.map((row) =>
                    row.kind === "unconnected" ? (
                      <UnavailablePlace
                        key={row.gitProvider}
                        gitProvider={row.gitProvider}
                        action={{
                          label: "Connect",
                          accessibleName: `Connect ${GIT_PROVIDER_NAME[row.gitProvider]}`,
                          href: sceneHref.connect(row.gitProvider),
                        }}
                      />
                    ) : row.kind === "nothing-to-write" ? (
                      <UnavailablePlace
                        key={row.gitProvider}
                        gitProvider={row.gitProvider}
                        detail={NOTHING_TO_WRITE[row.gitProvider].detail}
                        action={row.action}
                      />
                    ) : (
                      <DestinationOption
                        key={row.value}
                        isSelected={row.value === destination}
                        tabIndex={row.value === destination ? 0 : -1}
                        onSelect={() => {
                          setDestination(row.value);
                        }}
                        icon={
                          <GitProviderMark
                            gitProvider={row.target.gitProvider}
                            className="size-4"
                          />
                        }
                        title={`${row.target.host}/${row.target.projectPath}`}
                        // The path only once there is a name to derive it from. An
                        // empty title slugifies to the placeholder word twice over,
                        // which is a filename nothing will actually land under.
                        detail={
                          <>
                            Committed to <BranchName>{row.target.defaultBranch}</BranchName>
                            {title.trim() !== "" && ` as ${toDesignPathFromTitle(title)}`}, and
                            pushed.
                          </>
                        }
                      />
                    ),
                  )}
                </div>
              </div>
            )}
          </div>

          {targets?.kind === "unauthorized" &&
            targets.refused.map((connection) => (
              <RefusedConnectionNotice
                key={`${connection.gitProvider}:${connection.host}`}
                connection={connection}
              />
            ))}
        </div>

        {failure && !isNameTaken && (
          <FailureMessage title={CREATE_FAILED} error={failure.error} action={failureAction} />
        )}
        {shownListingError && (
          <FailureMessage
            title="Could not list your repositories"
            error={shownListingError}
            action={<FailureAction error={shownListingError} controls={{ retry: askAgain }} />}
          />
        )}

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} disabled={isCreating}>
            Cancel
          </DialogClose>
          <Button
            onClick={create}
            isPending={isCreating}
            pendingLabel="Creating…"
            focusableWhenDisabled
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RefusedConnectionNotice({ connection }: RefusedConnectionNoticeProps) {
  const name = GIT_PROVIDER_NAME[connection.gitProvider];
  const reconnectHref = sceneHref.connect(connection.gitProvider, connection.host);

  return (
    <p className="text-sm leading-snug text-muted-foreground">
      {name} refused this connection, so no repository is listed. Reconnect to use it again.{" "}
      <a href={reconnectHref} className="font-medium text-foreground underline underline-offset-4">
        Reconnect {name}
      </a>
    </p>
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
      className="flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors outline-none hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset aria-checked:bg-primary/30"
    >
      <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm">{title}</span>
        <span className="text-sm leading-snug text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}

const toRepositoryChoice = (offer: GitProviderOffer): UnavailablePlaceProps["action"] => {
  if (offer.repositoryChoiceUrl === undefined) return undefined;

  const label = NOTHING_TO_WRITE[offer.gitProvider].action;
  return {
    label,
    accessibleName: `${label} on ${GIT_PROVIDER_NAME[offer.gitProvider]}`,
    href: offer.repositoryChoiceUrl,
  };
};

/**
 * A place that cannot hold the design yet, and the one step that would let it.
 *
 * A plain `<a>`, because both steps leave the app: Connect is a Route Handler that redirects to
 * the provider, and the other is the provider's own page.
 */
function UnavailablePlace({ gitProvider, detail, action }: UnavailablePlaceProps) {
  const name = GIT_PROVIDER_NAME[gitProvider];
  const actionClassName = buttonVariants({
    variant: "outline",
    size: "sm",
    className: "text-foreground",
  });

  return (
    <div
      className={cn("flex items-center gap-3 bg-background px-3.5 py-2", UNAVAILABLE_PLACE_TEXT)}
    >
      <GitProviderMark gitProvider={gitProvider} className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col text-sm">
        {name}
        {detail !== undefined && <span className="text-xs text-pretty">{detail}</span>}
      </span>
      {action !== undefined && (
        <a href={action.href} aria-label={action.accessibleName} className={actionClassName}>
          {action.label}
        </a>
      )}
    </div>
  );
}
