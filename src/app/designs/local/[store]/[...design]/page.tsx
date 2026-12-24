// Imported for its side effect: evaluating the module validates every registry
// document, so a malformed one fails during prerender rather than lazily at the
// first solve.
import "kzkt/registry/loader";

import { notFound } from "next/navigation";

import { z } from "zod";

import { requireSessionStore, requireStoreRoute } from "@/app/designs/session-store";
import { AccountPanel } from "@/components/auth/account-panel";
import { LocalDesign } from "@/components/workspace/local-design";
import { decodeAddressSegments, isNamedSegment } from "@/git-provider/repository";
import { hasOwnAddress } from "@/workspace/local-store";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Design",
};

/** The design is path segments, because a name can nest. */
const Params = z.object({
  store: z.string().min(1),
  design: z.array(z.string().min(1)).min(1),
});

interface LocalDesignPageProps {
  params: Promise<z.input<typeof Params>>;
}

export default async function LocalDesignPage({ params }: LocalDesignPageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  // Read as it came and decoded, so that neither form of a segment can hold a part that is not a name.
  const isNamedDesign = parsed.data.design.every((segment) => {
    const decoded = decodeAddressSegments([segment])?.[0] ?? segment;
    return isNamedSegment(segment) && isNamedSegment(decoded);
  });
  if (!isNamedDesign) notFound();

  const design = parsed.data.design.join("/");
  const { store, author } = await requireStoreRoute(parsed.data.store, design);
  const session = await requireSessionStore();
  const hasAccountStore = session.kind === "account" && hasOwnAddress(session.store);
  const accountStore = hasAccountStore ? session.store : undefined;

  return (
    <LocalDesign
      workspaceId={store.workspaceId}
      design={design}
      author={author}
      accountStore={accountStore}
      account={<AccountPanel />}
    />
  );
}
