"use client";

import { useTransition } from "react";
import Link from "next/link";

import { FolderOpen, LogOut, Target } from "lucide-react";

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

interface AccountMenuProps {
  name: string | null;
  email: string | null;
  image: string | null;
}

/**
 * The initials the avatar falls back to when there is no picture, or while one
 * is still loading. Two at most: "Guilherme Doval" is GD, a single-word name
 * is its first letter, and an email is the first letter of the local part.
 */
function initialsFrom(name: string | null, email: string | null): string {
  const source = name?.trim() ?? email?.split("@")[0] ?? "";
  const words = source.split(/[\s._-]+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word[0] ?? "");
  return initials.join("").toUpperCase() || "?";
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
  const initials = initialsFrom(name, email);

  const handleSignOut = () => {
    startSignOut(async () => {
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

        <DropdownMenuSeparator />

        <DropdownMenuItem disabled={isSigningOut} onClick={handleSignOut}>
          <LogOut aria-hidden />
          {isSigningOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
