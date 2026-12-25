"use client";

import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";

import { FilePlus, Plus } from "lucide-react";

import { fetchPublishTargets } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { readTakenNames } from "@/components/designs/taken-names";
import { BranchName } from "@/components/ui/branch-name";
import { Button } from "@/components/ui/button";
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
import { FieldLabel } from "@/components/ui/field-label";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { Input } from "@/components/ui/input";
import { DiceButton } from "@/components/workspace/dice-button";
import { FailureAction } from "@/components/workspace/failure-action";
import { MINE_DESCRIPTION, SHARED_DESCRIPTION } from "@/components/workspace/place-descriptions";
import { showFailure } from "@/components/workspace/show-failure";
import { usePersistentStorage } from "@/components/workspace/use-persistent-storage";
import { drawDesignName, titleFromName } from "@/design/design-name";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { toDesignPathFromTitle, toFileName } from "@/git-provider/design-path";
import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";
import { SHARED_STORE, toStoreTitle } from "@/workspace/local-store";
import { createDesignWithoutRemote } from "@/workspace/storage/design-without-remote";
import { createDesignInRepository } from "@/workspace/storage/new-design";
import { announceIfSignedOut } from "@/workspace/storage/unauthorized";

import { PlaceOption, UnavailablePlace } from "./place-row";
import { StoreIcon } from "./store-icon";

import type { PlaceAction } from "./place-row";
import type { ConnectionPlace, PublishTarget, PublishTargets } from "@/app/designs/actions";
import type { GitProvider } from "@/git-provider/identity";
import type { Repository } from "@/git-provider/repository";
import type { AppError } from "@/shared/errors/app-error";
import type { LocalStore } from "@/workspace/local-store";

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
  /** What opens the window: a small button on the designs page, the main one on the start page. */
  trigger?: ReactElement;
  /** `/designs/new` is this window: open at first, and closing it leaves for the start page. */
  entry?: "button" | "address";
  /** The title that the way out to a Git provider brings back. */
  initialTitle?: string | undefined;
}

type RepositoryRow =
  | { kind: "target"; target: PublishTarget; value: string }
  | { kind: "unconnected"; gitProvider: GitProvider }
  | { kind: "nothing-to-write"; gitProvider: GitProvider; action: PlaceAction | undefined };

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

/** The shared store, for a person whose own store is another one. No repository's value is one word. */
const SHARED_ROW = "shared";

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
  trigger = <Button size="sm" variant="outline" />,
  entry = "button",
  initialTitle,
}: NewDesignProps) {
  const isAccountStore = store.workspaceId !== SHARED_STORE.workspaceId;
  const router = useRouter();
  const persistentStorage = usePersistentStorage(storage);

  const [isOpen, setIsOpen] = useState(entry === "address");
  const [title, setTitle] = useState(initialTitle ?? "");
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
  /** A name that is drawn late must not take the place of what a person wrote or removed. */
  const hasTypedRef = useRef((initialTitle ?? "") !== "");
  const titleRef = useRef<HTMLInputElement>(null);
  const titleErrorId = useId();
  const titleId = useId();

  useEffect(() => {
    isHereRef.current = true;
    return () => {
      isHereRef.current = false;
    };
  }, []);

  const browserStore = destination === SHARED_ROW ? SHARED_STORE : store;
  const sharedTitle = toStoreTitle(SHARED_STORE);
  const storeTitle = toStoreTitle(store);

  /** A name that no design has in the chosen place, and that is not the one in the field. */
  const buildDrawnTitle = async (current: string): Promise<string> => {
    const taken = await readTakenNames(browserStore.workspaceId);
    const isTaken = (name: string) => taken.has(name) || name === toFileName(current);
    return titleFromName(drawDesignName(Math.random, isTaken));
  };

  /** Nothing is kept of a question that failed, so the next opening asks again. */
  const askForTargets = () => {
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

  /** Selected in the field that has the focus, so that typing takes its place. */
  const showDrawnTitle = (drawn: string) => {
    flushSync(() => {
      setTitle(drawn);
    });
    if (document.activeElement === titleRef.current) titleRef.current?.select();
  };

  // What an opening asks for, from the button or from the address.
  const prepare = useEffectEvent(() => {
    if (targets === undefined) askForTargets();
    // A list that cannot be read leaves the field empty, and Create then says what is wrong.
    if (title === "" && !hasTypedRef.current) {
      void buildDrawnTitle("")
        .then((drawn) => {
          if (!hasTypedRef.current) showDrawnTitle(drawn);
        })
        .catch(() => undefined);
    }
  });

  useEffect(() => {
    if (isOpen) prepare();
  }, [isOpen]);

  /** The window stays for as long as the design is being made. */
  const onOpenChange = (open: boolean) => {
    if (isCreating) return;
    setIsOpen(open);
    if (open) setFailure(undefined);
    if (open) setListingError(undefined);
    if (!open && entry === "address") router.replace(sceneHref.menu());
  };

  const handleRegenerate = () => {
    void buildDrawnTitle(title)
      .then(setTitle)
      .catch((error: unknown) => {
        setFailure({ error: readCaughtError(error) });
      });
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
  const browserNote =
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
          workspaceId: store.workspaceId,
          origin: repository,
          branch: chosen.defaultBranch,
          designPath: toDesignPathFromTitle(title),
          title,
          author,
        }).then(({ design }) => sceneHref.repositoryDesign(chosen.host, chosen.projectPath, design))
      : createDesignWithoutRemote(browserStore.workspaceId, {
          title,
          author,
          createId: () => crypto.randomUUID(),
        }).then(({ design }) => sceneHref.localDesign(browserStore.addressSegment, design));

    void started
      .then((href) => {
        // A person who left the page meanwhile is not moved to the design.
        if (!isHereRef.current) return;
        // Back from the board must not open the window again.
        if (entry === "address") router.replace(href);
        else router.push(href);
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

  const handleTitleChange = (event: ChangeEvent<HTMLInputElement>) => {
    hasTypedRef.current = true;
    setTitle(event.target.value);
  };

  /** A drawn name is replaced by what a person types over it. */
  const selectTitle = (event: FocusEvent<HTMLInputElement>) => {
    event.currentTarget.select();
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

    const browserValues = isAccountStore ? [SHARED_ROW, THIS_BROWSER] : [THIS_BROWSER];
    const values = [...browserValues, ...repositoryValues];
    const destinationIndex = values.indexOf(destination);
    const next = values[(destinationIndex + step + values.length) % values.length];
    if (next === undefined) return;

    setDestination(next);
    event.currentTarget
      .querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [values.indexOf(next)]?.focus();
  };

  const askAgainForTargets = () => {
    setListingError(undefined);
    askForTargets();
  };

  // Somebody with no connection has no repositories to miss.
  const shownListingError = isNothingConnected ? undefined : listingError;
  const askAgain = (
    <Button variant="outline" size="sm" onClick={askAgainForTargets}>
      Try again
    </Button>
  );

  const failureAction = failure && (
    <FailureAction error={failure.error} repository={failure.repository} />
  );

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger}>
        <Plus aria-hidden data-icon="inline-start" />
        New design
      </DialogTrigger>

      <DialogContent className="flex flex-col gap-4" isCloseDisabled={isCreating}>
        <DialogHeader icon={<FilePlus aria-hidden />}>
          <DialogTitle>New design</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <FieldLabel htmlFor={titleId}>Title</FieldLabel>
          <div className="relative">
            <Input
              id={titleId}
              ref={titleRef}
              value={title}
              onChange={handleTitleChange}
              autoFocus
              onFocus={selectTitle}
              readOnly={isCreating}
              aria-disabled={isCreating}
              className="pr-10 aria-disabled:opacity-50"
              aria-invalid={isNameTaken}
              aria-describedby={isNameTaken ? titleErrorId : undefined}
              onKeyDown={onKeyDown}
            />
            {!isCreating && <DiceButton onClick={handleRegenerate} />}
          </div>
          {failure && isNameTaken && (
            <p id={titleErrorId} role="alert" className="text-sm text-destructive">
              {failure.error.reason} {failure.error.nextStep}
            </p>
          )}

          <div
            role="radiogroup"
            aria-label="Where it goes"
            inert={isCreating}
            onKeyDown={onDestinationKeyDown}
            className="flex flex-col gap-4 inert:opacity-50"
          >
            <div className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>In this browser</FieldLabel>
              <div className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border">
                {isAccountStore && (
                  <PlaceOption
                    isSelected={destination === SHARED_ROW}
                    tabIndex={destination === SHARED_ROW ? 0 : -1}
                    onSelect={() => {
                      setDestination(SHARED_ROW);
                    }}
                    icon={<StoreIcon store={SHARED_STORE} />}
                    name={sharedTitle}
                    detail={SHARED_DESCRIPTION}
                  />
                )}
                <PlaceOption
                  isSelected={chosen === undefined && destination !== SHARED_ROW}
                  tabIndex={chosen === undefined && destination !== SHARED_ROW ? 0 : -1}
                  onSelect={() => {
                    setDestination(THIS_BROWSER);
                  }}
                  icon={<StoreIcon store={store} />}
                  name={storeTitle}
                  detail={isAccountStore ? MINE_DESCRIPTION : SHARED_DESCRIPTION}
                />
              </div>
              <p className="text-xs text-muted-foreground">{browserNote}</p>
            </div>

            {repositoryRows.length > 0 && (
              <div className="flex flex-col gap-1.5 text-sm">
                <FieldLabel>In a repository</FieldLabel>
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
                        icon={<GitProviderMark gitProvider={row.gitProvider} />}
                        name={GIT_PROVIDER_NAME[row.gitProvider]}
                        action={{
                          label: "Connect",
                          accessibleName: `Connect ${GIT_PROVIDER_NAME[row.gitProvider]}`,
                          href: sceneHref.connect(
                            row.gitProvider,
                            undefined,
                            sceneHref.newDesignTitled(title),
                          ),
                        }}
                      />
                    ) : row.kind === "nothing-to-write" ? (
                      <UnavailablePlace
                        key={row.gitProvider}
                        icon={<GitProviderMark gitProvider={row.gitProvider} />}
                        name={GIT_PROVIDER_NAME[row.gitProvider]}
                        detail={NOTHING_TO_WRITE[row.gitProvider].detail}
                        action={row.action}
                      />
                    ) : (
                      <PlaceOption
                        key={row.value}
                        isSelected={row.value === destination}
                        tabIndex={row.value === destination ? 0 : -1}
                        onSelect={() => {
                          setDestination(row.value);
                        }}
                        icon={<GitProviderMark gitProvider={row.target.gitProvider} />}
                        name={`${row.target.host}/${row.target.projectPath}`}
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
const toRepositoryChoice = (offer: GitProviderOffer): PlaceAction | undefined => {
  if (offer.repositoryChoiceUrl === undefined) return undefined;

  const label = NOTHING_TO_WRITE[offer.gitProvider].action;
  return {
    label,
    accessibleName: `${label} on ${GIT_PROVIDER_NAME[offer.gitProvider]}`,
    href: offer.repositoryChoiceUrl,
  };
};
