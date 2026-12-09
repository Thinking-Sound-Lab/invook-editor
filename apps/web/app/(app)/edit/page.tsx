// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata } from "next";
import { Suspense } from "react";
import { EditGate } from "@/components/editor/prepare-gate";

export const metadata: Metadata = { title: "Edit" };

// The page waits for the first pass on new videos, then opens the editor. Both read ?project=.
export default function Page() {
  return (
    <Suspense>
      <EditGate />
    </Suspense>
  );
}
