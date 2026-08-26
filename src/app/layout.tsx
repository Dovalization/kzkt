import "./globals.css";

import { Toaster } from "@/components/ui/toast";
import { RekeyStores } from "@/components/workspace/rekey-stores";
import { auth } from "@/shared/infra/auth";

import { fontVariables } from "./fonts";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

const description =
  "Assemble a system from typed blocks, then run traffic through it and watch what saturates.";

export const metadata: Metadata = {
  title: {
    default: "KZKT",
    template: "%s · KZKT",
  },
  description,
  applicationName: "KZKT",
  authors: [{ name: "Guilherme Doval" }],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0c0e1a",
};

/**
 * `async` for one reason, and it is temporary: `RekeyStores`.
 *
 * Phase 36 changed what `session.user.id` means, and this browser's stores are
 * named after it — so a session minted before that carries both ids and the
 * copier runs once, before any page reads a workspace under the new name. It
 * is here rather than on a page because every page is a reader.
 *
 * It renders nothing when there is nothing to move, and it goes with
 * `legacyUserId`. `docs/MILESTONE-36.md`
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  const legacyUserId = session?.legacyUserId;
  const accountId = session?.user?.id;

  return (
    <html lang="en" className={fontVariables}>
      <body>
        {legacyUserId !== undefined && accountId !== undefined && (
          <RekeyStores legacyUserId={legacyUserId} accountId={accountId} />
        )}
        {children}
        <Toaster />
      </body>
    </html>
  );
}
