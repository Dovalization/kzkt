import "./globals.css";

import { AppUpdateListener } from "@/components/app-update-listener";
import { SignOutListener } from "@/components/auth/sign-out-listener";
import { ConnectNoticeListener } from "@/components/git-provider/connect-notice-listener";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { env } from "@/shared/infra/env";
import { HAS_DESIGNS_SCRIPT } from "@/shared/lib/has-designs";
import { buildVersionMetadata } from "@/shared/lib/version";

import { fontVariables } from "./fonts";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

const description =
  "How much traffic can your system take? Build it on a board, turn the traffic up, and see what breaks first.";

const origin = env.AUTH_URL ?? "http://localhost:3000";

/**
 * `openGraph` and `twitter` carry no title or description of their own — Next
 * resolves both from the fields above, and a second copy is a second thing to
 * keep in step. The picture itself is `opengraph-image.jpg` beside this file,
 * which the App Router finds by name and sizes by reading.
 */
export const metadata: Metadata = {
  metadataBase: new URL(origin),
  title: {
    default: "KZKT",
    template: "%s · KZKT",
  },
  description,
  applicationName: "KZKT",
  authors: [{ name: "Guilherme Doval" }],
  openGraph: {
    type: "website",
    siteName: "KZKT",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
  },
  ...buildVersionMetadata(env.VERCEL_GIT_COMMIT_SHA),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0c0e1a",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script in the head marks this element before React reads it.
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HAS_DESIGNS_SCRIPT }} />
      </head>
      <body>
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster />
        <SignOutListener />
        <AppUpdateListener />
        <ConnectNoticeListener />
      </body>
    </html>
  );
}
