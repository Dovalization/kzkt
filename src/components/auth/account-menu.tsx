"use client";

import { useTransition } from "react";
import Link from "next/link";

import { ChevronDown, FolderOpen, LogOut, Plug, Target } from "lucide-react";

import { signOutOfAccount } from "@/app/actions";
import { sceneHref } from "@/app/scenes";
import { askWhetherSignedIn } from "@/components/auth/ask-whether-signed-in";
import {
  forgetKeysOnceWritten,
  openHomeAfterSignOut,
} from "@/components/auth/open-home-after-sign-out";
import { ActionMenu } from "@/components/ui/action-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { toInitials } from "@/shared/lib/initials";
import { announceSignOut, forgetAccountNames } from "@/workspace/storage/sign-out";

import type { ActionEntry } from "@/components/ui/action-menu";
import type { MenuHeadingText } from "@/components/ui/menu-entry";

/** How long the question about the session waits, so that the tab does not hold its keys for ever. */
const SESSION_ANSWER_LIMIT_MS = 5_000;

interface AccountMenuProps {
  name: string | null;
  email: string | null;
  image: string | null;
  /** The account's "My local designs", or `null` for an account with none. */
  workspaceId: string | null;
}

/**
 * Who you are, and the two things you can do about it.
 *
 * A client component so the menu can own its open state, handed plain strings
 * rather than the session — `AccountPanel` stays the only thing that reads it,
 * and nothing about a `User` crosses the boundary except what is drawn.
 *
 * `useTransition` for signing out, so the pending flag cannot fall out of step
 * with the work. The page loads `/` afresh once the action returns, so the reset only
 * matters on a failure path.
 */
export function AccountMenu({ name, email, image, workspaceId }: AccountMenuProps) {
  const [isSigningOut, startSignOut] = useTransition();

  const displayName = name ?? email ?? "Account";
  const initials = toInitials(name, email);

  const handleSignOut = () => {
    startSignOut(async () => {
      // Other tabs load the start page when they hear of it, so they hear only of a sign-out that
      // happened. This tab forgets its keys and names also when the server gave no answer.
      try {
        await signOutOfAccount();
      } catch (error) {
        // The server can have ended the session and lost only its answer, so it is asked once.
        // Where it says so, the sign-out is done.
        if (await askWhetherSignedIn(AbortSignal.timeout(SESSION_ANSWER_LIMIT_MS))) {
          await forgetKeysOnceWritten();
          forgetAccountNames(workspaceId);
          throw error;
        }
      }
      announceSignOut(workspaceId);
      // A full load, as every other tab does on sign-out. A client navigation kept this tab's
      // open store and its index of the account's local designs in memory.
      await openHomeAfterSignOut();
    });
  };

  const heading: MenuHeadingText =
    name === null ? { name: displayName } : { name, line: email ?? undefined };
  const placeEntries: ActionEntry[] = [
    { name: "Scenarios", icon: Target, render: <Link href={sceneHref.scenarios()} /> },
    { name: "Designs", icon: FolderOpen, render: <Link href={sceneHref.designs()} /> },
    { name: "Connections", icon: Plug, render: <Link href={sceneHref.connections()} /> },
  ];
  const signOutEntry: ActionEntry = {
    name: isSigningOut ? "Signing out…" : "Sign out",
    icon: LogOut,
    disabled: isSigningOut,
    onSelect: handleSignOut,
  };
  const trigger = (
    <Button variant="ghost" size="lg" className="gap-1 px-1" aria-label={`Account: ${displayName}`}>
      <Avatar>
        {image && <AvatarImage src={image} alt="" />}
        <AvatarFallback className="text-foreground">{initials}</AvatarFallback>
      </Avatar>
      <ChevronDown aria-hidden data-icon="inline-end" className="text-muted-foreground" />
    </Button>
  );

  return (
    <ActionMenu
      trigger={trigger}
      align="end"
      heading={heading}
      groups={[placeEntries, [signOutEntry]]}
    />
  );
}
