import { readSessionStore } from "@/app/designs/session-store";
import { AccountPanel } from "@/components/auth/account-panel";
import { PageShell } from "@/components/ui/page-shell";
import { PageNotFound } from "@/components/workspace/page-not-found";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found",
};

/** The page that a `notFound()` reaches. */
export default async function NotFound() {
  const { kind } = await readSessionStore();
  return (
    <PageShell account={<AccountPanel />}>
      <div className="flex flex-1 flex-col justify-center">
        <PageNotFound session={kind} />
      </div>
    </PageShell>
  );
}
