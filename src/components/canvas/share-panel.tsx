"use client";

import { useState, useTransition } from "react";

import { Globe, Link2, Lock, Share2, Users, X } from "lucide-react";

import {
  inviteCollaborator,
  removeCollaborator,
  setCollaboratorRole,
  setDesignVisibility,
} from "@/app/designs/actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DestructiveDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toInitials } from "@/shared/lib/initials";

import { FieldSelect } from "./inspector/field-select";

import type { KeyboardEvent } from "react";

type Role = "viewer" | "editor";
type Visibility = "private" | "restricted" | "public";

export interface ShareCollaborator {
  userId: string;
  role: Role;
  name: string | null;
  email: string | null;
  image: string | null;
}

export interface ShareOwner {
  name: string | null;
  email: string | null;
  image: string | null;
}

/** Declared up here, with the other props types, though the components are at the foot — RC008. */
interface PersonIdentityProps {
  name: string | null;
  email: string | null;
  image: string | null;
  /** `personName`, resolved once by the caller so both halves agree. */
  displayName: string;
}

interface PersonRowProps {
  name: string | null;
  email: string | null;
  /** The collaborator's role, or the literal `"Owner"`, which is not one. */
  role: Role | "Owner";
  image: string | null;
  /** Absent for the owner, whose role is not a collaborator role to change. */
  onToggleRole?: () => void;
  /** Absent for the owner, who cannot be removed from their own design. */
  onRemove?: () => void;
  /** Both controls go flat while any action on the panel is in flight. */
  isBusy?: boolean;
}

interface SharePanelProps {
  designId: string;
  designTitle: string;
  visibility: Visibility;
  publicRole: Role | null;
  owner: ShareOwner;
  collaborators: ShareCollaborator[];
}

interface VisibilityOption {
  value: Visibility;
  label: string;
  description: string;
}

const ROLE_OPTIONS = [
  { value: "viewer", label: "Viewer" },
  { value: "editor", label: "Editor" },
];

/**
 * The same labels the selects use, keyed for the people list. Derived rather
 * than written twice — the list used to print `role` straight from the row,
 * which put the database's lowercase enum on screen next to a capitalised
 * "Owner".
 */
const ROLE_LABEL: Record<Role, string> = Object.fromEntries(
  ROLE_OPTIONS.map((option) => [option.value, option.label]),
) as Record<Role, string>;

const VISIBILITY_OPTIONS: VisibilityOption[] = [
  { value: "private", label: "Private", description: "Only you can open this design." },
  {
    value: "restricted",
    label: "Restricted",
    description: "Only you and the people listed above can open this design.",
  },
  { value: "public", label: "Public", description: "Anyone with the link can open this design." },
];

/** `FieldSelect` takes flat `{value,label}`; the descriptions render beneath it. */
const VISIBILITY_SELECT_OPTIONS = VISIBILITY_OPTIONS.map(({ value, label }) => ({ value, label }));

const DESCRIPTION_OF: Record<Visibility, string> = Object.fromEntries(
  VISIBILITY_OPTIONS.map((option) => [option.value, option.description]),
) as Record<Visibility, string>;

const VISIBILITY_ICON: Record<Visibility, typeof Lock> = {
  private: Lock,
  restricted: Users,
  public: Globe,
};

/** What a role lets you do, phrased to finish "… can now X this design". */
const ROLE_VERB: Record<Role, string> = {
  viewer: "open",
  editor: "edit",
};

/**
 * Confirmations state the new reach of the design rather than echoing the
 * option's name back — "Visibility set to restricted" tells a reader nothing
 * they did not just click.
 */
const VISIBILITY_CONFIRMATION: Record<Visibility, string> = {
  private: "Only you can open this design now",
  restricted: "Only you and the people you invite can open this design now",
  public: "Anyone with the link can open this design now",
};

const personName = (person: { name: string | null; email: string | null }): string =>
  person.name ?? person.email ?? "Unknown";

/**
 * Sharing, as a centered Dialog rather than the Popover convention
 * `traffic-control.tsx` and `issues-panel.tsx` follow.
 *
 * Those two are controls you adjust *while watching the board react*, which is
 * the whole reason they hover beside it. Deciding who can open a design is the
 * opposite: it says nothing about the canvas, it is a short focused errand, and
 * it is the one surface here where a misclick grants a stranger write access.
 * Modal is the honest shape for that, and it buys the room a three-field invite
 * row needs. This is not the modal `CLAUDE.md` rules out — that ban is on node
 * properties, for the same "watch what it does to everything else" reason that
 * keeps the other two as popovers.
 *
 * Only ever mounted for an owner or editor (`[id]/page.tsx` computes the
 * role and passes `undefined` for a viewer) — the Server Actions this calls
 * enforce the same gate again, but a viewer never sees a form for actions that
 * would just fail.
 *
 * Local state is optimistic rather than re-fetched: `revalidatePath` in the
 * actions invalidates the route for the *next* navigation, not this
 * already-mounted dialog, so every mutation updates its own list/visibility
 * state directly off the action's result instead of waiting on a refresh
 * that would never arrive while this stays open.
 *
 * Every outcome reports through a toast, success and failure alike, and there
 * is no inline error line. One channel rather than two: a permission change
 * that silently did not save is the failure worth being loud about, and
 * splitting the two would have meant a reader learning where to look for each.
 * A toast also outlives the dialog, which an inline message cannot — Save
 * closes the dialog, so the confirmation has to survive it.
 *
 * **Visibility is a draft until Save.** Picking a radio changes only what the
 * dialog shows; nothing reaches the database until the button is pressed. The
 * first version committed on change, which made a misclick on "Public"
 * instantly a live public link — the exact mistake this surface most needs to
 * not make easy. Inviting and removing keep committing immediately, because
 * each already has its own button: the thing that needed confirming was the
 * one control that acted on mere selection.
 */
export function SharePanel({
  designId,
  designTitle,
  visibility,
  publicRole,
  owner,
  collaborators: initialCollaborators,
}: SharePanelProps) {
  const [isOpen, setOpen] = useState(false);
  // What the database holds, and what the radios currently show. They start
  // equal, diverge as soon as a radio is picked, and meet again on a
  // successful save — which is also what tells Save whether it has work to do.
  const [savedVisibility, setSavedVisibility] = useState<Visibility>(visibility);
  const [savedPublicRole, setSavedPublicRole] = useState<Role>(publicRole ?? "viewer");
  const [draftVisibility, setDraftVisibility] = useState<Visibility>(visibility);
  const [draftPublicRole, setDraftPublicRole] = useState<Role>(publicRole ?? "viewer");
  const [collaborators, setCollaborators] = useState(initialCollaborators);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("viewer");
  const [isPending, startTransition] = useTransition();

  // A public design is the only one whose role means anything, so a changed
  // role only counts as a change while "Public" is the selection.
  const hasUnsavedChanges =
    draftVisibility !== savedVisibility ||
    (draftVisibility === "public" && draftPublicRole !== savedPublicRole);

  const reportFailure = (message: string) => {
    toast.add({ title: message, type: "error" });
  };

  const reportSuccess = (message: string) => {
    toast.add({ title: message, type: "success" });
  };

  const onInvite = () => {
    const trimmed = email.trim();
    if (!trimmed) return;

    startTransition(async () => {
      const result = await inviteCollaborator(designId, trimmed, inviteRole);
      if (!result.success) {
        reportFailure(result.message);
        return;
      }
      setCollaborators((current) => [
        ...current.filter((collaborator) => collaborator.userId !== result.data.userId),
        {
          userId: result.data.userId,
          role: inviteRole,
          name: result.data.name,
          email: trimmed,
          image: result.data.image,
        },
      ]);
      setEmail("");
      reportSuccess(`${trimmed} can now ${ROLE_VERB[inviteRole]} this design`);
    });
  };

  /**
   * Two roles, so the badge is a toggle rather than a menu. Optimistic like
   * every other mutation here, and rolled back on failure — the badge states
   * what the design allows, and leaving it flipped after a refusal would make
   * it state something false.
   */
  const onToggleRole = (collaborator: ShareCollaborator) => {
    const next: Role = collaborator.role === "editor" ? "viewer" : "editor";
    const applyRole = (role: Role) => {
      setCollaborators((current) =>
        current.map((each) => (each.userId === collaborator.userId ? { ...each, role } : each)),
      );
    };

    applyRole(next);
    startTransition(async () => {
      const result = await setCollaboratorRole(designId, collaborator.userId, next);
      if (!result.success) {
        applyRole(collaborator.role);
        reportFailure(result.message);
        return;
      }
      reportSuccess(`${personName(collaborator)} can now ${ROLE_VERB[next]} this design`);
    });
  };

  const onRemove = (userId: string) => {
    // Read before the removal below drops the row this needs to name.
    const removed = collaborators.find((collaborator) => collaborator.userId === userId);

    startTransition(async () => {
      const result = await removeCollaborator(designId, userId);
      if (!result.success) {
        reportFailure(result.message);
        return;
      }
      setCollaborators((current) =>
        current.filter((collaborator) => collaborator.userId !== userId),
      );
      reportSuccess(
        removed ? `${personName(removed)} no longer has access` : "Collaborator removed",
      );
    });
  };

  const onSave = () => {
    startTransition(async () => {
      const result = await setDesignVisibility(
        designId,
        draftVisibility,
        draftVisibility === "public" ? draftPublicRole : undefined,
      );
      if (!result.success) {
        // The draft is left standing on failure: it is what the person asked
        // for, and discarding it would make them pick it again to retry.
        reportFailure(result.message);
        return;
      }
      setSavedVisibility(draftVisibility);
      setSavedPublicRole(draftPublicRole);
      reportSuccess(
        draftVisibility === "public"
          ? `Anyone with the link can now ${ROLE_VERB[draftPublicRole]} this design`
          : VISIBILITY_CONFIRMATION[draftVisibility],
      );
      setOpen(false);
    });
  };

  /**
   * Closing without saving throws the draft away rather than keeping it for
   * next time — a radio still showing "Public" on reopen would be claiming
   * something about the design that is not true.
   */
  const onOpenChange = (next: boolean) => {
    if (!next) {
      setDraftVisibility(savedVisibility);
      setDraftPublicRole(savedPublicRole);
      setEmail("");
    }
    setOpen(next);
  };

  const onEmailKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") onInvite();
  };

  const onCopyLink = () => {
    void navigator.clipboard.writeText(window.location.href).then(
      () => {
        reportSuccess("Link copied");
      },
      (reason: unknown) => {
        // Console only, unlike every other failure here. Clipboard access is
        // refused outside a secure context and under some permission
        // policies — nothing the reader did and nothing they can act on, and
        // the link is in the address bar either way.
        console.error("Could not copy the design link to the clipboard.", reason);
      },
    );
  };

  // The saved state, not the draft — the trigger describes the design as it
  // stands, and it is visible behind the dialog while a draft is unsaved.
  const TriggerIcon = VISIBILITY_ICON[savedVisibility];
  // The draft's, because it labels the control that is editing the draft.
  const DraftIcon = VISIBILITY_ICON[draftVisibility];

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Share2 aria-hidden data-icon="inline-start" />
        Share
        <TriggerIcon aria-hidden data-icon="inline-end" className="text-muted-foreground" />
      </DialogTrigger>

      {/* Wider than the default `sm:max-w-sm`, which the invite row does not
          fit: an email field, a role select and a button in one line. */}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          {/* Naming the design is the point: this dialog hands out access to
              one specific document, and an owner with several open should not
              have to remember which tab they pressed Share in. */}
          <DialogTitle className="truncate pr-8">Share “{designTitle}”</DialogTitle>
          <DialogDescription>
            Invite people by email, or let anyone with the link in.
          </DialogDescription>
        </DialogHeader>

        {/* The button sits under the row rather than in it: three controls on
            one line left the email field too narrow to read an address back. */}
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
              onKeyDown={onEmailKeyDown}
              className="flex-1"
            />
            <div className="w-28 shrink-0">
              <FieldSelect
                value={inviteRole}
                options={ROLE_OPTIONS}
                ariaLabel="Role for the invited person"
                onValueChange={(value) => {
                  setInviteRole(value as Role);
                }}
              />
            </div>
          </div>
          <Button
            size="sm"
            className="self-end"
            disabled={email.trim().length === 0}
            isPending={isPending}
            pendingLabel="Inviting…"
            onClick={onInvite}
          >
            Invite
          </Button>
        </div>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm tracking-wide text-muted-foreground uppercase">
            People with access
          </h3>
          <ul className="flex max-h-44 flex-col gap-1 overflow-y-auto">
            {/* The owner is listed and not removable. Without the row, an
                editor opening this sees a list that omits the one person who
                certainly has access — and their own name missing from it. */}
            <PersonRow name={owner.name} email={owner.email} image={owner.image} role="Owner" />
            {collaborators.map((collaborator) => (
              <PersonRow
                key={collaborator.userId}
                name={collaborator.name}
                email={collaborator.email}
                image={collaborator.image}
                role={collaborator.role}
                isBusy={isPending}
                onToggleRole={() => {
                  onToggleRole(collaborator);
                }}
                onRemove={() => {
                  onRemove(collaborator.userId);
                }}
              />
            ))}
          </ul>
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm tracking-wide text-muted-foreground uppercase">General access</h3>
          {/* One dropdown rather than three radios. The three descriptions are
              mutually exclusive, so stacking them shows two statements that are
              false about this design for every one that is true. */}
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
              <DraftIcon aria-hidden className="size-4 text-muted-foreground" />
            </span>
            <div className="w-36">
              <FieldSelect
                value={draftVisibility}
                options={VISIBILITY_SELECT_OPTIONS}
                ariaLabel="Who can access this design"
                onValueChange={(value) => {
                  setDraftVisibility(value as Visibility);
                }}
              />
            </div>
            {draftVisibility === "public" && (
              <div className="w-28">
                <FieldSelect
                  value={draftPublicRole}
                  options={ROLE_OPTIONS}
                  ariaLabel="Role for anyone with the link"
                  onValueChange={(value) => {
                    setDraftPublicRole(value as Role);
                  }}
                />
              </div>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{DESCRIPTION_OF[draftVisibility]}</p>
        </section>

        <DialogFooter className="sm:justify-between">
          <Button variant="outline" onClick={onCopyLink}>
            <Link2 aria-hidden data-icon="inline-start" />
            Copy link
          </Button>
          <Button
            disabled={!hasUnsavedChanges}
            isPending={isPending}
            pendingLabel="Saving…"
            onClick={onSave}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One line of "People with access": who they are, what they can do, and — for
 * everyone but the owner — a way to revoke it.
 *
 * The email is only shown when there is also a name to distinguish it from,
 * so a row never prints the same string twice.
 *
 * The owner's role is plain muted text where a collaborator's is a chip, and
 * the difference is the point rather than decoration: the chip is a button
 * that toggles between the two roles, and ownership is not one of them.
 * Rendering both the same way would offer a control that cannot work on one
 * of the rows.
 *
 * A toggle rather than a menu because there are exactly two roles, and a
 * two-item dropdown to move between them is a click more than the job needs.
 * `title` says which way it goes, since "Editor" alone does not announce that
 * pressing it demotes them.
 */
function PersonRow({ name, email, image, role, onToggleRole, onRemove, isBusy }: PersonRowProps) {
  const displayName = personName({ name, email });

  if (role === "Owner") {
    return (
      <li className="flex items-center gap-2.5 py-1">
        <PersonIdentity name={name} email={email} image={image} displayName={displayName} />
        <span className="shrink-0 px-2 text-xs text-muted-foreground">Owner</span>
        {/* Matches the width of a row that ends in a remove button, so the
            roles line up down the column. */}
        <span aria-hidden className="size-6 shrink-0" />
      </li>
    );
  }

  const nextRole = role === "editor" ? "viewer" : "editor";
  const roleAction = `Make ${displayName} ${ROLE_LABEL[nextRole].toLowerCase()}`;

  return (
    <li className="flex items-center gap-2.5 py-1">
      <PersonIdentity name={name} email={email} image={image} displayName={displayName} />
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="xs"
                variant="secondary"
                className="shrink-0 rounded-full"
                disabled={isBusy}
                aria-label={roleAction}
                onClick={onToggleRole}
              />
            }
          >
            {ROLE_LABEL[role]}
          </TooltipTrigger>
          <TooltipContent>{roleAction}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {onRemove !== undefined && (
        <DestructiveDialog
          trigger={
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={isBusy}
              aria-label={`Remove ${displayName}`}
            >
              <X aria-hidden />
            </Button>
          }
          title="Remove access?"
          subject={{ name: displayName, ...(email === null ? {} : { meta: email }) }}
          consequences="They lose access to this design immediately, including anything they have open right now. Inviting them again is a new invitation, not an undo."
          confirmLabel="Remove access"
          pendingLabel="Removing…"
          isPending={isBusy}
          onConfirm={onRemove}
        />
      )}
    </li>
  );
}

/** The avatar-and-name half of a row, identical for the owner and everyone else. */
function PersonIdentity({ name, email, image, displayName }: PersonIdentityProps) {
  return (
    <>
      {/* `alt=""` because the name sits right beside it — a screen reader
          announcing the picture too would just read the person twice. */}
      <Avatar size="sm">
        {image && <AvatarImage src={image} alt="" />}
        <AvatarFallback>{toInitials(name, email)}</AvatarFallback>
      </Avatar>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">{displayName}</span>
        {name && email && <span className="truncate text-xs text-muted-foreground">{email}</span>}
      </span>
    </>
  );
}
