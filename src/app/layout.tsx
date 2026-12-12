import "./globals.css";

import { SignOutListener } from "@/components/auth/sign-out-listener";
import { Toaster } from "@/components/ui/toast";
import { env } from "@/shared/infra/env";
import { buildVersionMetadata } from "@/shared/lib/version";

import { fontVariables } from "./fonts";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

const description =
  "Assemble a system from typed blocks, then run traffic through it and watch what saturates.";

/**
 * Where the preview's absolute URLs are built from.
 *
 * Unset is local development, which is the only place the host is knowable
 * without being told. scope-discover has why this matters at
 * all: a link is how a stranger arrives, and the preview is what decides
 * whether they follow it.
 */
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
    <html lang="en" className={fontVariables}>
      <body>
        {children}
        <Toaster />
        <SignOutListener />
      </body>
    </html>
  );
}
