// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "@invook/ui/globals.css";
import { cn } from "@invook/ui/lib/utils";
import { ThemeProvider } from "@/components/theme-provider";

// Fonts are served from the Fontsource packages (OFL-1.1), so the build does not fetch
// from Google Fonts. Geist is the text face of the site and the app, Funnel Display the
// headline face (ADR 0044), and Geist Mono the code face.
const fontSans = localFont({
  src: "../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  variable: "--font-sans",
  weight: "100 900",
  display: "swap",
});
const fontTitle = localFont({
  src: "../node_modules/@fontsource-variable/funnel-display/files/funnel-display-latin-wght-normal.woff2",
  variable: "--font-title",
  weight: "300 800",
  display: "swap",
});
const fontMono = localFont({
  src: "../node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2",
  variable: "--font-mono",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Invook: the rough-cut editor for talking-head video",
    template: "%s · Invook",
  },
  description:
    "Upload your takes and Invook cuts every silence, filler word and retake. Fine-tune the cut on a timeline and export in the shape you shot.",
};

// viewport-fit=cover lets the phone tab bar sit above the home indicator via safe-area insets.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "antialiased",
        fontSans.variable,
        fontMono.variable,
        fontTitle.variable,
        "font-sans",
      )}
    >
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
