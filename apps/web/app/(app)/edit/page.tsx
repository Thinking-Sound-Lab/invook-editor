// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata } from "next";
import { Suspense } from "react";
import { EditorPage } from "@/components/editor/editor-page";

export const metadata: Metadata = { title: "Edit" };

// EditorPage reads ?project= from the link.
export default function Page() {
  return (
    <Suspense>
      <EditorPage />
    </Suspense>
  );
}
