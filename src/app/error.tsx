"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { unstable_isUnrecognizedActionError, usePathname, useRouter } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { Button, buttonVariants } from "@/components/ui/button";
import { claimReloadInThisPage, requestReloadForUpdate } from "@/shared/infra/app-update";
import { cn } from "@/shared/utils/cn";

import type { ErrorInfo } from "next/error";

const whatAReloadDoes = (pathname: string): string => {
  if (
    pathname.startsWith(`${sceneHref.designs()}/`) ||
    pathname.startsWith(`${sceneHref.scenarios()}/`)
  ) {
    return "Your edits are saved as you make them. If the last one caused the error, a reload stops here again until that value changes.";
  }
  return "A reload tries the page again.";
};

export default function ErrorPage({ error, unstable_retry }: ErrorInfo) {
  const pathname = usePathname();
  const router = useRouter();
  const isAppUpdated: boolean = unstable_isUnrecognizedActionError(error);
  // The claim holds for the whole page load, so a second render gets the same answer.
  const [isReloadClaimed] = useState(() => isAppUpdated && claimReloadInThisPage());

  useEffect(() => {
    console.error(error);
    if (isReloadClaimed) void requestReloadForUpdate();
  }, [error, isReloadClaimed]);

  if (isAppUpdated) return isReloadClaimed ? <ReloadingPage /> : <AppUpdatedPage />;

  const detail = error.message === "" ? error.name : `${error.name}: ${error.message}`;
  const reloadNote = whatAReloadDoes(pathname);
  const digest = "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className="container flex min-h-dvh flex-col justify-center gap-6 py-12">
      <div className="flex max-w-2xl flex-col gap-3">
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="leading-relaxed text-muted-foreground">
          The app ran into an error. If you were editing a design, the last value you changed is
          most likely the cause. The details below help if you report the problem.
        </p>
      </div>

      <pre className="max-w-2xl overflow-x-auto rounded-md border border-border bg-card p-4 font-mono text-sm whitespace-pre-wrap">
        {detail}
        {digest === undefined ? "" : `\nReference: ${digest}`}
      </pre>

      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{reloadNote}</p>

      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            unstable_retry();
          }}
        >
          Try again
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload the page
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            router.back();
          }}
        >
          Go back
        </Button>
        <Link href={sceneHref.menu()} className={cn(buttonVariants({ variant: "ghost" }))}>
          Home
        </Link>
      </div>
    </main>
  );
}

/** The reload for an update is on its way, and the page after it says why. */
function ReloadingPage() {
  return (
    <main className="container flex min-h-dvh items-center justify-center">
      <p role="status" className="text-sm text-muted-foreground">
        Reloading…
      </p>
    </main>
  );
}

/** The page reloaded for an update a moment ago and failed again, or it cannot reload by itself. */
function AppUpdatedPage() {
  const homeHref = sceneHref.menu();

  return (
    <main className="container flex min-h-dvh flex-col justify-center gap-6 py-12">
      <div className="flex max-w-2xl flex-col gap-3">
        <h1 className="text-2xl font-semibold">KZKT was updated</h1>
        <p className="leading-relaxed text-muted-foreground">
          KZKT was updated while this page was open. Reload to continue. Your edits are saved as you
          make them.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload the page
        </Button>
        <Link href={homeHref} className={cn(buttonVariants({ variant: "ghost" }))}>
          Home
        </Link>
      </div>
    </main>
  );
}
