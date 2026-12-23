"use client";

import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { ConnectionLink, useReturnAddress } from "@/components/git-provider/connection-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { cn } from "@/shared/utils/cn";

import type { Repository } from "@/git-provider/repository";
import type { AppError, AppErrorAction } from "@/shared/errors/app-error";
import type { ReactNode } from "react";

interface FailureActionProps {
  error: AppError;
  /** The repository that the step was for. Nothing where the step was in this browser alone. */
  repository?: Repository | undefined;
  /** The page that this control is on shows that repository already. */
  isOnRepositoryPage?: boolean;
  /** The steps that only this place can take, by the name of the step. */
  controls?: Partial<Record<AppErrorAction, ReactNode>>;
  /** Called when a person leaves the app for a step at the Git provider. */
  onLeave?: (() => void) | undefined;
}

const LINK_CLASS = cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0");

const listRepositoryControls = (
  { gitProvider, host, projectPath }: Repository,
  { error, isOnRepositoryPage, onLeave }: FailureActionProps,
): Partial<Record<AppErrorAction, ReactNode>> => {
  const name = GIT_PROVIDER_NAME[gitProvider];
  const repositoryHref = sceneHref.repository(host, projectPath);
  const isFirstConnection = error.code === "not-connected";

  return {
    reconnect: (
      <ConnectionLink
        action={{ kind: "connect", gitProvider, host }}
        className={LINK_CLASS}
        onClick={onLeave}
      >
        {isFirstConnection ? "Connect" : "Reconnect"} {name}
      </ConnectionLink>
    ),
    // GitLab has no list of repositories to add to: a role on the project decides.
    ...(gitProvider === "github" && {
      "add-repositories": (
        <ConnectionLink
          action={{ kind: "choose-repositories", gitProvider, host }}
          className={LINK_CLASS}
          onClick={onLeave}
        >
          Add repositories
        </ConnectionLink>
      ),
    }),
    ...(!isOnRepositoryPage && {
      "open-repository": (
        <Link href={repositoryHref} className={LINK_CLASS}>
          Open repository
        </Link>
      ),
    }),
    "open-on-git-provider": (
      <a
        href={`https://${host}/${projectPath}`}
        target="_blank"
        rel="noreferrer"
        className={LINK_CLASS}
      >
        Open on {name}
      </a>
    ),
  };
};

/**
 * The control for the step that an error offers, beside its message. The first step that this place
 * can take is the one. "Try again" is not among them: the button of the window does it.
 */
export function FailureAction(props: FailureActionProps) {
  const { error, repository } = props;
  const signInHref = sceneHref.signIn(useReturnAddress());
  const allControls: Partial<Record<AppErrorAction, ReactNode>> = {
    "sign-in": (
      <Link href={signInHref} className={LINK_CLASS}>
        Sign in
      </Link>
    ),
    reload: (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          window.location.reload();
        }}
      >
        Reload
      </Button>
    ),
    ...(repository && listRepositoryControls(repository, props)),
    ...props.controls,
  };
  // The window's own button is the way out, so nothing stands in the message.
  if (error.actions[0] === "retry") return null;

  const action = error.actions.find((each) => allControls[each] !== undefined);
  return action === undefined ? null : allControls[action];
}
