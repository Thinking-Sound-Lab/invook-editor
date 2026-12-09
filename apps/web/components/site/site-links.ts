// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** Where the website's links go. A plain module, so server and client components share real strings. */

export const REPOSITORY = "https://github.com/Thinking-Sound-Lab/invook-editor";

/** Sign up, then straight to uploading a first take. */
export const START_HREF = "/sign-up?next=%2Fupload";

/** Sign up, then the page that connects an AI agent. */
export const CONNECT_HREF = "/sign-up?next=%2Fconnect";

export const SECTIONS = [
  { href: "#product", label: "Product" },
  { href: "#how", label: "How it works" },
  { href: "#agents", label: "Agents" },
  { href: "#open-source", label: "Open source" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
] as const;
