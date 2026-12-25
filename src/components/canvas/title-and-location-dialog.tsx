"use client";

import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Dices, Pencil } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { type DesignLocation, useDesignLocation } from "@/components/canvas/design-location";
import { useDesignStore, useRepositoryBinding } from "@/components/canvas/design-provider";
import { type StoreChange, useChangeDesignStore } from "@/components/canvas/move-design";
import { useRenameDesign } from "@/components/canvas/rename-design";
import { readTakenNames } from "@/components/designs/taken-names";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FailureMessage } from "@/components/ui/failure-message";
import { FieldLabel } from "@/components/ui/field-label";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DescriptionField } from "@/components/workspace/description-field";
import { FailureAction } from "@/components/workspace/failure-action";
import { PlaceOption } from "@/components/workspace/place-row";
import { StoreIcon } from "@/components/workspace/store-icon";
import { drawDesignName, titleFromName } from "@/design/design-name";
import { toFileName } from "@/git-provider/design-path";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { prefersReducedMotion } from "@/shared/lib/motion";
import { SHARED_STORE } from "@/workspace/local-store";
import { findDesignRepository } from "@/workspace/storage/workspace";
import { SHARED_WORKSPACE_ID } from "@/workspace/workspace";

import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "@/design/store";
import type { AppError } from "@/shared/errors/app-error";
import type { LocalStore } from "@/workspace/local-store";
import type { FormEvent, KeyboardEvent } from "react";

/** `sessionStorage` key: the address of a new design, so the dialog opens once on its first open. */
export const OPEN_ON_FIRST_LOAD_KEY = "kzkt.title-and-location.first-open";

const SHARED_DESCRIPTION = "Anybody who uses this browser profile can open it.";
const MINE_DESCRIPTION = "Encrypted, and opens only when you are signed in.";
const PLACE_KEYS: ReadonlySet<string> = new Set([
  "ArrowDown",
  "ArrowUp",
  "ArrowLeft",
  "ArrowRight",
]);

const REGENERATE_LABEL = "Regenerate name";

type Place = "shared" | "mine";

/** What the dialog can offer for where the design is kept. */
type LocationChoice =
  | { kind: "none" }
  | { kind: "visitor" }
  | { kind: "mine" }
  | { kind: "shared"; accountStore: LocalStore };

const findLocationChoice = (
  location: DesignLocation | null,
  home: RepositoryHome | undefined,
): LocationChoice => {
  const isLocalDesign = location !== null && home?.remote === undefined;
  if (!isLocalDesign || home === undefined) return { kind: "none" };
  const { accountStore } = location;
  if (accountStore === undefined) return { kind: "visitor" };
  if (home.workspaceId === accountStore.workspaceId) return { kind: "mine" };
  return { kind: "shared", accountStore };
};

/** The rename's hold is released once the board has bound again at the new path. */
const waitForHoldRelease = (store: DesignStore): Promise<void> =>
  new Promise((resolve) => {
    if (store.getState().hold === null) {
      resolve();
      return;
    }
    const unsubscribe = store.subscribe((state) => {
      if (state.hold !== null) return;
      unsubscribe();
      resolve();
    });
  });

/** Opens the dialog once, when `/designs/new` has just sent the browser to this design. */
export const useOpenOnFirstLoad = (open: () => void): void => {
  useEffect(() => {
    const address = sessionStorage.getItem(OPEN_ON_FIRST_LOAD_KEY);
    if (address !== window.location.pathname) return;
    sessionStorage.removeItem(OPEN_ON_FIRST_LOAD_KEY);
    open();
  }, [open]);
};

interface TitleAndLocationDialogProps {
  title: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /**
   * The control that has the focus again when it closes. Empty after a press with the pointer, and
   * the board then has its keys at once.
   */
  openerRef?: RefObject<HTMLElement | null>;
}

interface TitleAndLocationFormProps {
  title: string;
  isSaving: boolean;
  onSavingChange: (isSaving: boolean) => void;
  onDone: () => void;
}

type SaveFailure =
  /** The title is wrong, which stands under its field. */
  | { kind: "title"; reason: string }
  /** `title` says what could not be done. */
  | { kind: "change"; title: string; error: AppError };

/**
 * The title of a design and where it is kept, in one dialog over the board, which solves under it.
 * Escape and "Keep" change nothing.
 */
export function TitleAndLocationDialog({
  title,
  isOpen,
  onOpenChange,
  openerRef,
}: TitleAndLocationDialogProps) {
  const [isSaving, setIsSaving] = useState(false);

  const findFocusAfterClose = (): HTMLElement | false => openerRef?.current ?? false;

  /** The window stays for as long as the change is being made, so it can say how that ended. */
  const handleOpenChange = (nextIsOpen: boolean) => {
    if (!isSaving) onOpenChange(nextIsOpen);
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        className="flex flex-col gap-4"
        isCloseDisabled={isSaving}
        finalFocus={findFocusAfterClose}
      >
        <DialogHeader icon={<Pencil aria-hidden />}>
          <DialogTitle>Title and location</DialogTitle>
        </DialogHeader>
        {isOpen && (
          <TitleAndLocationForm
            title={title}
            isSaving={isSaving}
            onSavingChange={setIsSaving}
            onDone={() => {
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function TitleAndLocationForm({
  title,
  isSaving,
  onSavingChange,
  onDone,
}: TitleAndLocationFormProps) {
  const store = useDesignStore();
  const repository = useRepositoryBinding();
  const location = useDesignLocation();
  const renameDesign = useRenameDesign();
  const changeDesignStore = useChangeDesignStore();
  const router = useRouter();
  const [draft, setDraft] = useState(title);
  const [savedDescription] = useState(() => store.getState().design.meta?.description ?? "");
  const [description, setDescription] = useState(savedDescription);
  const [place, setPlace] = useState<Place>("shared");
  const [failure, setFailure] = useState<SaveFailure>();
  const titleId = useId();
  const titleFieldRef = useRef<HTMLInputElement>(null);
  const diceRef = useRef<SVGSVGElement>(null);
  const titleErrorId = useId();

  const home = repository?.home;
  const choice = findLocationChoice(location, home);
  const target = choice.kind === "shared" && place === "mine" ? choice.accountStore : undefined;

  const submitChange = async (change: StoreChange | undefined) => {
    if (isSaving) return;
    const next = draft.trim();
    if (next === "") {
      setFailure({ kind: "title", reason: "A design needs a title." });
      return;
    }
    onSavingChange(true);
    setFailure(undefined);
    const outcome = await writeTitleAndLocation(next, change).catch((error: unknown) => ({
      kind: "change" as const,
      title: "Could not save the change",
      error: readCaughtError(error),
    }));
    onSavingChange(false);
    if (outcome === undefined) onDone();
    else setFailure(outcome);
  };

  /** Gives the reason when something was refused, or nothing when it is done. */
  const writeTitleAndLocation = async (
    next: string,
    change: StoreChange | undefined,
  ): Promise<SaveFailure | undefined> => {
    const isRenamed = next !== title;
    if (target !== undefined) {
      const isTaken =
        (await findDesignRepository(target.workspaceId, toFileName(next))) !== undefined;
      if (isTaken) {
        const reason = `There is already a design called ${toFileName(next)} in My local designs. Give this one another title.`;
        return { kind: "title", reason };
      }
    }

    if (isRenamed) {
      const renamed = await renameDesign(next);
      if (renamed.kind === "title-taken") return { kind: "title", reason: renamed.reason };
      if (renamed.kind === "failed") {
        return { kind: "change", title: "Could not rename the design", error: renamed.error };
      }
    }
    // As the title, outside the undo of the board: a person who writes it wrong writes it again.
    if (description.trim() !== savedDescription) {
      store.getState().dispatch({ op: "setDescription", description }, "changed the description", {
        skipUndo: true,
      });
    }
    if (target === undefined || change === undefined) return undefined;

    await waitForHoldRelease(store);
    const changed = await changeDesignStore(target, change);
    if (changed.kind === "failed") {
      const title = isRenamed
        ? `Renamed the design, but could not ${change} it`
        : `Could not ${change} the design`;
      return { kind: "change", title, error: changed.error };
    }
    if (changed.kind === "copied") {
      const copyAddress = changed.address;
      toast.add({
        title: "Copied to My local designs",
        type: "success",
        actionProps: {
          children: "Open the copy",
          onClick: () => {
            router.push(copyAddress);
          },
        },
      });
      return undefined;
    }
    toast.add(
      changed.isSourceKept
        ? {
            title: "Moved to My local designs",
            description: "The old copy is still there.",
            type: "warning",
            actionProps: {
              children: "Show the copy",
              onClick: () => {
                router.push(sceneHref.localStore(SHARED_STORE.addressSegment));
              },
            },
          }
        : {
            title: "Moved to My local designs",
            type: "success",
          },
    );
    return undefined;
  };

  const buildNewTitle = async (): Promise<string> => {
    const currentTaken = await readTakenNames(home?.workspaceId ?? SHARED_WORKSPACE_ID);
    const targetTaken = target === undefined ? [] : await readTakenNames(target.workspaceId);
    const taken = new Set([...currentTaken, ...targetTaken]);
    const name = drawDesignName(
      Math.random,
      (candidate) => taken.has(candidate) || candidate === toFileName(draft),
    );
    return titleFromName(name);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitChange(target === undefined ? undefined : "move");
  };
  const showNewName = () => {
    if (prefersReducedMotion()) return;
    const timing = { duration: 300, easing: "ease-out" };
    diceRef.current?.animate({ rotate: ["0deg", "360deg"] }, timing);
    const field = titleFieldRef.current;
    field?.animate({ color: ["transparent", getComputedStyle(field).color] }, timing);
  };
  const handleRegenerate = () => {
    void buildNewTitle()
      .then((title) => {
        setDraft(title);
        showNewName();
      })
      .catch((error: unknown) => {
        const title = "Could not draw a new name";
        setFailure({ kind: "change", title, error: readCaughtError(error) });
      });
  };
  const handlePlaceKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!PLACE_KEYS.has(event.key)) return;
    event.preventDefault();
    const other: Place = place === "mine" ? "shared" : "mine";
    setPlace(other);
    const otherIndex = other === "shared" ? 0 : 1;
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[otherIndex]?.focus();
  };
  const handleCopy = () => {
    void submitChange("copy");
  };
  const isTitleWrong = failure?.kind === "title";
  const signInHref = `/sign-in?callbackUrl=${encodeURIComponent(window.location.pathname)}`;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5 text-sm">
        <FieldLabel htmlFor={titleId}>Title</FieldLabel>
        <div className="relative">
          <Input
            ref={titleFieldRef}
            id={titleId}
            autoFocus
            className="pr-10"
            aria-invalid={isTitleWrong}
            aria-describedby={isTitleWrong ? titleErrorId : undefined}
            value={draft}
            onFocus={(event) => {
              event.currentTarget.select();
            }}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    aria-label={REGENERATE_LABEL}
                    variant="ghost"
                    size="icon-sm"
                    className="absolute inset-y-0 right-1 my-auto"
                    onClick={handleRegenerate}
                  />
                }
              >
                <Dices ref={diceRef} aria-hidden />
              </TooltipTrigger>
              <TooltipContent>{REGENERATE_LABEL}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        {isTitleWrong && (
          <p id={titleErrorId} role="alert" className="text-destructive">
            {failure.reason}
          </p>
        )}
      </div>

      <DescriptionField value={description} onValueChange={setDescription} />

      {choice.kind === "visitor" && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Kept in this browser. {SHARED_DESCRIPTION}{" "}
          <a href={signInHref} className="text-foreground underline underline-offset-4">
            Sign in
          </a>{" "}
          to keep designs that only you can open.
        </p>
      )}
      {choice.kind === "mine" && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Kept in: My local designs. {MINE_DESCRIPTION}
        </p>
      )}
      {choice.kind === "shared" && (
        <div className="flex flex-col gap-1.5 text-sm">
          <FieldLabel id="kept-in">Kept in</FieldLabel>
          <div
            role="radiogroup"
            aria-labelledby="kept-in"
            onKeyDown={handlePlaceKeyDown}
            className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border"
          >
            <PlaceOption
              isSelected={place === "shared"}
              tabIndex={place === "shared" ? 0 : -1}
              onSelect={() => {
                setPlace("shared");
              }}
              icon={<StoreIcon store={SHARED_STORE} />}
              name="Shared in this browser"
              detail={SHARED_DESCRIPTION}
            />
            <PlaceOption
              isSelected={place === "mine"}
              tabIndex={place === "mine" ? 0 : -1}
              onSelect={() => {
                setPlace("mine");
              }}
              icon={<StoreIcon store={choice.accountStore} />}
              name="My local designs"
              detail={MINE_DESCRIPTION}
            />
          </div>
        </div>
      )}

      {failure?.kind === "change" && (
        <FailureMessage
          title={failure.title}
          error={failure.error}
          action={<FailureAction error={failure.error} />}
        />
      )}

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />} disabled={isSaving}>
          Cancel
        </DialogClose>
        {target !== undefined && (
          <Button type="button" variant="outline" disabled={isSaving} onClick={handleCopy}>
            Save a copy
          </Button>
        )}
        <Button type="submit" isPending={isSaving} pendingLabel="Saving…">
          {target === undefined ? "Save" : "Move"}
        </Button>
      </DialogFooter>
    </form>
  );
}
