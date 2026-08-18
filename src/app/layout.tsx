import "./globals.css";

import { Toaster } from "@/components/ui/toast";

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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
