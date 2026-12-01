// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata } from "next";
import { Suspense } from "react";
import { UploadPage } from "@/components/upload-page";

export const metadata: Metadata = { title: "Upload" };

// UploadPage reads ?project= from the link an AI agent sent.
export default function Page() {
  return (
    <Suspense>
      <UploadPage />
    </Suspense>
  );
}
