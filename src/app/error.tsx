"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

import type { ErrorInfo } from "next/error";

const whatAReloadDoes = (pathname: string): string => {
  if (pathname.startsWith(`${sceneHref.starters()}/`)) {
    return "Nothing on this board is saved, so a reload returns the starter to its start.";
  }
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

  useEffect(() => {
    console.error(error);
  }, [error]);

  const detail = error.message === "" ? error.name : `${error.name}: ${error.message}`;
  const reloadNote = whatAReloadDoes(pathname);
  const digest = "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className="container flex min-h-dvh flex-col justify-center gap-6 py-12">
      <div className="flex max-w-2xl flex-col gap-3">
        <h1 className="text-2xl font-medium">This page stopped on an error</h1>
        <p className="leading-relaxed text-muted-foreground">
          An error stopped this page before it could draw. The error below is what stopped it. On a
          board, the usual cause is a value that the solver cannot compute, most often the one you
          changed last.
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
