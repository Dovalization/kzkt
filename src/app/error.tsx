"use client";

import { useEffect, useState } from "react";
import { unstable_isUnrecognizedActionError, usePathname } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { PageLink, PageMessage } from "@/components/ui/page-message";
import { AppFailure } from "@/shared/errors/app-failure";
import { buildReportUrl, toRoutePattern } from "@/shared/errors/report-url";
import { toAppError } from "@/shared/errors/to-app-error";
import { claimReloadInThisPage, requestReloadForUpdate } from "@/shared/infra/app-update";
import { readPageVersion } from "@/shared/lib/version";

import type { AppError } from "@/shared/errors/app-error";
import type { ErrorInfo } from "next/error";
import type { ReactNode } from "react";

const TITLE = "Something went wrong";
const PAGE_CLASS = "flex min-h-dvh flex-col items-center justify-center";

const handleReload = () => {
  window.location.reload();
};

/** A page with a design on it, where each edit is written as it is made. */
const isDesignPage = (pathname: string): boolean =>
  [sceneHref.designs(), sceneHref.scenarios()].some((base) => pathname.startsWith(`${base}/`));

/** An error on the server has no message in production, only the number that its log has too. */
const readServerReference = (error: unknown): string | undefined => {
  const digest = typeof error === "object" && error !== null && "digest" in error && error.digest;
  return typeof digest === "string" ? digest : undefined;
};

const toPageError = (error: unknown, reference: string | undefined): AppError =>
  reference === undefined
    ? toAppError(error)
    : {
        ...toAppError(new AppFailure("server-error")),
        response: `Reference: ${reference}`,
      };

export default function ErrorPage({ error }: ErrorInfo) {
  const isAppUpdated: boolean = unstable_isUnrecognizedActionError(error);
  // The claim holds for the whole page load, so a second render gets the same answer.
  const [isReloadClaimed] = useState(() => isAppUpdated && claimReloadInThisPage());

  useEffect(() => {
    console.error(error);
    if (isReloadClaimed) void requestReloadForUpdate();
  }, [error, isReloadClaimed]);

  if (!isAppUpdated) return <BrokenPage error={error} />;
  return isReloadClaimed ? <ReloadingPage /> : <NewVersionPage />;
}

const RELOAD_BUTTON = <Button onClick={handleReload}>Reload</Button>;

function HomeLink() {
  const homeHref = sceneHref.menu();
  return <PageLink href={homeHref}>Home</PageLink>;
}

function BrokenPage({ error }: { error: unknown }) {
  const pathname = usePathname();
  const reference = readServerReference(error);
  const appError = toPageError(error, reference);
  const errorType = error instanceof Error && reference === undefined ? error.name : undefined;

  const handleReport = () => {
    const url = buildReportUrl({
      title: TITLE,
      error: appError,
      errorType,
      reference,
      version: readPageVersion(),
      browser: navigator.userAgent,
      route: toRoutePattern(pathname),
    });
    window.open(url, "_blank", "noopener,noreferrer");
  };
  const actions: ReactNode = (
    <>
      <HomeLink />
      <Button variant="outline" onClick={handleReport}>
        Report it
      </Button>
      {RELOAD_BUTTON}
    </>
  );

  return (
    <main className={PAGE_CLASS}>
      <PageMessage title={TITLE} fault="node" error={appError} actions={actions}>
        <p>
          {isDesignPage(pathname)
            ? "Your edits are saved as you make them."
            : "This page could not be shown."}
        </p>
        <p>Reload the page, or report the problem if it comes back.</p>
      </PageMessage>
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
function NewVersionPage() {
  const actions: ReactNode = (
    <>
      <HomeLink />
      {RELOAD_BUTTON}
    </>
  );

  return (
    <main className={PAGE_CLASS}>
      <PageMessage title="There is a new version" fault="node" actions={actions}>
        <p>Your edits are saved as you make them.</p>
        <p>Reload the page to continue.</p>
      </PageMessage>
    </main>
  );
}
