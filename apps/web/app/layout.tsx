// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "@invook/ui/globals.css";
import { cn } from "@invook/ui/lib/utils";
import { ThemeProvider } from "@/components/theme-provider";

// The preset's fonts, Inter and Geist Mono, are served from the Fontsource packages
// (OFL-1.1) so the build does not fetch from Google Fonts.
const fontSans = localFont({
  src: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  variable: "--font-sans",
  weight: "100 900",
  display: "swap",
});
// Fredoka, a rounded display face for headlines on the landing page.
const fontDisplay = localFont({
  src: "../node_modules/@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2",
  variable: "--font-display",
  weight: "300 700",
  display: "swap",
});
const fontMono = localFont({
  src: "../node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2",
  variable: "--font-mono",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Invook: edit video by just talking", template: "%s · Invook" },
  description:
    "Connect Invook to Claude, ChatGPT or any AI agent and edit video by talking to it. Invook brings the editing tools and the rendering.",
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
        fontDisplay.variable,
        "font-sans",
      )}
    >
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
