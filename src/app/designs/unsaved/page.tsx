import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { UnsavedDesignList } from "@/components/designs/unsaved-design-list";
import { PageHeading, PageShell } from "@/components/ui/page-shell";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Designs in this tab",
};

/** Public (ADR-046). With nothing in the tab it is still this page, and never a redirect. */
export default function UnsavedDesignsPage() {
  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        back={{ href: sceneHref.menu(), label: "Home" }}
        title="Designs in this tab"
        lede="This tab keeps these designs until it closes. Sign in to keep a design, or download it."
      />
      <UnsavedDesignList />
    </PageShell>
  );
}
