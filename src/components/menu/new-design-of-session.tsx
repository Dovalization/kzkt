import Link from "next/link";

import { FilePlus } from "lucide-react";

import { buildGitProviderOffers } from "@/app/designs/git-provider-offers";
import { sceneHref } from "@/app/scenes";
import { Button, buttonVariants } from "@/components/ui/button";
import { NewDesign } from "@/components/workspace/new-design";
import { readCurrentConnections } from "@/git-provider/storage/connections";
import { cn } from "@/shared/utils/cn";
import { hasOwnAddress } from "@/workspace/local-store";

import type { SessionStore } from "@/app/designs/session-store";

interface NewDesignOfSessionProps {
  session: SessionStore;
  entry: "button" | "address";
  initialTitle?: string | undefined;
}

/** "New design" for whoever reads the page. A visitor has one place, and no Git provider. */
export async function NewDesignOfSession({
  session,
  entry,
  initialTitle,
}: NewDesignOfSessionProps) {
  const { kind, store, author } = session;
  // An account with no address cannot keep a design, and `/designs/new` says why.
  if (!hasOwnAddress(store)) {
    const newDesignHref = sceneHref.newDesign();
    return (
      <Link href={newDesignHref} className={cn(buttonVariants())}>
        <FilePlus aria-hidden data-icon="inline-start" />
        New design
      </Link>
    );
  }
  const gitProviders =
    kind === "account" ? buildGitProviderOffers(await readCurrentConnections()) : [];
  const trigger = <Button />;

  return (
    <NewDesign
      store={store}
      author={author}
      gitProviders={gitProviders}
      trigger={trigger}
      entry={entry}
      initialTitle={initialTitle}
    />
  );
}
