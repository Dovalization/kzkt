import "./globals.css";

import { Toaster } from "@/components/ui/toast";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

const description =
  "Assemble a system from typed blocks, then run traffic through it and watch what saturates.";

export const metadata: Metadata = {
  title: {
    default: "System Design Canvas",
    template: "%s · System Design Canvas",
  },
  description,
  applicationName: "System Design Canvas",
  authors: [{ name: "Guilherme Doval" }],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0c0e1a",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
