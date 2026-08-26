"use client";

import { useTransition } from "react";
import Link from "next/link";

import { FolderOpen, GitBranch, LogOut, Plug, Target } from "lucide-react";

import { signOutOfAccount } from "@/app/actions";
import { sceneHref } from "@/app/scenes";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toInitials } from "@/shared/lib/initials";

interface AccountMenuProps {
  name: string | null;
  email: string | null;
  image: string | null;
}

/**
 * Who you are, and the two things you can do about it.
 *
 * A client component so the menu can own its open state, handed plain strings
 * rather than the session — `AccountPanel` stays the only thing that reads it,
 * and nothing about a `User` crosses the boundary except what is drawn.
 *
 * `useTransition` for signing out, so the pending flag cannot fall out of step
 * with the work. The action redirects rather than returning, so the reset only
 * matters on a failure path.
 */
export function AccountMenu({ name, email, image }: AccountMenuProps) {
  const [isSigningOut, startSignOut] = useTransition();

  const displayName = name ?? email ?? "Account";
  const initials = toInitials(name, email);

  const handleSignOut = () => {
    startSignOut(async () => {
      // Before the action, not after: it redirects, so anything queued behind
      // it may never run. Other tabs are signed out the moment the cookie goes
      // either way, so telling them a beat early is the honest order.
      await signOutOfAccount();
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={`Account: ${displayName}`} />}
      >
        <Avatar size="sm">
          {image && <AvatarImage src={image} alt="" />}
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={8} className="w-56">
        <div className="flex flex-col gap-0.5 px-1.5 py-1.5">
          <span className="truncate text-sm text-foreground">{displayName}</span>
          {email && name && <span className="truncate text-xs text-muted-foreground">{email}</span>}
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuItem render={<Link href={sceneHref.designs()} />}>
          <FolderOpen aria-hidden />
          Designs
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={sceneHref.scenarios()} />}>
          <Target aria-hidden />
          Scenarios
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={sceneHref.workspace()} />}>
          Workspace
        </DropdownMenuItem>

        <DropdownMenuItem render={<Link href={sceneHref.repositories()} />}>
          <GitBranch aria-hidden />
          Repositories
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={sceneHref.connections()} />}>
          <Plug aria-hidden />
          Connections
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem disabled={isSigningOut} onClick={handleSignOut}>
          <LogOut aria-hidden />
          {isSigningOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
