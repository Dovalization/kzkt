import "./globals.css";

import { Martian_Mono, Schibsted_Grotesk } from "next/font/google";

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

/*
 * Schibsted Grotesk carries the words a person wrote; Martian Mono carries
 * everything the system produced -- every figure, the wordmark, and the whole
 * canvas. Two families, which is the cap.
 *
 * `display: "block"` rather than the usual `swap`, because the canvas is not a
 * DOM text node it can re-flow. Pixi measures a string once and caches the
 * metrics against the font NAME, never against whether that font had loaded --
 * so a swap mid-session leaves every node card sized to the fallback with the
 * real glyphs inside it. `createBoardView` waits for `document.fonts.ready`
 * before it builds anything, and blocking here is what makes that wait short.
 *
 * Weights are declared rather than left to the variable range: the canvas is
 * the only consumer of 700, and a weight no DOM node requests is a weight
 * `document.fonts.ready` will happily resolve without.
 */
const sans = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "block",
  variable: "--font-sans-loaded",
});

const mono = Martian_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "block",
  variable: "--font-mono-loaded",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0c0e1a",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
