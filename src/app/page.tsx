import Image from "next/image";
import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { DovalLogo } from "@/components/landing/doval-logo";
import { buildLandingExample, EXAMPLE_ID } from "@/components/landing/landing-example";
import { LandingScroll } from "@/components/landing/landing-scroll";
import { LATEST_START_MS, OPENING_DECISION_SCRIPT } from "@/components/landing/opening-decision";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

const REPOSITORY_URL = "https://github.com/Dovalization/kzkt";
const KNOWN_ERRORS_URL = `${REPOSITORY_URL}/blob/main/docs/reference/MODEL.md#102-the-strongest-check-of-each-figure`;
const AUTHOR_URL = "https://doval.dev";
const AUTHOR_GITHUB_URL = "https://github.com/Dovalization";
const LARGE_BUTTON = cn(buttonVariants({ size: "lg" }), "h-10 px-5 text-base");
const LARGE_OUTLINE_BUTTON = cn(
  buttonVariants({ variant: "outline", size: "lg" }),
  "h-10 px-5 text-base",
);
const QUESTION_LINK =
  "whitespace-nowrap text-foreground underline underline-offset-4 decoration-muted-foreground/50";
/**
 * The cover the opening plays in. It shows only when the decision script set the attribute, so a
 * user with no script, with reduced motion or who has seen it gets the page at once. The page
 * under it is not drawn until the film reaches it, and both fall back by themselves if the film
 * never starts.
 */
const OPENING_COVER_CSS = `@keyframes landing-cover-out{to{opacity:0;visibility:hidden}}[data-landing=opening]{display:none}html[data-opening] [data-landing=opening]{display:block;position:fixed;inset:0;z-index:50;background:var(--canvas-field);animation:landing-cover-out .4s ${LATEST_START_MS}ms forwards}@keyframes landing-page-in{to{visibility:visible}}html[data-opening]:not([data-opening-page]) [data-landing=page]{visibility:hidden;animation:landing-page-in 0s ${LATEST_START_MS}ms forwards}html[data-opening-film]:not([data-opening-page]) [data-landing=page]{animation:none}`;

/** With no script nothing moves the header in, so its bar and its button stand from the start. */
const NO_SCRIPT_HEADER_CSS =
  "[data-landing=header-ground],[data-landing=header-start]{opacity:1;visibility:visible}";

export default function LandingPage() {
  const example = buildLandingExample();
  const startHref = sceneHref.newDesign();
  const exampleHref = sceneHref.newDesign(EXAMPLE_ID);
  const menuHref = sceneHref.menu();

  const hero = (
    <div className="flex flex-col items-center gap-4 px-5 pt-24 pb-6 text-center [@media(max-height:820px)]:gap-3 [@media(max-height:820px)]:pt-16">
      <div className="h-10 w-[172px]">
        <Link
          href="/"
          data-landing="logo"
          className="top-0 left-0 z-30 block origin-top-left rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Image
            src="/brand/kzkt-wordmark-on-dark.svg"
            alt="KZKT"
            width={172}
            height={40}
            priority
            className="block"
          />
        </Link>
      </div>
      <h1 className="mt-4 text-5xl font-semibold tracking-tight min-[760px]:text-6xl">
        What breaks first?
      </h1>
      <p className="max-w-[33em] text-lg text-balance text-muted-foreground min-[760px]:text-xl">
        Design your system&apos;s architecture and run it, right in your browser. Turn up the
        traffic and see what fails, why, and how to fix it.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link href={startHref} className={LARGE_BUTTON}>
          Start a design
        </Link>
        <Link href={exampleHref} className={LARGE_OUTLINE_BUTTON}>
          Open this example
        </Link>
      </div>
      <p className="text-sm text-muted-foreground">
        No account needed <span aria-hidden>·</span>{" "}
        <a href={REPOSITORY_URL} className="underline decoration-dotted underline-offset-4">
          Open source
        </a>
      </p>
    </div>
  );

  const ending = (
    <>
      <div className="mx-auto flex w-[min(1080px,calc(100%-48px))] flex-1 flex-col justify-center py-24 text-center">
        <h2 className="text-4xl font-semibold tracking-tight text-balance min-[760px]:text-5xl">
          What breaks first in yours?
        </h2>
        <p className="mx-auto mt-4 text-xl text-muted-foreground">
          Draw it, or bring your Kubernetes manifests or a trace.
          <br className="hidden min-[760px]:inline" /> No account needed.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href={startHref} className={LARGE_BUTTON}>
            Start a design
          </Link>
          <Link href={exampleHref} className={LARGE_OUTLINE_BUTTON}>
            Open this example
          </Link>
        </div>
        <div className="mt-16 grid gap-9 text-left min-[760px]:grid-cols-3">
          <div>
            <h3 className="text-xl font-semibold">How accurate is it?</h3>
            <p className="mt-2 text-muted-foreground">
              It is checked against our own simulation, not against real systems. The known errors
              that matter most are{" "}
              <a href={KNOWN_ERRORS_URL} className={QUESTION_LINK}>
                on one page
              </a>
              , with how far off each one is.
            </p>
          </div>
          <div>
            <h3 className="text-xl font-semibold">How was it built?</h3>
            <p className="mt-2 text-muted-foreground">
              The decisions, the measurements and the dead ends are{" "}
              <a href={REPOSITORY_URL} className={QUESTION_LINK}>
                in the repository
              </a>
              .
            </p>
          </div>
          <div>
            <h3 className="text-xl font-semibold">Who built it?</h3>
            <div className="mt-3 flex items-center gap-5 text-sm text-muted-foreground">
              <a href={AUTHOR_URL} aria-label="doval.dev" className="text-foreground">
                <DovalLogo className="block h-auto w-[190px]" />
              </a>
              <a href={AUTHOR_GITHUB_URL} className={QUESTION_LINK}>
                GitHub
              </a>
            </div>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: OPENING_DECISION_SCRIPT }} />
      <style>{OPENING_COVER_CSS}</style>
      <noscript dangerouslySetInnerHTML={{ __html: `<style>${NO_SCRIPT_HEADER_CSS}</style>` }} />
      <div data-landing="opening" aria-hidden />
      <div data-landing="page" className="relative min-h-dvh overflow-x-clip bg-(--canvas-field)">
        <header
          data-landing="header"
          className="fixed inset-x-0 top-0 z-20 flex h-14 items-center justify-between px-[max(24px,calc((100vw-1280px)/2))]"
        >
          <div
            data-landing="header-ground"
            aria-hidden
            className="absolute inset-0 -z-10 border-b border-border bg-[var(--landing-ground,var(--canvas-field))] opacity-0"
          />
          <span data-landing="header-logo" aria-hidden className="block h-5 w-[86px]" />
          <div className="flex items-center gap-5">
            <Link
              href={startHref}
              data-landing="header-start"
              className={cn(
                buttonVariants({ size: "sm" }),
                "invisible opacity-0 transition-colors",
              )}
            >
              Start a design
            </Link>
            <Link
              href={menuHref}
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Your designs
            </Link>
          </div>
        </header>
        <main>
          <LandingScroll example={example} hero={hero} ending={ending} />
        </main>
      </div>
    </>
  );
}
