// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthorizePage } from "@/components/authorize-page";

export const metadata: Metadata = { title: "Connect an app" };

// AuthorizePage reads ?request= from the link an AI client opened.
export default function Page() {
  return (
    <Suspense>
      <AuthorizePage />
    </Suspense>
  );
}
