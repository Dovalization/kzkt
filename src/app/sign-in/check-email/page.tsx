import Link from "next/link";

import { MailCheck } from "lucide-react";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Check your email",
};

/**
 * Where Auth.js lands after a magic link is sent — `pages.verifyRequest` in
 * `auth.config.ts`.
 *
 * The address is not repeated back here. Auth.js redirects to this route
 * without it, and putting it in the URL to have something to print would leak
 * an email address into browser history and any referrer for no gain.
 */
export default function CheckEmailPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-2">
        <MailCheck aria-hidden className="size-6 text-muted-foreground" />
        <h1 className="text-xl font-medium">Check your email</h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          We sent you a sign-in link. It works once, and expires shortly.
        </p>
      </div>

      <Link
        href="/sign-in"
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        Back to sign in
      </Link>
    </main>
  );
}
