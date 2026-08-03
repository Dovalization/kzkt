import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { DesignList } from "@/components/designs/design-list";
import { NewDesignButton } from "@/components/designs/new-design-button";
import { listDesigns } from "@/lib/designs";
import { isAuthConfigured } from "@/lib/env";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Designs",
};

export default async function DesignsPage() {
  if (!isAuthConfigured) redirect("/");

  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  // Scoped by the session id here, and again inside every query — the page
  // never receives an id from the URL to look up, so there is nothing to forge.
  const designs = await listDesigns(session.user.id);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-medium">Designs</h1>
        <NewDesignButton />
      </div>

      <DesignList designs={designs} />

      <Link href="/" className="text-base text-muted-foreground underline-offset-4 hover:underline">
        Back to the canvas
      </Link>
    </main>
  );
}
