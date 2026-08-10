"use client";

import { useState, useTransition } from "react";

import { Globe, Lock, Share2, Users, X } from "lucide-react";

import { inviteCollaborator, removeCollaborator, setDesignVisibility } from "@/app/designs/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { FieldSelect } from "./inspector/field-select";

import type { KeyboardEvent } from "react";

type Role = "viewer" | "editor";
type Visibility = "private" | "restricted" | "public";

export interface ShareCollaborator {
  userId: string;
  role: Role;
  name: string | null;
  email: string | null;
}

interface SharePanelProps {
  designId: string;
  visibility: Visibility;
  publicRole: Role | null;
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

const VISIBILITY_OPTIONS: VisibilityOption[] = [
  { value: "private", label: "Private", description: "Only you can open this design." },
  {
    value: "restricted",
    label: "Restricted",
    description: "You and the people invited below can open this design.",
  },
  { value: "public", label: "Public", description: "Anyone with the link can open this design." },
];

const VISIBILITY_ICON: Record<Visibility, typeof Lock> = {
  private: Lock,
  restricted: Users,
  public: Globe,
};

const nameOf = (collaborator: ShareCollaborator): string =>
  collaborator.name ?? collaborator.email ?? collaborator.userId;

/**
 * Sharing, on the design it's about — Popover convention, matching
 * `traffic-control.tsx`/`findings-summary.tsx`.
 *
 * Only ever mounted for an owner or editor (`[id]/page.tsx` computes the
 * role and passes `undefined` for a viewer, per `Workspace`'s `empty:hidden`
 * slot) — the Server Actions this calls enforce the same gate again, but a
 * viewer never sees a form for actions that would just fail.
 *
 * Local state is optimistic rather than re-fetched: `revalidatePath` in the
 * actions invalidates the route for the *next* navigation, not this
 * already-mounted popover, so every mutation updates its own list/visibility
 * state directly off the action's result instead of waiting on a refresh
 * that would never arrive while this stays open.
 */
export function SharePanel({
  designId,
  visibility,
  publicRole,
  collaborators: initialCollaborators,
}: SharePanelProps) {
  const [visibilityState, setVisibilityState] = useState<Visibility>(visibility);
  const [publicRoleState, setPublicRoleState] = useState<Role>(publicRole ?? "viewer");
  const [collaborators, setCollaborators] = useState(initialCollaborators);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("viewer");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const onInvite = () => {
    const trimmed = email.trim();
    if (!trimmed) return;
    setError(null);

    startTransition(async () => {
      const result = await inviteCollaborator(designId, trimmed, inviteRole);
      if (!result.success) {
        setError(result.message);
        return;
      }
      setCollaborators((current) => [
        ...current.filter((collaborator) => collaborator.userId !== result.data.userId),
        { userId: result.data.userId, role: inviteRole, name: null, email: trimmed },
      ]);
      setEmail("");
    });
  };

  const onRemove = (userId: string) => {
    setError(null);
    startTransition(async () => {
      const result = await removeCollaborator(designId, userId);
      if (!result.success) {
        setError(result.message);
        return;
      }
      setCollaborators((current) =>
        current.filter((collaborator) => collaborator.userId !== userId),
      );
    });
  };

  const onVisibilityChange = (next: Visibility) => {
    setError(null);
    startTransition(async () => {
      const result = await setDesignVisibility(
        designId,
        next,
        next === "public" ? publicRoleState : undefined,
      );
      if (!result.success) {
        setError(result.message);
        return;
      }
      setVisibilityState(next);
    });
  };

  const onPublicRoleChange = (next: Role) => {
    setError(null);
    setPublicRoleState(next);
    startTransition(async () => {
      const result = await setDesignVisibility(designId, "public", next);
      if (!result.success) setError(result.message);
    });
  };

  const onEmailKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") onInvite();
  };

  const TriggerIcon = VISIBILITY_ICON[visibilityState];

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" className="gap-1.5" />}>
        <Share2 aria-hidden className="size-3.5" />
        Share
        <TriggerIcon aria-hidden className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>

      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="w-96 max-w-none flex-col gap-0 p-0"
      >
        <header className="border-b border-border px-4 py-2.5">
          <span className="text-sm text-foreground">Share this design</span>
        </header>

        <div className="flex flex-col gap-2 border-b border-border p-4">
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
            <Button
              size="sm"
              className="shrink-0"
              disabled={isPending || email.trim().length === 0}
              onClick={onInvite}
            >
              Invite
            </Button>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        {collaborators.length > 0 && (
          <ul className="flex max-h-48 flex-col overflow-y-auto border-b border-border">
            {collaborators.map((collaborator) => (
              <li key={collaborator.userId} className="flex items-center gap-2 px-4 py-2">
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                  {nameOf(collaborator)}
                </span>
                <Badge variant="outline">{collaborator.role}</Badge>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${nameOf(collaborator)}`}
                  onClick={() => {
                    onRemove(collaborator.userId);
                  }}
                >
                  <X aria-hidden className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <fieldset className="flex flex-col gap-3 p-4">
          <legend className="sr-only">Who can access this design</legend>
          {VISIBILITY_OPTIONS.map((option) => (
            <label key={option.value} className="flex items-start gap-2">
              <input
                type="radio"
                name="visibility"
                className="mt-1"
                checked={visibilityState === option.value}
                onChange={() => {
                  onVisibilityChange(option.value);
                }}
              />
              <span className="flex flex-col">
                <span className="text-sm text-foreground">{option.label}</span>
                <span className="text-sm text-muted-foreground">{option.description}</span>
              </span>
            </label>
          ))}

          {visibilityState === "public" && (
            <div className="ml-6 w-28">
              <FieldSelect
                value={publicRoleState}
                options={ROLE_OPTIONS}
                ariaLabel="Role for anyone with the link"
                onValueChange={(value) => {
                  onPublicRoleChange(value as Role);
                }}
              />
            </div>
          )}
        </fieldset>
      </PopoverContent>
    </Popover>
  );
}
