import Link from "next/link";
import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { DesignList } from "@/components/designs/design-list";
import { NewDesignButton } from "@/components/designs/new-design-button";
import { currentUser } from "@/shared/infra/auth";
import { listDesigns } from "@/storage/design/designs";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Designs",
};

export default async function DesignsPage() {
  const user = await currentUser();
  // `proxy.ts` already redirects an unauthenticated visitor before this
  // renders. This guards a narrower gap: `User.id` is optional on Auth.js's
  // own type, and nothing here augments it.
  if (!user?.id) redirect("/sign-in");

  // Scoped by the session id here, and again inside every query — the page
  // never receives an id from the URL to look up, so there is nothing to forge.
  const designs = await listDesigns(user.id);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-medium">Designs</h1>
        <NewDesignButton
          workspaceId={user.id}
          author={{
            name: user.name ?? "KZKT user",
            email: user.email ?? "noreply@kzkt.dev",
          }}
        />
      </div>

      <DesignList designs={designs} />

      <Link
        href={sceneHref.menu()}
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        Back to the canvas
      </Link>
    </main>
  );
}
